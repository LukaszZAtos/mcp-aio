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
import { DojoRealtimeHardwareMonitorPanel } from '../components/DojoRealtimeHardwareMonitorPanel'
import { DojoVramBreachHistoryView } from '../components/DojoVramBreachHistoryView'
import { DojoVramUsageTrendChart } from '../components/DojoVramUsageTrendChart'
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
  { value: 'all', label: 'Wszystkie' },
  { value: 'running', label: 'W toku' },
  { value: 'awaiting_approval', label: 'Czeka na zgodę' },
  { value: 'succeeded', label: 'Zakończone' },
  { value: 'failed', label: 'Błąd' },
  { value: 'cancelled', label: 'Anulowane' },
]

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
    | 'vram-history'
    | 'comparison'
    | 'guardian'
    | 'templates'
    | 'profiler'
    | 'toolbench'
  >('runner')
  const [profilerRunId, setProfilerRunId] = useState<string | null>(null)
  const [vramHistorySyncTick, setVramHistorySyncTick] = useState<number>(0)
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
  const [skills, setSkills] = useState<SkillMeta[]>([])
  const [skillVersions, setSkillVersions] = useState<SkillVersionRecord[]>([])
  const [toolGroups, setToolGroups] = useState<Array<{ group: string; tools: string[] }>>([])
  const [catalogTools, setCatalogTools] = useState<CatalogTool[]>([])
  const [inferenceProviders, setInferenceProviders] = useState<InferenceProviderView[]>([])
  const [defaultProviderId, setDefaultProviderId] = useState<string>('gemini-builtin')

  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  // Filters
  const [searchQuery, setSearchQuery] = useState('')
  const [statusFilter, setStatusFilter] = useState<'all' | AgentRunStatus>('all')
  const [stepSearch, setStepSearch] = useState('')

  // Launch form state with idempotency token per draft
  const [showNewForm, setShowNewForm] = useState(false)
  const [draftIdemKey, setDraftIdemKey] = useState(() => `idem_${Date.now().toString(36)}`)
  const [title, setTitle] = useState('Inspekcja repozytorium i zapis wniosków w pamięci')
  const [prompt, setPrompt] = useState(
    'Sprawdź strukturę projektu przez narzędzia środowiskowe, odczytaj metadata.json oraz zapisz krótką notatkę podsumowującą w pamięci pod kluczem audit/latest.',
  )
  const [chosenSkill, setChosenSkill] = useState<string>('workspace-audit-protocol')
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
    previousSkill: string
  } | null>(null)

  // Dojo Skill Suggestion Engine (Universal Registry Unutilized Tools) state
  const [skillSuggestionReport, setSkillSuggestionReport] = useState<DojoSkillSuggestionEngineReport | null>(null)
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
  const [tplName, setTplName] = useState('Wielokrokowy Audyt Bezpieczeństwa i Weryfikacji Kontraktów')
  const [tplCategory, setTplCategory] = useState<DojoTemplateCategory>('security_audit')
  const [tplDescription, setTplDescription] = useState(
    'Szablon wielokrokowego przepływu Dojo łączący zwiad progresywny, walidację PolicyGate oraz zapis artefaktu do Knowledge Vault.',
  )
  const [tplTagsRaw, setTplTagsRaw] = useState('dojo-workflow, multi-step, verification-gate')
  const [tplWorkflowSteps, setTplWorkflowSteps] = useState<DojoTemplateWorkflowStep[]>([
    {
      stepOrder: 1,
      phaseTitle: 'Inicjalizacja kontekstu i pre-walidacja PolicyGate',
      objective: 'Zweryfikuj stan środowiska oraz uprawnienia narzędzi przed wykonaniem kroków głównych.',
      recommendedTool: 'env_overview',
      expectedArtifactOrMemoryKey: 'workflow:step1:baseline',
      verificationGate: 'Środowisko gotowe, brak naruszeń polityk bezpieczeństwa.',
    },
    {
      stepOrder: 2,
      phaseTitle: 'Wykonanie wielokrokowej analizy i zapis dowodów',
      objective: 'Przeprowadź główną operację analityczną i zapisz ustrukturyzowany wynik w pamięci lub Knowledge Vault.',
      recommendedTool: 'knowledge_vault_commit',
      expectedArtifactOrMemoryKey: 'workflow:step2:verified_finding',
      verificationGate: 'Wynik posiada potwierdzony skrót SHA-256 lub zapisany klucz pamięci.',
    },
  ])

  // Dojo Comparison View state
  const [comparisonReport, setComparisonReport] = useState<DojoComparisonReport | null>(null)
  const [compareRunAId, setCompareRunAId] = useState<string>('')
  const [compareRunBId, setCompareRunBId] = useState<string>('')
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
    if (initialDraft.skillSlug !== undefined) setChosenSkill(initialDraft.skillSlug ?? '')
    if (initialDraft.skillVersion !== undefined) setChosenVersion(initialDraft.skillVersion ?? 'latest')
    if (initialDraft.allowedToolGroups && initialDraft.allowedToolGroups.length > 0) {
      setSelectedGroups(initialDraft.allowedToolGroups)
    }
    if (initialDraft.maxSteps) setMaxSteps(Math.min(20, Math.max(1, initialDraft.maxSteps)))
    if (initialDraft.maxTokenBudget) setMaxTokenBudget(Math.min(150_000, Math.max(500, initialDraft.maxTokenBudget)))
    setDraftBannerLabel(initialDraft.sourceLabel ?? 'Przekazany szkic uruchomienia')
    setActiveSourceForkId(initialDraft.sourceForkId ?? null)
    onClearDraft?.()
  }, [initialDraft, onClearDraft])

  const loadRunsAndCatalog = useCallback(async () => {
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
        apiRequest<{ skills: SkillMeta[] }>('/api/skills'),
        apiRequest<{ groups: Array<{ group: string; tools: string[] }>; tools: CatalogTool[] }>('/api/tools/catalog'),
        apiRequest<InferenceProvidersResponse>('/api/inference/providers').catch(() => null),
        apiRequest<DojoAutoScaleResponse>('/api/dojo/auto-scale').catch(() => null),
        apiRequest<{ count: number; templates: DojoRunTemplate[] }>('/api/dojo/templates').catch(() => null),
        apiRequest<DojoComparisonReport>('/api/dojo/compare').catch(() => null),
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
      if (compareRes) {
        setComparisonReport(compareRes)
        setCompareRunAId((prev) => prev || compareRes.runA.id)
        setCompareRunBId((prev) => prev || compareRes.runB.id)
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
      setError(err instanceof Error ? err.message : 'Błąd pobierania danych Poligonu.')
    } finally {
      setLoading(false)
    }
  }, [])

  const handleLoadComparison = async (nextRunAId: string, nextRunBId: string) => {
    setComparisonBusy(true)
    setActionError(null)
    try {
      const qs = new URLSearchParams()
      if (nextRunAId) qs.set('runAId', nextRunAId)
      if (nextRunBId) qs.set('runBId', nextRunBId)
      const res = await apiRequest<DojoComparisonReport>(`/api/dojo/compare?${qs.toString()}`)
      setComparisonReport(res)
      setCompareRunAId(res.runA.id)
      setCompareRunBId(res.runB.id)
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Nie udało się pobrać porównania przebiegów Dojo.')
    } finally {
      setComparisonBusy(false)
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
          ? `Health Guardian przeskanował ${res.totalRunsInspected} przebiegów i automatycznie wykonał Reset-and-Retry dla ${res.autoRetriedResults.length} zawieszonych procesów.`
          : `Health Guardian przeskanował ${res.totalRunsInspected} przebiegów: aktywne zawieszone procesy = ${res.activeStuckCount}, naprawione = ${res.totalRetriedCount}.`,
      )
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Nie udało się przeskanować logów Health Guardian.')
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
        `Zaktualizowano konfigurację Agent Health Guardian (monitoring=${res.config.enabled ? 'ON' : 'OFF'}, autoResetAndRetry=${res.config.autoResetAndRetry ? 'ON' : 'OFF'}, próg błędów=${res.config.repeatErrorThreshold}x).`,
      )
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Nie udało się zapisać konfiguracji Health Guardian.')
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
        `Wykonano Reset-and-Retry dla zawieszonego przebiegu ${res.incident.runId}: utworzono naprawczy proces ${res.retryRun.id} ze zaktualizowanymi parametrami promptu.`,
      )
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Nie udało się wykonać procedury Reset-and-Retry.')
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
        `Zasymulowano zawieszony proces ${sim.stuckRun.id} z powtarzającą się sekwencją błędów (3x ENOENT w workspace_read_file). Health Guardian wykrył pętlę i przygotował zaktualizowane parametry promptu do Reset-and-Retry.`,
      )
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Nie udało się zasymulować zawieszonego procesu.')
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
      setActionSuccess(`Zapisano wielokrokowy szablon JSON "${res.template.name}" (v${res.template.version}) w Bibliotece Szablonów Dojo.`)
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Nie udało się zapisać szablonu Dojo.')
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
      setActionSuccess(`Zaimportowano udostępniony szablon JSON "${res.template.name}" (slug: ${res.template.slug}).`)
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Nieprawidłowy pakiet JSON szablonu Dojo.')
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
      if (deployed.prefillDraft.skillSlug !== undefined) setChosenSkill(deployed.prefillDraft.skillSlug ?? '')
      if (deployed.prefillDraft.allowedToolGroups?.length) {
        setSelectedGroups(deployed.prefillDraft.allowedToolGroups)
      }
      if (deployed.prefillDraft.maxSteps) setMaxSteps(deployed.prefillDraft.maxSteps)
      if (deployed.prefillDraft.maxTokenBudget) setMaxTokenBudget(deployed.prefillDraft.maxTokenBudget)
      setDraftBannerLabel(`Szablon JSON: ${deployed.template.name} (v${deployed.template.version})`)

      if (autoStart && deployed.run) {
        await loadRunsAndCatalog()
        setSelectedRunId(deployed.run.id)
        setMode('runner')
        setShowNewForm(false)
        setActionSuccess(`Wdrożono i uruchomiono szablon "${deployed.template.name}" jako przebieg ${deployed.run.id}.`)
      } else {
        setMode('runner')
        setShowNewForm(true)
        setActionSuccess(`Wczytano wielokrokowy szablon "${deployed.template.name}" do formularza Poligonu Dojo.`)
      }
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Nie udało się wdrożyć szablonu Dojo.')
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
      setActionSuccess('Usunięto szablon z Biblioteki Szablonów Dojo.')
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Nie udało się usunąć szablonu.')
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
          ? `Włączono Auto-Scale Concurrency: dynamiczne skalowanie współbieżności wg pamięci RAM (${updated.governor.metrics.memoryAvailableMb} MB wolne) i budżetu tokenów (${updated.governor.config.maxParallelTokenBudget.toLocaleString('pl-PL')} tok).`
          : `Wyłączono Auto-Scale Concurrency: używany stały pułap ×${updated.governor.config.maxConcurrencyCeiling} instancji równoległych.`,
      )
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Nie udało się zmienić stanu Auto-Scale Concurrency.')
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
        `Zapisano ustawienia Auto-Scale Concurrency (pułap ×${updated.governor.config.maxConcurrencyCeiling}, rezerwa OOM ≥ ${updated.governor.config.minAvailableMemoryMb} MB RAM, budżet równoległy ${updated.governor.config.maxParallelTokenBudget.toLocaleString('pl-PL')} tok).`,
      )
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Nie udało się zapisać progów Auto-Scale Concurrency.')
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
      setActionError(err instanceof Error ? err.message : 'Błąd symulacji obciążenia Auto-Scale Concurrency.')
    } finally {
      setAutoScaleBusy(false)
    }
  }

  useEffect(() => {
    void loadRunsAndCatalog()
  }, [loadRunsAndCatalog, refreshSignal])

  // Load versions when chosenSkill changes
  useEffect(() => {
    if (!chosenSkill) {
      setSkillVersions([])
      return
    }
    apiRequest<{ versions: SkillVersionRecord[] }>(`/api/skills/${encodeURIComponent(chosenSkill)}`)
      .then((res) => setSkillVersions(res.versions))
      .catch(() => setSkillVersions([]))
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
        setDetailError(err instanceof Error ? err.message : 'Nie udało się pobrać szczegółów uruchomienia.')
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
      setActionError('Wprowadź najpierw treść polecenia zadania, aby zoptymalizować prompt.')
      return
    }
    setOptimizingPrompt(true)
    const prevSnapshot = {
      previousPrompt: prompt,
      previousGroups: selectedGroups,
      previousMaxSteps: maxSteps,
      previousSkill: chosenSkill,
    }
    try {
      const res = await apiRequest<OptimizePromptResult>('/api/traces/prompt-optimizer/optimize', {
        method: 'POST',
        body: {
          prompt: prompt.trim(),
          skillSlug: chosenSkill || null,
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
      if (res.matchedSkill?.slug) {
        setChosenSkill(res.matchedSkill.slug)
        setChosenVersion('latest')
      }
      setInlineOptimization({
        result: res,
        ...prevSnapshot,
      })
      setActionSuccess(
        `Zoptymalizowano prompt ze śladów: szacowana redukcja tokenów -${res.optimization.tokenSavingsPct}%, kroków: ${res.optimization.originalMaxSteps} → ${res.optimization.recommendedMaxSteps}.`,
      )
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Nie udało się zoptymalizować promptu na podstawie śladów.')
    } finally {
      setOptimizingPrompt(false)
    }
  }

  function handleRevertInlineOptimization() {
    if (!inlineOptimization) return
    setPrompt(inlineOptimization.previousPrompt)
    setSelectedGroups(inlineOptimization.previousGroups)
    setMaxSteps(inlineOptimization.previousMaxSteps)
    setChosenSkill(inlineOptimization.previousSkill)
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
        setSkillSuggestionReport(report)
        setShowSkillSuggestionPanel(true)
      } catch (err) {
        setActionError(
          err instanceof Error
            ? err.message
            : 'Nie udało się przeanalizować opisu zadania w Skill Suggestion Engine.',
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
      setActionError('Wprowadź opis zadania przed zastosowaniem sugestii z Universal Registry.')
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
      setLastSkillSuggestionReceipt(res.receipt)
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
        `Zaadoptowano sugestię Universal Registry (${res.receipt.adoptedSkillSlug ?? 'MCP tools'}): dodano narzędzia [${res.receipt.adoptedMcpTools.join(', ')}], prognozowany wzrost skuteczności +${res.receipt.estimatedSuccessRateLiftPct}% (pokwitowanie SHA-256: ${res.receipt.receiptSha256.slice(0, 12)}…).`,
      )
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : 'Nie udało się zastosować sugestii z Universal Registry.',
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
      setActionError('Wprowadź treść zadania dla agenta.')
      return
    }
    setLaunching(true)
    try {
      const res = await apiRequest<{ created: boolean; run: AgentRunRecord }>('/api/runs', {
        method: 'POST',
        body: {
          idempotencyKey: draftIdemKey,
          title: title.trim() || prompt.trim().slice(0, 80),
          prompt: prompt.trim(),
          skillSlug: chosenSkill || null,
          skillVersion: chosenVersion === 'latest' ? null : chosenVersion,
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
      setActionSuccess(res.created ? `Uruchomiono proces ${res.run.id}.` : `Zwrócono istniejący proces ${res.run.id} (ochrona przed duplikatem).`)
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Nie udało się uruchomić procesu.')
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
      setActionError(err instanceof Error ? err.message : 'Nie udało się wysłać żądania anulowania.')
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
      setActionError(err instanceof Error ? err.message : 'Błąd zatwierdzania operacji.')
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
      setActionError(err instanceof Error ? err.message : 'Nie udało się wygenerować refleksji po sesji.')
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
        setActionError('Argumenty narzędzia muszą być obiektem JSON, np. {"key": "value"}.')
        return
      }
      parsedArgs = raw as Record<string, unknown>
    } catch {
      setActionError('Niepoprawny format JSON w polu argumentów.')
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
      setActionError(err instanceof Error ? err.message : 'Błąd wywołania narzędzia MCP.')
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
        <div className="inline-flex p-1 rounded-lg bg-slate-200/70 dark:bg-[#111827] border border-slate-200 dark:border-slate-800">
          <button
            type="button"
            onClick={() => setMode('runner')}
            className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              mode === 'runner'
                ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
            }`}
          >
            Scenariusze Agentowe (Poligon AI)
          </button>
          <button
            type="button"
            onClick={() => setMode('personas')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              mode === 'personas'
                ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
            }`}
          >
            <Sparkles className="w-3.5 h-3.5" />
            Agent Persona Modeler (YAML · {personaReport?.archetypes.length ?? 4})
          </button>
          <button
            type="button"
            onClick={() => setMode('multimodal-drift')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              mode === 'multimodal-drift'
                ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
            }`}
          >
            <Sparkles className="w-3.5 h-3.5" />
            Multi-Modal Intake & Drift Detector
          </button>
          <button
            type="button"
            onClick={() => {
              setMode('comparison')
              if (!comparisonReport) {
                void handleLoadComparison(compareRunAId, compareRunBId)
              }
            }}
            className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              mode === 'comparison'
                ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
            }`}
          >
            <History className="w-3.5 h-3.5" />
            Porównanie Przebiegów A/B
          </button>
          <button
            type="button"
            onClick={() => setMode('guardian')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              mode === 'guardian'
                ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
            }`}
          >
            <ShieldAlert className="w-3.5 h-3.5" />
            Health Guardian ({guardianData?.activeStuckCount ?? 0} zawieszonych)
          </button>
          <button
            type="button"
            onClick={() => setMode('vram-history')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              mode === 'vram-history'
                ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
            }`}
          >
            <Flame className="w-3.5 h-3.5 text-rose-500" />
            Historia Przekroczeń VRAM
          </button>
          <button
            type="button"
            onClick={() => setMode('templates')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              mode === 'templates'
                ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
            }`}
          >
            <FileCode2 className="w-3.5 h-3.5" />
            Biblioteka Szablonów JSON ({dojoTemplates.length})
          </button>
          <button
            type="button"
            onClick={() => {
              setProfilerRunId(null)
              setMode('profiler')
            }}
            className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              mode === 'profiler'
                ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
            }`}
          >
            <Activity className="w-3.5 h-3.5" />
            Agent Profiler
          </button>
          <button
            type="button"
            onClick={() => setMode('toolbench')}
            className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              mode === 'toolbench'
                ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
            }`}
          >
            Bezpośredni Tester Narzędzi MCP ({catalogTools.length})
          </button>
        </div>

        {mode === 'runner' && (
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setShowExportSessionReportModal(true)}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-md bg-indigo-600/15 border border-indigo-500/60 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-600/25 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              title="Kompiluj logi wykonania Dojo, graf pamięci i checkpointy ewolucji skilli do raportu PDF lub Markdown"
            >
              <Download className="w-3.5 h-3.5" />
              Eksportuj Raport Sesji (PDF / Markdown)
            </button>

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
                  ? 'bg-emerald-50/80 dark:bg-emerald-950/30 border-emerald-400/70 dark:border-emerald-800 text-emerald-800 dark:text-emerald-300'
                  : 'bg-slate-100 dark:bg-[#111827] border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-400'
              }`}
              title="Przełącz dynamiczne skalowanie współbieżności instancji agentów na podstawie wolnej pamięci RAM i budżetu tokenów"
            >
              <span
                className={`w-2 h-2 rounded-full ${
                  (autoScaleData?.governor.config.autoScaleConcurrencyEnabled ?? true)
                    ? 'bg-emerald-500'
                    : 'bg-slate-400'
                }`}
              />
              <span>Auto-Scale Concurrency</span>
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
                  ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900 border-slate-900 dark:border-slate-100'
                  : 'bg-white dark:bg-[#111827] border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
              }`}
            >
              {showAutoScaleSettings ? 'Ukryj ustawienia Dojo' : 'Ustawienia Dojo (OOM & Limity)'}
            </button>

            <button
              type="button"
              onClick={() => setShowNewForm((v) => !v)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-md bg-blue-600 hover:bg-blue-500 text-white whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Play className="w-3.5 h-3.5" />
              {showNewForm ? 'Zamknij formularz uruchomienia' : 'Nowy scenariusz w Poligonie'}
            </button>
          </div>
        )}
      </div>

      {actionError && (
        <div role="alert" className="p-3.5 rounded-lg bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300 flex items-center justify-between gap-4">
          <span>{actionError}</span>
          <button type="button" onClick={() => setActionError(null)} className="underline shrink-0 cursor-pointer">
            Ukryj
          </button>
        </div>
      )}

      {actionSuccess && (
        <div className="p-3.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900 text-xs text-emerald-800 dark:text-emerald-300 flex items-center justify-between gap-4">
          <span>{actionSuccess}</span>
          <button type="button" onClick={() => setActionSuccess(null)} className="underline shrink-0 cursor-pointer">
            Ukryj
          </button>
        </div>
      )}

      {mode === 'comparison' ? (
        (() => {
          const rep = comparisonReport
          if (!rep) {
            return (
              <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg p-6 text-xs text-slate-500">
                Ładowanie danych porównawczych przebiegów Dojo…
              </div>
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
              <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <History className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                      <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                        Porównanie Przebiegów Dojo (Card-Based Side-by-Side Comparison & Regression Detector)
                      </h2>
                    </div>
                    <p className="text-xs text-slate-600 dark:text-slate-400 max-w-3xl">
                      Wybierz dwa historyczne przebiegi agenta obok siebie w układzie kafelkowym, aby przeanalizować delty zużycia tokenów, wariancję szybkości wykonania (tok/s, p95, odchylenie standardowe) oraz mutacje grafu pamięci i wykryć regresje wydajności.
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setShowDiffHighlightOverlay((v) => !v)}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border cursor-pointer ${
                        showDiffHighlightOverlay
                          ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900 border-slate-900 dark:border-slate-100'
                          : 'bg-white dark:bg-[#111827] border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                      }`}
                    >
                      <FileCode2 className="w-3.5 h-3.5" />
                      {showDiffHighlightOverlay ? 'Ukryj Nakładkę Diff Highlight' : 'Nakładka Diff Highlight (Kod i Pamięć JSON)'}
                    </button>
                    <button
                      type="button"
                      disabled={comparisonBusy}
                      onClick={() => void handleLoadComparison(runB.id, runA.id)}
                      className="px-3 py-1.5 text-xs font-medium rounded-md border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                    >
                      Zamień przebiegi (A ↔ B)
                    </button>
                    <button
                      type="button"
                      disabled={comparisonBusy}
                      onClick={() => void handleLoadComparison(compareRunAId || runA.id, compareRunBId || runB.id)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md bg-blue-600 hover:bg-blue-500 text-white cursor-pointer"
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${comparisonBusy ? 'animate-spin' : ''}`} />
                      Odśwież porównanie
                    </button>
                  </div>
                </div>

                {/* Card-Based Side-by-Side Layout: Run A Card vs Run B Card */}
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 pt-3 border-t border-slate-200 dark:border-slate-800">
                  {/* Run A Card */}
                  <div className="p-4 rounded-lg bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <label
                        htmlFor="dojo-compare-run-a"
                        className="text-xs font-semibold text-slate-900 dark:text-slate-100"
                      >
                        Karta Przebiegu A (Bazowy / Referencyjny)
                      </label>
                      <span className="text-[11px] font-mono tabular-nums text-slate-600 dark:text-slate-400">
                        Efektywność: <strong>{runA.efficiencyScore}/100</strong>
                      </span>
                    </div>

                    <select
                      id="dojo-compare-run-a"
                      value={runA.id}
                      onChange={(e) => {
                        const nextA = e.target.value
                        setCompareRunAId(nextA)
                        void handleLoadComparison(nextA, runB.id)
                      }}
                      className="w-full px-3 py-2 text-xs font-mono rounded-md bg-white dark:bg-[#111827] border border-slate-300 dark:border-slate-700"
                    >
                      {availableRuns.map((item) => (
                        <option key={`a-${item.id}`} value={item.id}>
                          [{item.id}] {item.title} ({item.tokensUsed.toLocaleString('pl-PL')} tok · {item.totalLatencyMs} ms · {item.peakMemoryMb} MB)
                        </option>
                      ))}
                    </select>

                    {/* Side-by-Side Card Metric Tiles for Run A */}
                    <div className="grid grid-cols-3 gap-2.5">
                      <div className="p-2.5 rounded-md bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800">
                        <span className="text-[11px] text-slate-500 block">Zużycie tokenów A</span>
                        <span className="text-xs font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100">
                          {runA.tokensUsed.toLocaleString('pl-PL')} tok
                        </span>
                        <span className="block text-[10px] font-mono tabular-nums text-slate-500">
                          {runA.tokenUtilizationPct}% budżetu ({runA.maxTokenBudget.toLocaleString('pl-PL')})
                        </span>
                      </div>
                      <div className="p-2.5 rounded-md bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800">
                        <span className="text-[11px] text-slate-500 block">Szybkość wykonania A</span>
                        <span className="text-xs font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100">
                          {runA.totalLatencyMs.toLocaleString('pl-PL')} ms
                        </span>
                        <span className="block text-[10px] font-mono tabular-nums text-slate-500">
                          {speedVar?.tokensPerSecA ?? 0} tok/s · p95: {runA.p95StepLatencyMs} ms
                        </span>
                      </div>
                      <div className="p-2.5 rounded-md bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800">
                        <span className="text-[11px] text-slate-500 block">Graf pamięci i RAM A</span>
                        <span className="text-xs font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100">
                          {runA.peakMemoryMb} MB szczyt
                        </span>
                        <span className="block text-[10px] font-mono tabular-nums text-slate-500">
                          {memGraph?.runAMutations.totalMutationCount ?? 0} mutacji grafu/pamięci
                        </span>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-x-2 text-[11px] font-mono tabular-nums text-slate-500">
                      <span>Status: {runA.status}</span>
                      <span aria-hidden="true">·</span>
                      <span>Skill: {runA.skillSlug || 'brak'}</span>
                      <span aria-hidden="true">·</span>
                      <span>Model: {runA.model || 'domyślny'}</span>
                      <span aria-hidden="true">·</span>
                      <span>Kroki: {runA.stepsUsed}/{runA.maxSteps} (błędy: {runA.errorStepCount})</span>
                    </div>
                  </div>

                  {/* Run B Card */}
                  <div className="p-4 rounded-lg bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <label
                        htmlFor="dojo-compare-run-b"
                        className="text-xs font-semibold text-slate-900 dark:text-slate-100"
                      >
                        Karta Przebiegu B (Porównywany / Kandydat)
                      </label>
                      <span className="text-[11px] font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
                        Efektywność: <strong>{runB.efficiencyScore}/100</strong> (Δ {deltas.efficiencyScoreB - deltas.efficiencyScoreA >= 0 ? `+${deltas.efficiencyScoreB - deltas.efficiencyScoreA}` : deltas.efficiencyScoreB - deltas.efficiencyScoreA})
                      </span>
                    </div>

                    <select
                      id="dojo-compare-run-b"
                      value={runB.id}
                      onChange={(e) => {
                        const nextB = e.target.value
                        setCompareRunBId(nextB)
                        void handleLoadComparison(runA.id, nextB)
                      }}
                      className="w-full px-3 py-2 text-xs font-mono rounded-md bg-white dark:bg-[#111827] border border-slate-300 dark:border-slate-700"
                    >
                      {availableRuns.map((item) => (
                        <option key={`b-${item.id}`} value={item.id}>
                          [{item.id}] {item.title} ({item.tokensUsed.toLocaleString('pl-PL')} tok · {item.totalLatencyMs} ms · {item.peakMemoryMb} MB)
                        </option>
                      ))}
                    </select>

                    {/* Side-by-Side Card Metric Tiles for Run B with Delta Highlights */}
                    <div className="grid grid-cols-3 gap-2.5">
                      <div className="p-2.5 rounded-md bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800">
                        <span className="text-[11px] text-slate-500 block">Zużycie tokenów B (Δ)</span>
                        <span className="text-xs font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100">
                          {runB.tokensUsed.toLocaleString('pl-PL')} tok
                        </span>
                        <span
                          className={`block text-[10px] font-mono tabular-nums font-semibold ${
                            deltas.tokenDelta <= 0
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : 'text-amber-600 dark:text-amber-400'
                          }`}
                        >
                          {deltas.tokenDelta > 0 ? `+${deltas.tokenDelta.toLocaleString('pl-PL')}` : deltas.tokenDelta.toLocaleString('pl-PL')} tok ({deltas.tokenDeltaPct > 0 ? `+${deltas.tokenDeltaPct}` : deltas.tokenDeltaPct}%)
                        </span>
                      </div>
                      <div className="p-2.5 rounded-md bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800">
                        <span className="text-[11px] text-slate-500 block">Szybkość wykonania B (Δ)</span>
                        <span className="text-xs font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100">
                          {runB.totalLatencyMs.toLocaleString('pl-PL')} ms
                        </span>
                        <span
                          className={`block text-[10px] font-mono tabular-nums font-semibold ${
                            deltas.latencyDeltaMs <= 0
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : 'text-amber-600 dark:text-amber-400'
                          }`}
                        >
                          {speedVar?.tokensPerSecB ?? 0} tok/s ({deltas.latencyDeltaPct > 0 ? `+${deltas.latencyDeltaPct}` : deltas.latencyDeltaPct}%)
                        </span>
                      </div>
                      <div className="p-2.5 rounded-md bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800">
                        <span className="text-[11px] text-slate-500 block">Graf pamięci i RAM B (Δ)</span>
                        <span className="text-xs font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100">
                          {runB.peakMemoryMb} MB szczyt
                        </span>
                        <span
                          className={`block text-[10px] font-mono tabular-nums font-semibold ${
                            deltas.memoryDeltaMb <= 0
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : 'text-amber-600 dark:text-amber-400'
                          }`}
                        >
                          {memGraph?.runBMutations.totalMutationCount ?? 0} mutacji ({deltas.memoryDeltaPct > 0 ? `+${deltas.memoryDeltaPct}` : deltas.memoryDeltaPct}% RAM)
                        </span>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-x-2 text-[11px] font-mono tabular-nums text-slate-500">
                      <span>Status: {runB.status}</span>
                      <span aria-hidden="true">·</span>
                      <span>Skill: {runB.skillSlug || 'brak'}</span>
                      <span aria-hidden="true">·</span>
                      <span>Model: {runB.model || 'domyślny'}</span>
                      <span aria-hidden="true">·</span>
                      <span>Kroki: {runB.stepsUsed}/{runB.maxSteps} (błędy: {runB.errorStepCount})</span>
                    </div>
                  </div>
                </div>

                {/* Performance Regression Detection & Verdict Banner */}
                <div
                  className={`p-4 rounded-lg border space-y-3 ${
                    regAnalysis?.hasPerformanceRegression
                      ? 'bg-amber-50/70 dark:bg-amber-950/25 border-amber-300 dark:border-amber-800'
                      : 'bg-emerald-50/60 dark:bg-emerald-950/20 border-emerald-300/80 dark:border-emerald-800/80'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="space-y-0.5">
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                          Detektor Regresji Wydajności (Performance Regression Analysis):{' '}
                          {regAnalysis?.hasPerformanceRegression
                            ? `WYKRYTO REGRESJĘ (${regAnalysis.regressionSeverity.toUpperCase()})`
                            : 'BRAK REGRESJI — Poprawa / Stabilność Wydajności'}
                        </span>
                      </div>
                      <p className="text-xs text-slate-600 dark:text-slate-300">
                        {deltas.verdictSummary}
                      </p>
                    </div>
                    <div className="flex items-center gap-3 text-xs font-mono tabular-nums">
                      <span>
                        Werdykt: <strong className="text-slate-900 dark:text-slate-100">{deltas.winnerLabel}</strong>
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>
                        Δ Wyniku Efektywności:{' '}
                        <strong
                          className={
                            (regAnalysis?.regressionScoreDelta ?? 0) >= 0
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : 'text-amber-700 dark:text-amber-400'
                          }
                        >
                          {(regAnalysis?.regressionScoreDelta ?? 0) >= 0
                            ? `+${regAnalysis?.regressionScoreDelta ?? 0}`
                            : regAnalysis?.regressionScoreDelta ?? 0}{' '}
                          pkt
                        </strong>
                      </span>
                    </div>
                  </div>

                  {regAnalysis && regAnalysis.regressionFlags.length > 0 && (
                    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3 pt-2 border-t border-slate-200/70 dark:border-slate-800/70">
                      {regAnalysis.regressionFlags.map((flag) => (
                        <div
                          key={flag.id}
                          className="p-3 rounded-md bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 space-y-1"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                              {flag.title}
                            </span>
                            <span
                              className={`text-[11px] font-mono tabular-nums font-semibold shrink-0 ${
                                flag.severity === 'info'
                                  ? 'text-emerald-600 dark:text-emerald-400'
                                  : flag.severity === 'regression'
                                    ? 'text-red-600 dark:text-red-400'
                                    : 'text-amber-600 dark:text-amber-400'
                              }`}
                            >
                              {flag.metricDeltaLabel}
                            </span>
                          </div>
                          <p className="text-[11px] text-slate-600 dark:text-slate-400">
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
                      className="p-3.5 rounded-lg bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 space-y-1.5"
                    >
                      <span className="text-[11px] text-slate-500 dark:text-slate-400 block">
                        {mc.label}
                      </span>
                      <div className="flex items-baseline justify-between gap-2 font-mono tabular-nums">
                        <span className="text-xs text-slate-600 dark:text-slate-400">
                          A: {mc.metric === 'cost' ? `$${mc.valueA.toFixed(4)}` : `${mc.valueA.toLocaleString('pl-PL')} ${mc.unit}`}
                        </span>
                        <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                          B: {mc.metric === 'cost' ? `$${mc.valueB.toFixed(4)}` : `${mc.valueB.toLocaleString('pl-PL')} ${mc.unit}`}
                        </span>
                      </div>
                      <p
                        className={`text-xs font-mono tabular-nums font-semibold ${
                          isImprovement
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : isRegression
                              ? 'text-amber-600 dark:text-amber-400'
                              : 'text-slate-500'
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
                <div className="lg:col-span-7 bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-4">
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Kafelkowe Porównanie Delt: Zużycie Tokenów, Wariancja Szybkości i Pamięć RAM
                  </h3>

                  <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                    {/* 1. Token Consumption Deltas */}
                    <div className="p-4 rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 space-y-3">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                          1. Delta Tokenów
                        </span>
                        <span
                          className={`text-xs font-mono tabular-nums font-semibold ${
                            deltas.tokenDeltaPct <= 0
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : 'text-amber-600 dark:text-amber-400'
                          }`}
                        >
                          {deltas.tokenDeltaPct > 0 ? `+${deltas.tokenDeltaPct}` : deltas.tokenDeltaPct}%
                        </span>
                      </div>

                      <div className="space-y-2 text-xs font-mono tabular-nums">
                        <div>
                          <div className="flex justify-between mb-1">
                            <span className="text-slate-600 dark:text-slate-400">A ({runA.tokenUtilizationPct}%)</span>
                            <span className="font-semibold">{runA.tokensUsed.toLocaleString('pl-PL')} tok</span>
                          </div>
                          <div className="h-2 rounded bg-slate-200 dark:bg-slate-800 overflow-hidden">
                            <div
                              className="h-full bg-slate-600 dark:bg-slate-400"
                              style={{ width: `${Math.min(100, Math.round((runA.tokensUsed / maxTokensPair) * 100))}%` }}
                            />
                          </div>
                        </div>

                        <div>
                          <div className="flex justify-between mb-1">
                            <span className="text-slate-600 dark:text-slate-400">B ({runB.tokenUtilizationPct}%)</span>
                            <span className="font-semibold text-blue-600 dark:text-blue-400">{runB.tokensUsed.toLocaleString('pl-PL')} tok</span>
                          </div>
                          <div className="h-2 rounded bg-slate-200 dark:bg-slate-800 overflow-hidden">
                            <div
                              className="h-full bg-blue-600 dark:bg-blue-500"
                              style={{ width: `${Math.min(100, Math.round((runB.tokensUsed / maxTokensPair) * 100))}%` }}
                            />
                          </div>
                        </div>
                      </div>
                    </div>

                    {/* 2. Execution Speed Variances */}
                    <div className="p-4 rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 space-y-3">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                          2. Wariancja Szybkości
                        </span>
                        <span
                          className={`text-xs font-mono tabular-nums font-semibold ${
                            deltas.latencyDeltaPct <= 0
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : 'text-amber-600 dark:text-amber-400'
                          }`}
                        >
                          {deltas.latencyDeltaPct > 0 ? `+${deltas.latencyDeltaPct}` : deltas.latencyDeltaPct}%
                        </span>
                      </div>

                      <div className="space-y-2 text-xs font-mono tabular-nums">
                        <div>
                          <div className="flex justify-between mb-1">
                            <span className="text-slate-600 dark:text-slate-400">A ({speedVar?.tokensPerSecA ?? 0} tok/s)</span>
                            <span className="font-semibold">{runA.totalLatencyMs.toLocaleString('pl-PL')} ms</span>
                          </div>
                          <div className="h-2 rounded bg-slate-200 dark:bg-slate-800 overflow-hidden">
                            <div
                              className="h-full bg-slate-600 dark:bg-slate-400"
                              style={{ width: `${Math.min(100, Math.round((runA.totalLatencyMs / maxLatencyPair) * 100))}%` }}
                            />
                          </div>
                        </div>

                        <div>
                          <div className="flex justify-between mb-1">
                            <span className="text-slate-600 dark:text-slate-400">B ({speedVar?.tokensPerSecB ?? 0} tok/s)</span>
                            <span className="font-semibold text-emerald-600 dark:text-emerald-400">{runB.totalLatencyMs.toLocaleString('pl-PL')} ms</span>
                          </div>
                          <div className="h-2 rounded bg-slate-200 dark:bg-slate-800 overflow-hidden">
                            <div
                              className="h-full bg-emerald-600 dark:bg-emerald-500"
                              style={{ width: `${Math.min(100, Math.round((runB.totalLatencyMs / maxLatencyPair) * 100))}%` }}
                            />
                          </div>
                        </div>
                      </div>
                    </div>

                    {/* 3. Memory Footprint Comparison */}
                    <div className="p-4 rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 space-y-3">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                          3. Szczyt Pamięci RAM
                        </span>
                        <span
                          className={`text-xs font-mono tabular-nums font-semibold ${
                            deltas.memoryDeltaPct <= 0
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : 'text-amber-600 dark:text-amber-400'
                          }`}
                        >
                          {deltas.memoryDeltaPct > 0 ? `+${deltas.memoryDeltaPct}` : deltas.memoryDeltaPct}%
                        </span>
                      </div>

                      <div className="space-y-2 text-xs font-mono tabular-nums">
                        <div>
                          <div className="flex justify-between mb-1">
                            <span className="text-slate-600 dark:text-slate-400">A (śr: {runA.avgMemoryMb} MB)</span>
                            <span className="font-semibold">{runA.peakMemoryMb} MB</span>
                          </div>
                          <div className="h-2 rounded bg-slate-200 dark:bg-slate-800 overflow-hidden">
                            <div
                              className="h-full bg-slate-600 dark:bg-slate-400"
                              style={{ width: `${Math.min(100, Math.round((runA.peakMemoryMb / maxMemPair) * 100))}%` }}
                            />
                          </div>
                        </div>

                        <div>
                          <div className="flex justify-between mb-1">
                            <span className="text-slate-600 dark:text-slate-400">B (śr: {runB.avgMemoryMb} MB)</span>
                            <span className="font-semibold text-indigo-600 dark:text-indigo-400">{runB.peakMemoryMb} MB</span>
                          </div>
                          <div className="h-2 rounded bg-slate-200 dark:bg-slate-800 overflow-hidden">
                            <div
                              className="h-full bg-indigo-600 dark:bg-indigo-500"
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
                  <div className="lg:col-span-5 bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-3">
                    <div className="flex items-center justify-between">
                      <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                        Profil Wariancji Szybkości Wykonania (Execution Speed Variance)
                      </h3>
                      <span
                        className={`text-[11px] font-mono tabular-nums font-semibold ${
                          speedVar.speedRegressionDetected
                            ? 'text-amber-600 dark:text-amber-400'
                            : 'text-emerald-600 dark:text-emerald-400'
                        }`}
                      >
                        {speedVar.speedRegressionDetected ? 'WARIANCJA / SPOWOLNIENIE' : 'SZYBKOŚĆ OPTYMALNA'}
                      </span>
                    </div>

                    <div className="grid grid-cols-2 gap-3 text-xs font-mono tabular-nums">
                      <div className="p-3 rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800">
                        <span className="text-[11px] font-sans text-slate-500 block">Przepustowość (Throughput tok/s)</span>
                        <span className="font-semibold text-slate-900 dark:text-slate-100">
                          A: {speedVar.tokensPerSecA} → B: {speedVar.tokensPerSecB} tok/s
                        </span>
                        <span
                          className={`block text-[11px] ${
                            speedVar.throughputDeltaPct >= 0
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : 'text-amber-600 dark:text-amber-400'
                          }`}
                        >
                          Δ {speedVar.throughputDeltaPct >= 0 ? `+${speedVar.throughputDeltaPct}` : speedVar.throughputDeltaPct}% tok/s
                        </span>
                      </div>

                      <div className="p-3 rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800">
                        <span className="text-[11px] font-sans text-slate-500 block">Średnia szybkość kroku (Avg Step)</span>
                        <span className="font-semibold text-slate-900 dark:text-slate-100">
                          A: {speedVar.avgStepSpeedMsA} ms → B: {speedVar.avgStepSpeedMsB} ms
                        </span>
                        <span className="block text-[11px] text-slate-500">
                          p95: {speedVar.p95StepSpeedMsA} ms vs {speedVar.p95StepSpeedMsB} ms
                        </span>
                      </div>

                      <div className="p-3 rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800">
                        <span className="text-[11px] font-sans text-slate-500 block">Odchylenie std. kroków (Jitter σ)</span>
                        <span className="font-semibold text-slate-900 dark:text-slate-100">
                          A: ±{speedVar.stepSpeedStdDevMsA} ms · B: ±{speedVar.stepSpeedStdDevMsB} ms
                        </span>
                      </div>

                      <div className="p-3 rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800">
                        <span className="text-[11px] font-sans text-slate-500 block">Całkowita różnica czasu (Δ Latency)</span>
                        <span
                          className={`font-semibold ${
                            speedVar.latencyDeltaMs <= 0
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : 'text-amber-600 dark:text-amber-400'
                          }`}
                        >
                          {speedVar.latencyDeltaMs > 0 ? `+${speedVar.latencyDeltaMs}` : speedVar.latencyDeltaMs} ms ({speedVar.latencyDeltaPct > 0 ? `+${speedVar.latencyDeltaPct}` : speedVar.latencyDeltaPct}%)
                        </span>
                      </div>
                    </div>

                    <p className="text-xs text-slate-600 dark:text-slate-400">
                      {speedVar.varianceSummary}
                    </p>
                  </div>
                )}
              </div>

              {/* Memory Graph Mutations Side-by-Side Comparison Card Section */}
              {memGraph && (
                <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="space-y-0.5">
                      <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                        Mutacje Grafu Pamięci i Skarbca Wiedzy (Memory Graph Mutations A vs B)
                      </h3>
                      <p className="text-xs text-slate-600 dark:text-slate-400">
                        Porównanie zapisanych kluczy pamięci MCP, artefaktów Knowledge Vault oraz węzłów i krawędzi Knowledge Graph między przebiegiem A i przebiegiem B.
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-3 text-xs font-mono tabular-nums">
                      <span>
                        Spójność mutacji: <strong className="text-slate-900 dark:text-slate-100">{memGraph.mutationConsistencyPct}%</strong>
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>
                        Δ Klucze pamięci: {memGraph.netMemoryKeysDelta >= 0 ? `+${memGraph.netMemoryKeysDelta}` : memGraph.netMemoryKeysDelta}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>
                        Δ Krawędzie grafu: {memGraph.netGraphEdgesDelta >= 0 ? `+${memGraph.netGraphEdgesDelta}` : memGraph.netGraphEdgesDelta}
                      </span>
                    </div>
                  </div>

                  {/* Side-by-side Memory Graph Snapshot Cards */}
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div className="p-3.5 rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 space-y-2">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-semibold text-slate-900 dark:text-slate-100">
                          Graf Pamięci Przebiegu A ({memGraph.runAMutations.totalMutationCount} mutacji)
                        </span>
                        <span className="font-mono tabular-nums text-slate-500">
                          Krawędzie: {memGraph.runAMutations.graphEdgesLinked} · Payload: {memGraph.runAMutations.payloadBytesMutated} B
                        </span>
                      </div>
                      <div className="flex flex-wrap gap-1.5 text-[11px] font-mono">
                        {memGraph.runAMutations.memoryKeysMutated.map((k) => (
                          <span key={`a-mem-${k}`} className="px-2 py-0.5 rounded bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300">
                            mem:{k}
                          </span>
                        ))}
                        {memGraph.runAMutations.graphNodesMutated.map((n) => (
                          <span key={`a-gn-${n}`} className="px-2 py-0.5 rounded bg-white dark:bg-[#111827] border border-indigo-200 dark:border-indigo-800 text-indigo-700 dark:text-indigo-300">
                            {n}
                          </span>
                        ))}
                      </div>
                    </div>

                    <div className="p-3.5 rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 space-y-2">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-semibold text-slate-900 dark:text-slate-100">
                          Graf Pamięci Przebiegu B ({memGraph.runBMutations.totalMutationCount} mutacji)
                        </span>
                        <span className="font-mono tabular-nums text-slate-500">
                          Krawędzie: {memGraph.runBMutations.graphEdgesLinked} · Payload: {memGraph.runBMutations.payloadBytesMutated} B
                        </span>
                      </div>
                      <div className="flex flex-wrap gap-1.5 text-[11px] font-mono">
                        {memGraph.runBMutations.memoryKeysMutated.map((k) => (
                          <span key={`b-mem-${k}`} className="px-2 py-0.5 rounded bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300">
                            mem:{k}
                          </span>
                        ))}
                        {memGraph.runBMutations.graphNodesMutated.map((n) => (
                          <span key={`b-gn-${n}`} className="px-2 py-0.5 rounded bg-white dark:bg-[#111827] border border-indigo-200 dark:border-indigo-800 text-indigo-700 dark:text-indigo-300">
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
                        className="p-3 rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 space-y-1.5"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-mono font-semibold text-slate-900 dark:text-slate-100 truncate">
                            {diff.entityKey}
                          </span>
                          <span
                            className={`text-[10px] font-mono tabular-nums font-semibold shrink-0 ${
                              diff.status === 'added_in_b'
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : diff.status === 'missing_in_b'
                                  ? 'text-amber-600 dark:text-amber-400'
                                  : 'text-blue-600 dark:text-blue-400'
                            }`}
                          >
                            {diff.status === 'added_in_b'
                              ? '+NOWA MUTACJA W B'
                              : diff.status === 'missing_in_b'
                                ? '−POMINIĘTA W B'
                                : 'ZACHOWANA (A & B)'}
                          </span>
                        </div>
                        <p className="text-[11px] text-slate-600 dark:text-slate-400">
                          {diff.summary}
                        </p>
                        <div className="flex items-center justify-between text-[10px] font-mono tabular-nums text-slate-500">
                          <span>
                            A: {diff.operationA} → B: {diff.operationB}
                          </span>
                          <button
                            type="button"
                            onClick={() => {
                              setShowDiffHighlightOverlay(true)
                              setSelectedDiffArtifactId('diff_art_json_memory')
                            }}
                            className="text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                          >
                            Pokaż Diff JSON
                          </button>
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
                  <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-4">
                    <div className="flex flex-wrap items-start justify-between gap-4">
                      <div className="space-y-1">
                        <div className="flex items-center gap-2">
                          <FileCode2 className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                            Nakładka Diff Highlight (Kod i Pamięć JSON — Dlaczego jeden przebieg powiódł się, a drugi zawiódł)
                          </h3>
                        </div>
                        <p className="text-xs text-slate-600 dark:text-slate-400 max-w-4xl">
                          Wizualna nakładka zmian w kodzie wykonawczym, argumentach narzędzi MCP oraz strukturze pamięci JSON między Przebiegiem A i Przebiegiem B z adnotacjami przyczyn źródłowych (root-cause).
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 text-xs font-mono tabular-nums">
                        <span className="text-emerald-600 dark:text-emerald-400 font-semibold">
                          +{diffOverlay.addedLinesCount} linii w B
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className="text-red-600 dark:text-red-400 font-semibold">
                          −{diffOverlay.removedLinesCount} linii z A
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className="text-slate-500">
                          {diffOverlay.totalHunksCount} bloków diff · {diffOverlay.modifiedKeysCount} kluczy
                        </span>
                      </div>
                    </div>

                    {/* Root Cause Verdict Banner */}
                    <div className="p-3.5 rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 space-y-1">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                        <span className="font-semibold text-slate-900 dark:text-slate-100">
                          Werdykt Przyczyny Źródłowej (Failure vs Success Root-Cause Analysis)
                        </span>
                        <span className="font-mono text-[11px] text-blue-600 dark:text-blue-400">
                          Kategoria: {diffOverlay.rootCauseCategory}
                        </span>
                      </div>
                      <p className="text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
                        {diffOverlay.failureVsSuccessVerdict}
                      </p>
                    </div>

                    {/* Controls: Category Filter, Artifact Selector Cards, View Mode (Overlay vs Split), Only Changed Toggle */}
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div className="flex flex-wrap items-center gap-1.5">
                        {(
                          [
                            { id: 'all', label: 'Wszystkie warstwy (4)' },
                            { id: 'json_memory', label: 'Pamięć JSON & Vault' },
                            { id: 'tool_arguments', label: 'Argumenty narzędzi & Ścieżki' },
                            { id: 'code_payload', label: 'Kod przepływu i asercje' },
                            { id: 'prompt_directive', label: 'Prompt i dyrektywy' },
                          ] as const
                        ).map((cat) => (
                          <button
                            key={cat.id}
                            type="button"
                            onClick={() => setDiffOverlayCategoryFilter(cat.id)}
                            className={`px-2.5 py-1 text-xs rounded border cursor-pointer ${
                              diffOverlayCategoryFilter === cat.id
                                ? 'bg-blue-600 text-white border-blue-600'
                                : 'bg-slate-50 dark:bg-[#0B0F17] border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300'
                            }`}
                          >
                            {cat.label}
                          </button>
                        ))}
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <label className="inline-flex items-center gap-1.5 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={diffOnlyChangedLines}
                            onChange={(e) => setDiffOnlyChangedLines(e.target.checked)}
                            className="rounded border-slate-300 dark:border-slate-700"
                          />
                          <span>Tylko zmienione linie (+ / −)</span>
                        </label>

                        <div className="inline-flex rounded-md border border-slate-300 dark:border-slate-700 overflow-hidden text-xs">
                          <button
                            type="button"
                            onClick={() => setDiffOverlayViewMode('overlay')}
                            className={`px-2.5 py-1 cursor-pointer ${
                              diffOverlayViewMode === 'overlay'
                                ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900 font-medium'
                                : 'bg-white dark:bg-[#111827] text-slate-600 dark:text-slate-400'
                            }`}
                          >
                            Widok Nakładki (Unified Overlay)
                          </button>
                          <button
                            type="button"
                            onClick={() => setDiffOverlayViewMode('split')}
                            className={`px-2.5 py-1 cursor-pointer ${
                              diffOverlayViewMode === 'split'
                                ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900 font-medium'
                                : 'bg-white dark:bg-[#111827] text-slate-600 dark:text-slate-400'
                            }`}
                          >
                            Widok Obok Siebie (Split A vs B)
                          </button>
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
                                ? 'bg-blue-50/70 dark:bg-blue-950/30 border-blue-500 dark:border-blue-500'
                                : 'bg-slate-50 dark:bg-[#0B0F17] border-slate-200 dark:border-slate-800 hover:border-slate-400 dark:hover:border-slate-600'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2 text-[11px] font-mono tabular-nums">
                              <span className="text-slate-500 truncate">{art.targetKey}</span>
                              <span>
                                <strong className="text-emerald-600 dark:text-emerald-400">+{addedCnt}</strong> /{' '}
                                <strong className="text-red-600 dark:text-red-400">−{removedCnt}</strong>
                              </span>
                            </div>
                            <p className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                              {art.title}
                            </p>
                            <p className="text-[11px] text-slate-600 dark:text-slate-400 line-clamp-2">
                              {art.whyItMatters}
                            </p>
                          </button>
                        )
                      })}
                    </div>

                    {/* Active Diff Highlight Viewer */}
                    {activeArtifact && (
                      <div className="rounded-md border border-slate-200 dark:border-slate-800 overflow-hidden bg-slate-50 dark:bg-[#0B0F17]">
                        <div className="px-4 py-2.5 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs">
                          <div className="flex items-center gap-2">
                            <span className="font-semibold text-slate-900 dark:text-slate-100">
                              {activeArtifact.title}
                            </span>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono text-slate-500">{activeArtifact.targetKey}</span>
                          </div>
                          <span className="text-[11px] text-slate-600 dark:text-slate-400">
                            Wpływ: <strong className="font-mono">{activeArtifact.impactOnOutcome}</strong>
                          </span>
                        </div>

                        <div className="px-4 py-2 border-b border-slate-200 dark:border-slate-800 bg-white/60 dark:bg-[#111827]/60 text-xs text-slate-700 dark:text-slate-300">
                          <strong>Dlaczego ta zmiana zadecydowała o wyniku:</strong> {activeArtifact.whyItMatters}
                        </div>

                        {diffOverlayViewMode === 'overlay' ? (
                          <div className="overflow-x-auto max-h-[420px] overflow-y-auto font-mono text-xs divide-y divide-slate-200/60 dark:divide-slate-800/60">
                            {visibleLines.map((line, idx) => {
                              const rowClass =
                                line.kind === 'added'
                                  ? 'bg-emerald-500/10 text-emerald-900 dark:text-emerald-200'
                                  : line.kind === 'removed'
                                    ? 'bg-red-500/10 text-red-900 dark:text-red-200'
                                    : 'text-slate-700 dark:text-slate-300'
                              const prefix = line.kind === 'added' ? '+' : line.kind === 'removed' ? '-' : ' '
                              return (
                                <div
                                  key={`${activeArtifact.id}-line-${idx}`}
                                  className={`flex items-start gap-3 px-3 py-1 tabular-nums ${rowClass}`}
                                >
                                  <span className="w-8 text-right text-[11px] text-slate-400 select-none shrink-0">
                                    {line.lineNumberA ?? '·'}
                                  </span>
                                  <span className="w-8 text-right text-[11px] text-slate-400 select-none shrink-0">
                                    {line.lineNumberB ?? '·'}
                                  </span>
                                  <span
                                    className={`w-4 font-bold select-none shrink-0 ${
                                      line.kind === 'added'
                                        ? 'text-emerald-600 dark:text-emerald-400'
                                        : line.kind === 'removed'
                                          ? 'text-red-600 dark:text-red-400'
                                          : 'text-slate-400'
                                    }`}
                                  >
                                    {prefix}
                                  </span>
                                  <pre className="whitespace-pre-wrap break-all flex-1 font-mono">{line.content}</pre>
                                  {line.annotation && (
                                    <span className="text-[10px] px-1.5 py-0.5 rounded bg-white/80 dark:bg-slate-900/80 border border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300 shrink-0">
                                      {line.annotation}
                                    </span>
                                  )}
                                </div>
                              )
                            })}
                          </div>
                        ) : (
                          <div className="grid grid-cols-1 lg:grid-cols-2 divide-y lg:divide-y-0 lg:divide-x divide-slate-200 dark:divide-slate-800 font-mono text-xs">
                            <div className="p-3 space-y-1.5 overflow-x-auto max-h-[420px] overflow-y-auto">
                              <div className="text-[11px] font-semibold text-red-600 dark:text-red-400 pb-1 border-b border-slate-200 dark:border-slate-800">
                                Przebieg A ({runA.id} — {runA.status})
                              </div>
                              <pre className="whitespace-pre-wrap break-all text-slate-700 dark:text-slate-300">
                                {activeArtifact.rawA}
                              </pre>
                            </div>
                            <div className="p-3 space-y-1.5 overflow-x-auto max-h-[420px] overflow-y-auto">
                              <div className="text-[11px] font-semibold text-emerald-600 dark:text-emerald-400 pb-1 border-b border-slate-200 dark:border-slate-800">
                                Przebieg B ({runB.id} — {runB.status})
                              </div>
                              <pre className="whitespace-pre-wrap break-all text-slate-700 dark:text-slate-300">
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
              <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
                <div className="p-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Zestawienie Krok po Kroku (Przebieg A vs Przebieg B)
                  </h3>
                  <span className="text-xs font-mono tabular-nums text-slate-500">
                    Wyrównane kroki: {deltas.stepByStepAlignment.length}
                  </span>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B0F17] text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                        <th className="py-2.5 px-3 font-mono">#</th>
                        <th className="py-2.5 px-3">Przebieg A — Krok i Narzędzie</th>
                        <th className="py-2.5 px-3 text-right font-mono">A (Tok / Czas / RAM)</th>
                        <th className="py-2.5 px-3">Przebieg B — Krok i Narzędzie</th>
                        <th className="py-2.5 px-3 text-right font-mono">B (Tok / Czas / RAM)</th>
                        <th className="py-2.5 px-3 text-right font-mono">Różnica (B − A)</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                      {deltas.stepByStepAlignment.map((row) => (
                        <tr key={row.stepIndex} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                          <td className="py-2.5 px-3 font-mono tabular-nums text-slate-500">
                            #{row.stepIndex}
                          </td>
                          <td className="py-2.5 px-3">
                            {row.stepA ? (
                              <div className="space-y-0.5">
                                <p className="font-medium text-slate-900 dark:text-slate-100">
                                  {row.stepA.title}
                                </p>
                                <p className="text-[11px] font-mono text-slate-500">
                                  {row.stepA.kind} {row.stepA.tool ? `· ${row.stepA.tool}` : ''}
                                </p>
                              </div>
                            ) : (
                              <span className="text-slate-400 italic">— brak kroku —</span>
                            )}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                            {row.stepA
                              ? `${row.stepA.tokens} tok · ${row.stepA.durationMs} ms · ${row.stepA.memoryMb} MB`
                              : '—'}
                          </td>
                          <td className="py-2.5 px-3">
                            {row.stepB ? (
                              <div className="space-y-0.5">
                                <p className="font-medium text-slate-900 dark:text-slate-100">
                                  {row.stepB.title}
                                </p>
                                <p className="text-[11px] font-mono text-slate-500">
                                  {row.stepB.kind} {row.stepB.tool ? `· ${row.stepB.tool}` : ''}
                                </p>
                              </div>
                            ) : (
                              <span className="text-slate-400 italic">— zakończono wcześniej —</span>
                            )}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                            {row.stepB
                              ? `${row.stepB.tokens} tok · ${row.stepB.durationMs} ms · ${row.stepB.memoryMb} MB`
                              : '—'}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                            <span
                              className={
                                row.tokenDiff < 0
                                  ? 'text-emerald-600 dark:text-emerald-400'
                                  : row.tokenDiff > 0
                                    ? 'text-amber-600 dark:text-amber-400'
                                    : 'text-slate-500'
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
          const filteredLogs = (analytics?.aggregatedLogs ?? []).filter(
            (ev) => guardianLogFilter === 'all' || ev.eventType === guardianLogFilter,
          )

          return (
            <div className="space-y-5">
              {/* Top Control & Configuration Strip for Agent Health Guardian */}
              <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <ShieldAlert className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                      <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                        Strażnik Zdrowia Agentów & Przeglądarka Cyklu Odzyskiwania (Health Guardian Logs & Recovery Efficacy)
                      </h2>
                    </div>
                    <p className="text-xs text-slate-600 dark:text-slate-400 max-w-3xl">
                      Agreguje zdarzenia automatycznego resetu i ponowienia (auto-reset &amp; retry), wizualizuje 4-etapowy cykl odzyskiwania zawieszonych procesów i wylicza wskaźnik <strong>Recovery Efficacy Score</strong> dla każdej konfiguracji agenta.
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={guardianBusy}
                      onClick={() => void handleSimulateStuckRun()}
                      className="px-3 py-2 text-xs font-medium rounded-md border border-amber-500/70 text-amber-800 dark:text-amber-300 hover:bg-amber-50 dark:hover:bg-amber-950/30 cursor-pointer"
                    >
                      Symuluj zawieszony proces z pętlą błędów
                    </button>
                    <button
                      type="button"
                      disabled={guardianBusy}
                      onClick={() => void handleScanHealthGuardian(false)}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-md bg-blue-600 hover:bg-blue-500 text-white cursor-pointer"
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${guardianBusy ? 'animate-spin' : ''}`} />
                      Skanuj logi procesów teraz
                    </button>
                  </div>
                </div>

                {/* Recovery Efficacy Score KPI Strip */}
                {analytics && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 pt-2">
                    <div className="p-3.5 rounded-lg bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 space-y-1">
                      <span className="text-[11px] text-slate-500 block">
                        Ogólny Wskaźnik Skuteczności Odzyskiwania (Recovery Efficacy Score)
                      </span>
                      <div className="flex items-baseline justify-between font-mono tabular-nums">
                        <span className="text-lg font-semibold text-emerald-600 dark:text-emerald-400">
                          {analytics.overallRecoveryEfficacyScore}%
                        </span>
                        <span className="text-xs text-slate-500">
                          {analytics.recoveryCycles.filter((c) => c.cycleStatus === 'recovered').length}/{analytics.recoveryCycles.length || 1} odzyskanych
                        </span>
                      </div>
                    </div>

                    <div className="p-3.5 rounded-lg bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 space-y-1">
                      <span className="text-[11px] text-slate-500 block">
                        Zagregowane Zdarzenia Auto-Reset i Retry
                      </span>
                      <div className="flex items-baseline justify-between font-mono tabular-nums">
                        <span className="text-lg font-semibold text-slate-900 dark:text-slate-100">
                          {analytics.totalAutoResetEvents} resetów · {analytics.totalRetryEvents} retry
                        </span>
                        <span className="text-xs text-emerald-600 dark:text-emerald-400">
                          {analytics.successfulRecoveryRatePct}% sukcesu
                        </span>
                      </div>
                    </div>

                    <div className="p-3.5 rounded-lg bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 space-y-1">
                      <span className="text-[11px] text-slate-500 block">
                        Średni Czas Odzyskania Procesu (MTTR)
                      </span>
                      <div className="flex items-baseline justify-between font-mono tabular-nums">
                        <span className="text-lg font-semibold text-slate-900 dark:text-slate-100">
                          {analytics.avgTimeToRecoverMs.toLocaleString('pl-PL')} ms
                        </span>
                        <span className="text-xs text-slate-500">od detekcji do weryfikacji</span>
                      </div>
                    </div>

                    <div className="p-3.5 rounded-lg bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 space-y-1">
                      <span className="text-[11px] text-slate-500 block">
                        Zaoszczędzony Budżet Tokenów (Ominięte Pętle)
                      </span>
                      <div className="flex items-baseline justify-between font-mono tabular-nums">
                        <span className="text-lg font-semibold text-blue-600 dark:text-blue-400">
                          {analytics.totalTokensSavedByGuardian.toLocaleString('pl-PL')} tok
                        </span>
                        <span className="text-xs text-slate-500">przerwane kaskady</span>
                      </div>
                    </div>
                  </div>
                )}

                {/* Guardian Telemetry & Toggles */}
                <div className="grid grid-cols-1 md:grid-cols-12 gap-4 pt-3 border-t border-slate-200 dark:border-slate-800 items-center">
                  <div className="md:col-span-6 flex flex-wrap items-center gap-4 text-xs">
                    <label className="inline-flex items-center gap-2 font-medium text-slate-800 dark:text-slate-200 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={Boolean(gData?.config.enabled ?? true)}
                        disabled={guardianBusy}
                        onChange={(e) => void handleUpdateGuardianConfig({ enabled: e.target.checked })}
                        className="rounded border-slate-300 dark:border-slate-700"
                      />
                      <span>Monitoring pętli błędów aktywny</span>
                    </label>

                    <label className="inline-flex items-center gap-2 font-medium text-slate-800 dark:text-slate-200 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={Boolean(gData?.config.autoResetAndRetry ?? false)}
                        disabled={guardianBusy}
                        onChange={(e) => void handleUpdateGuardianConfig({ autoResetAndRetry: e.target.checked })}
                        className="rounded border-slate-300 dark:border-slate-700"
                      />
                      <span>Automatyczny Reset-and-Retry przy skanie</span>
                    </label>
                  </div>

                  <div className="md:col-span-6 flex flex-wrap items-center justify-end gap-3 text-xs font-mono tabular-nums text-slate-600 dark:text-slate-400">
                    <span>Przeskanowane przebiegi: {gData?.totalRunsInspected ?? 0}</span>
                    <span aria-hidden="true">·</span>
                    <span className="text-amber-700 dark:text-amber-400 font-semibold">
                      Wykryte zawieszone: {gData?.activeStuckCount ?? 0}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="text-emerald-700 dark:text-emerald-400 font-semibold">
                      Zresetowane i ponowione: {gData?.totalRetriedCount ?? 0}
                    </span>
                  </div>
                </div>

                {/* Threshold & Retry Parameter Controls */}
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 pt-3 border-t border-slate-200 dark:border-slate-800 items-end">
                  <div>
                    <label className="block text-[11px] font-medium text-slate-700 dark:text-slate-300 mb-1">
                      Próg powtórzeń błędu (2–8)
                    </label>
                    <input
                      type="number"
                      min={2}
                      max={8}
                      value={guardianThresholdDraft}
                      onChange={(e) => setGuardianThresholdDraft(Number.parseInt(e.target.value, 10) || 2)}
                      className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-slate-700 dark:text-slate-300 mb-1">
                      Okno inspekcji kroków (3–20)
                    </label>
                    <input
                      type="number"
                      min={3}
                      max={20}
                      value={guardianWindowDraft}
                      onChange={(e) => setGuardianWindowDraft(Number.parseInt(e.target.value, 10) || 6)}
                      className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-slate-700 dark:text-slate-300 mb-1">
                      Bonus kroków przy Retry (+kroków)
                    </label>
                    <input
                      type="number"
                      min={0}
                      max={10}
                      value={guardianStepBonusDraft}
                      onChange={(e) => setGuardianStepBonusDraft(Number.parseInt(e.target.value, 10) || 2)}
                      className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-slate-700 dark:text-slate-300 mb-1">
                      Mnożnik budżetu tokenów przy Retry
                    </label>
                    <input
                      type="number"
                      min={1.0}
                      max={2.5}
                      step={0.05}
                      value={guardianTokenMultiplierDraft}
                      onChange={(e) => setGuardianTokenMultiplierDraft(Number.parseFloat(e.target.value) || 1.25)}
                      className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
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
                      className="w-full py-1.5 px-3 text-xs font-medium rounded-md border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                    >
                      Zapisz parametry Guardian
                    </button>
                  </div>
                </div>
              </div>

              {/* Per-Agent-Configuration Recovery Efficacy Score Cards & 4-Stage Recovery Cycle Visualizer */}
              {analytics && (
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
                  {/* Left 5 Cols: Recovery Efficacy Score per Agent Configuration */}
                  <div className="lg:col-span-5 bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-3">
                    <div className="flex items-center justify-between">
                      <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                        Skuteczność Odzyskiwania wg Konfiguracji Agenta (Recovery Efficacy Score)
                      </h3>
                      <span className="text-xs font-mono tabular-nums text-slate-500">
                        {analytics.configEfficacyScores.length} konfiguracji
                      </span>
                    </div>

                    <div className="space-y-3">
                      {analytics.configEfficacyScores.map((cfg) => (
                        <div
                          key={cfg.configId}
                          className="p-3.5 rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 space-y-2"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div>
                              <p className="text-xs font-semibold text-slate-900 dark:text-slate-100 font-mono">
                                {cfg.configLabel}
                              </p>
                              <p className="text-[11px] font-mono text-slate-500 truncate max-w-xs">
                                Wzorzec: {cfg.dominantErrorPattern}
                              </p>
                            </div>
                            <div className="text-right font-mono tabular-nums shrink-0">
                              <span className="text-sm font-semibold text-emerald-600 dark:text-emerald-400">
                                {cfg.recoveryEfficacyScore}% ({cfg.efficacyGrade.toUpperCase()})
                              </span>
                              <span className="block text-[10px] text-slate-500">
                                Recovery Efficacy
                              </span>
                            </div>
                          </div>

                          <div className="h-1.5 rounded bg-slate-200 dark:bg-slate-800 overflow-hidden">
                            <div
                              className="h-full bg-emerald-600 dark:bg-emerald-500"
                              style={{ width: `${Math.min(100, cfg.recoveryEfficacyScore)}%` }}
                            />
                          </div>

                          <div className="flex flex-wrap items-center gap-x-2 text-[11px] font-mono tabular-nums text-slate-500">
                            <span>Incydenty: {cfg.totalStuckIncidents}</span>
                            <span aria-hidden="true">·</span>
                            <span>Auto-Reset: {cfg.autoResetCount}</span>
                            <span aria-hidden="true">·</span>
                            <span className="text-emerald-600 dark:text-emerald-400">
                              Odzyskane: {cfg.successfulRecoveries}
                            </span>
                            <span aria-hidden="true">·</span>
                            <span>MTTR: {cfg.avgRecoveryTimeMs} ms</span>
                            <span aria-hidden="true">·</span>
                            <span>Zaoszczędzone: {cfg.totalTokensPreserved.toLocaleString('pl-PL')} tok</span>
                          </div>
                          <p className="text-[11px] text-slate-600 dark:text-slate-400">
                            {cfg.recommendedConfigTuning}
                          </p>
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* Right 7 Cols: 4-Stage Recovery Cycle Visualizer */}
                  <div className="lg:col-span-7 bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-3">
                    <div className="flex items-center justify-between">
                      <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                        Wizualizacja 4-Etapowego Cyklu Odzyskiwania Procesów (Recovery Cycle Visualizer)
                      </h3>
                      <span className="text-xs font-mono tabular-nums text-slate-500">
                        Cykle: {analytics.recoveryCycles.length}
                      </span>
                    </div>

                    <div className="space-y-3">
                      {analytics.recoveryCycles.map((cycle) => (
                        <div
                          key={cycle.incidentId}
                          className="p-3.5 rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 space-y-3"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="space-y-0.5">
                              <p className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                                {cycle.runTitle}
                              </p>
                              <div className="flex flex-wrap items-center gap-x-2 text-[11px] font-mono tabular-nums text-slate-500">
                                <span>Run: {cycle.stuckRunId}</span>
                                {cycle.retryRunId && (
                                  <>
                                    <span aria-hidden="true">→</span>
                                    <span className="text-emerald-600 dark:text-emerald-400">
                                      Retry: {cycle.retryRunId}
                                    </span>
                                  </>
                                )}
                                <span aria-hidden="true">·</span>
                                <span>Konfiguracja: {cycle.agentConfigLabel}</span>
                              </div>
                            </div>

                            <div className="flex items-center gap-3 text-xs font-mono tabular-nums">
                              <span>
                                MTTR: <strong>{cycle.mttrMs} ms</strong>
                              </span>
                              <span aria-hidden="true">·</span>
                              <span
                                className={`font-semibold ${
                                  cycle.cycleStatus === 'recovered'
                                    ? 'text-emerald-600 dark:text-emerald-400'
                                    : 'text-amber-600 dark:text-amber-400'
                                }`}
                              >
                                Skuteczność cyklu: {cycle.recoveryEfficacyPct}%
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
                                    ? 'bg-emerald-50/50 dark:bg-emerald-950/20 border-emerald-300/80 dark:border-emerald-800/80'
                                    : st.status === 'active'
                                      ? 'bg-amber-50/60 dark:bg-amber-950/25 border-amber-300 dark:border-amber-800'
                                      : 'bg-white dark:bg-[#111827] border-slate-200 dark:border-slate-800 opacity-75'
                                }`}
                              >
                                <div className="flex items-center justify-between font-mono tabular-nums text-[10px]">
                                  <span className="font-semibold text-slate-800 dark:text-slate-200">
                                    ETAP {st.stage}/4
                                  </span>
                                  <span
                                    className={
                                      st.status === 'completed'
                                        ? 'text-emerald-600 dark:text-emerald-400 font-semibold'
                                        : st.status === 'active'
                                          ? 'text-amber-600 dark:text-amber-400 font-semibold'
                                          : 'text-slate-400'
                                    }
                                  >
                                    {st.metricBadge}
                                  </span>
                                </div>
                                <p className="font-semibold text-[11px] text-slate-900 dark:text-slate-100">
                                  {st.label}
                                </p>
                                <p className="text-[10px] text-slate-600 dark:text-slate-400 line-clamp-2">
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
                <div className="lg:col-span-5 bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg divide-y divide-slate-200 dark:divide-slate-800">
                  <div className="p-4 flex items-center justify-between">
                    <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                      Incydenty Zawieszonych Procesów ({incidents.length})
                    </h3>
                    <span className="text-[11px] font-mono text-slate-500">
                      próg ≥ {gData?.config.repeatErrorThreshold ?? 2}x błąd
                    </span>
                  </div>

                  {incidents.length === 0 ? (
                    <div className="p-6 text-center space-y-2">
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        Brak wykrytych zawieszonych procesów z powtarzającymi się sekwencjami błędów.
                      </p>
                      <button
                        type="button"
                        disabled={guardianBusy}
                        onClick={() => void handleSimulateStuckRun()}
                        className="px-3 py-1.5 text-xs font-medium rounded-md border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                      >
                        Utwórz testowy zawieszony proces (3x ENOENT)
                      </button>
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
                              ? 'bg-blue-50/60 dark:bg-blue-950/25'
                              : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                          }`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                              {inc.runTitle}
                            </p>
                            <span
                              className={`text-[11px] font-mono tabular-nums font-semibold shrink-0 ${
                                inc.status === 'retried'
                                  ? 'text-emerald-600 dark:text-emerald-400'
                                  : 'text-amber-600 dark:text-amber-400'
                              }`}
                            >
                              {inc.status === 'retried' ? `RETRIED (#${inc.retryAttempt})` : 'STUCK DETECTED'}
                            </span>
                          </div>
                          <p className="text-xs font-mono text-red-600 dark:text-red-400 mt-1 truncate">
                            {inc.errorSignature}
                          </p>
                          <div className="mt-2 flex flex-wrap items-center gap-x-2 text-[11px] font-mono tabular-nums text-slate-500">
                            <span>Run: {inc.runId}</span>
                            <span aria-hidden="true">·</span>
                            <span>Powtórzenia: {inc.repeatingErrorCount}x</span>
                            <span aria-hidden="true">·</span>
                            <span>Wzorzec: {inc.patternKind}</span>
                          </div>
                        </button>
                      )
                    })
                  )}
                </div>

                {/* Right Column: Selected Incident Log Evidence & Reset-and-Retry Parameters */}
                <div className="lg:col-span-7 bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-5">
                  {!activeIncident ? (
                    <p className="text-sm text-slate-500 dark:text-slate-400">
                      Wybierz incydent zawieszonego procesu po lewej stronie lub kliknij „Symuluj zawieszony proces z pętlą błędów”, aby przetestować automatyczne wykrywanie i procedurę Reset-and-Retry.
                    </p>
                  ) : (
                    <>
                      <div className="flex flex-wrap items-start justify-between gap-4 pb-4 border-b border-slate-200 dark:border-slate-800">
                        <div className="space-y-1">
                          <div className="flex flex-wrap items-center gap-2 text-xs font-mono text-slate-500">
                            <span>incydent: {activeIncident.id}</span>
                            <span aria-hidden="true">·</span>
                            <span>proces: {activeIncident.runId}</span>
                            <span aria-hidden="true">·</span>
                            <span>próby retry: {activeIncident.retryAttempt}/{activeIncident.maxRetryAttempts}</span>
                          </div>
                          <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                            {activeIncident.runTitle}
                          </h3>
                          <p className="text-xs font-mono text-red-600 dark:text-red-400">
                            Sygnatura pętli ({activeIncident.repeatingErrorCount}x powtórzenie): {activeIncident.errorSignature}
                          </p>
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            disabled={guardianBusy}
                            onClick={() => void handleTriggerResetAndRetry(activeIncident.id, activeIncident.runId)}
                            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-md bg-blue-600 hover:bg-blue-500 text-white cursor-pointer"
                          >
                            <RefreshCw className={`w-3.5 h-3.5 ${guardianBusy ? 'animate-spin' : ''}`} />
                            {activeIncident.status === 'retried'
                              ? 'Ponów Reset-and-Retry'
                              : 'Wykonaj Reset-and-Retry ze zaktualizowanym promptem'}
                          </button>
                        </div>
                      </div>

                      {/* Repeating Error Sequence Log Excerpts */}
                      <div className="space-y-2">
                        <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                          Dowody z Logów Wykonawczych — Powtarzająca się Sekwencja Błędów ({activeIncident.errorExcerpts.length})
                        </h4>
                        <div className="p-3.5 rounded-md bg-slate-900 text-slate-100 font-mono text-xs space-y-1.5">
                          {activeIncident.errorExcerpts.map((line, idx) => (
                            <div key={idx} className="text-red-300">
                              {line}
                            </div>
                          ))}
                        </div>
                      </div>

                      {/* Parameter Adjustments Applied by Health Guardian */}
                      <div className="space-y-2">
                        <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                          Korekty Parametrów Procedury Reset-and-Retry
                        </h4>
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 p-3.5 rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 text-xs font-mono tabular-nums">
                          <div>
                            <span className="text-[11px] text-slate-500 block font-sans">Limit kroków wykonania</span>
                            <span className="font-semibold text-slate-900 dark:text-slate-100">
                              {activeIncident.updatedPromptParameters.originalMaxSteps} → {activeIncident.updatedPromptParameters.updatedMaxSteps} kroków
                            </span>
                          </div>
                          <div>
                            <span className="text-[11px] text-slate-500 block font-sans">Budżet tokenów przebiegu</span>
                            <span className="font-semibold text-slate-900 dark:text-slate-100">
                              {activeIncident.updatedPromptParameters.originalMaxTokenBudget.toLocaleString('pl-PL')} → {activeIncident.updatedPromptParameters.updatedMaxTokenBudget.toLocaleString('pl-PL')} tok
                            </span>
                          </div>
                          <div>
                            <span className="text-[11px] text-slate-500 block font-sans">Grupy narzędzi diagnostycznych</span>
                            <span className="font-semibold text-slate-900 dark:text-slate-100">
                              {activeIncident.updatedPromptParameters.updatedToolGroups.join(', ')}
                            </span>
                          </div>
                        </div>

                        <ul className="space-y-1 text-xs text-slate-600 dark:text-slate-400">
                          {activeIncident.updatedPromptParameters.parameterAdjustments.map((adj, idx) => (
                            <li key={idx}>• {adj}</li>
                          ))}
                        </ul>
                      </div>

                      {/* Updated Prompt Parameter Editor */}
                      <div className="space-y-1.5">
                        <label
                          htmlFor="guardian-updated-prompt"
                          className="block text-xs font-semibold text-slate-800 dark:text-slate-200"
                        >
                          Zaktualizowany Prompt dla Przebiegu Naprawczego (z dyrektywą ominięcia pętli błędów)
                        </label>
                        <textarea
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
                          className="w-full px-3 py-2 text-xs font-mono rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
                        />
                      </div>

                      {/* Resolution Summary & Retry Run Link */}
                      {activeIncident.status === 'retried' && activeIncident.retryRunId && (
                        <div className="p-4 rounded-md bg-emerald-50/70 dark:bg-emerald-950/25 border border-emerald-200 dark:border-emerald-900 space-y-2">
                          <p className="text-xs font-semibold text-emerald-900 dark:text-emerald-300">
                            Procedura Reset-and-Retry wykonana pomyślnie (Nowy proces: {activeIncident.retryRunId})
                          </p>
                          <p className="text-xs text-emerald-800 dark:text-emerald-300/90">
                            {activeIncident.resolutionSummary}
                          </p>
                          <div className="flex flex-wrap items-center gap-2 pt-1">
                            <button
                              type="button"
                              onClick={() => {
                                setSelectedRunId(activeIncident.retryRunId)
                                setMode('runner')
                              }}
                              className="px-3 py-1.5 text-xs font-medium rounded-md bg-emerald-700 hover:bg-emerald-600 text-white cursor-pointer"
                            >
                              Otwórz przebieg naprawczy ({activeIncident.retryRunId}) w Poligonie
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setCompareRunAId(activeIncident.runId)
                                setCompareRunBId(activeIncident.retryRunId!)
                                setMode('comparison')
                                void handleLoadComparison(activeIncident.runId, activeIncident.retryRunId!)
                              }}
                              className="px-3 py-1.5 text-xs font-medium rounded-md border border-emerald-700/60 text-emerald-800 dark:text-emerald-300 hover:bg-emerald-100/60 dark:hover:bg-emerald-900/30 cursor-pointer"
                            >
                              Porównaj zawieszony proces z naprawczym (A/B)
                            </button>
                          </div>
                        </div>
                      )}
                    </>
                  )}
                </div>
              </div>

              {/* Aggregated Auto-Reset & Retry Logs Viewer */}
              {analytics && (
                <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
                  <div className="p-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
                    <div className="space-y-0.5">
                      <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                        Przeglądarka Zagregowanych Logów Auto-Reset i Retry (Agent Health Guardian Logs Viewer)
                      </h3>
                      <p className="text-xs text-slate-600 dark:text-slate-400">
                        Chronologiczny strumień zdarzeń detekcji pętli błędów, automatycznego resetu, mutacji promptu oraz weryfikacji odzyskania procesu.
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      {(
                        [
                          { id: 'all', label: `Wszystkie (${analytics.aggregatedLogs.length})` },
                          { id: 'stuck_detected', label: '1. Detekcja pętli' },
                          { id: 'auto_reset_executed', label: '2. Auto-Reset' },
                          { id: 'prompt_mutated', label: '3. Mutacja promptu' },
                          { id: 'retry_launched', label: '4a. Start Retry' },
                          { id: 'recovery_verified', label: '4b. Weryfikacja odzyskania' },
                        ] as const
                      ).map((tab) => (
                        <button
                          key={tab.id}
                          type="button"
                          onClick={() => setGuardianLogFilter(tab.id)}
                          className={`px-2.5 py-1 text-xs font-medium rounded-md border transition-colors cursor-pointer ${
                            guardianLogFilter === tab.id
                              ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900 border-slate-900 dark:border-slate-100'
                              : 'bg-slate-50 dark:bg-[#0B0F17] border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
                          }`}
                        >
                          {tab.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="divide-y divide-slate-200 dark:divide-slate-800">
                    {filteredLogs.length === 0 ? (
                      <div className="p-6 text-center text-xs text-slate-500">
                        Brak zdarzeń w logach Health Guardian dla wybranego filtru.
                      </div>
                    ) : (
                      filteredLogs.map((ev) => (
                        <div
                          key={ev.id}
                          className="p-4 hover:bg-slate-50/70 dark:hover:bg-slate-800/30 flex flex-wrap items-start justify-between gap-3"
                        >
                          <div className="space-y-1 max-w-3xl">
                            <div className="flex flex-wrap items-center gap-x-2 text-[11px] font-mono tabular-nums text-slate-500">
                              <span
                                className={`font-semibold ${
                                  ev.eventType === 'recovery_verified'
                                    ? 'text-emerald-600 dark:text-emerald-400'
                                    : ev.eventType === 'stuck_detected'
                                      ? 'text-amber-600 dark:text-amber-400'
                                      : 'text-blue-600 dark:text-blue-400'
                                }`}
                              >
                                [ETAP {ev.stageIndex}/4 · {ev.eventType.toUpperCase()}]
                              </span>
                              <span aria-hidden="true">·</span>
                              <span>Run: {ev.stuckRunId}</span>
                              {ev.retryRunId && (
                                <>
                                  <span aria-hidden="true">→</span>
                                  <span>Retry: {ev.retryRunId}</span>
                                </>
                              )}
                              <span aria-hidden="true">·</span>
                              <span>Konfiguracja: {ev.agentConfigurationId}</span>
                              <span aria-hidden="true">·</span>
                              <span>{formatTimestamp(ev.ts)}</span>
                            </div>
                            <p className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                              {ev.logMessage}
                            </p>
                            <p className="text-xs font-mono text-slate-600 dark:text-slate-400">
                              {ev.promptDiffExcerpt}
                            </p>
                          </div>

                          <div className="text-right font-mono tabular-nums text-xs shrink-0 space-y-0.5">
                            <span className="block text-slate-700 dark:text-slate-300">
                              MTTR: {ev.durationToRecoverMs} ms
                            </span>
                            {ev.tokensSavedByEarlyReset > 0 && (
                              <span className="block text-emerald-600 dark:text-emerald-400 font-semibold">
                                Zaoszczędzone: +{ev.tokensSavedByEarlyReset.toLocaleString('pl-PL')} tok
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
            all: 'Wszystkie kategorie',
            security_audit: 'Audyt Bezpieczeństwa & PolicyGate',
            progressive_coding: 'Progresywne Kodowanie (L1/L2)',
            rag_knowledge_vault: 'Hybrid RAG & Knowledge Vault',
            multi_agent_collab: 'Orkiestracja Wieloagentowa',
            finops_optimization: 'FinOps & Kompresja Śladów',
            custom: 'Szablony Własne Operatora',
          }

          return (
            <div className="space-y-5">
              {/* Top control strip for Template Library */}
              <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <FileCode2 className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                      <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                        Biblioteka Szablonów Przepływów Dojo (Reusable JSON Templates)
                      </h2>
                    </div>
                    <p className="text-xs text-slate-600 dark:text-slate-400 max-w-3xl">
                      Zapisuj, eksportuj, importuj i wdrażaj jednym kliknięciem złożone wielokrokowe przepływy wykonawcze jako przenośne szablony JSON (<code className="font-mono">mcp-aio.dojo-template.v1</code>) z wbudowanymi bramkami weryfikacji.
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setShowImportTemplatePanel((v) => !v)
                        setShowSaveTemplatePanel(false)
                      }}
                      className="px-3 py-2 text-xs font-medium rounded-md border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                    >
                      {showImportTemplatePanel ? 'Zamknij import JSON' : 'Importuj udostępniony JSON'}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setTplName(title || 'Wielokrokowy Przepływ Dojo')
                        setShowSaveTemplatePanel((v) => !v)
                        setShowImportTemplatePanel(false)
                      }}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-md bg-blue-600 hover:bg-blue-500 text-white cursor-pointer"
                    >
                      <FileCode2 className="w-3.5 h-3.5" />
                      {showSaveTemplatePanel ? 'Zamknij kreator szablonu' : 'Zapisz bieżący przepływ jako szablon JSON'}
                    </button>
                  </div>
                </div>

                {/* Filter & Search bar */}
                <div className="grid grid-cols-1 md:grid-cols-12 gap-3 pt-2 border-t border-slate-200 dark:border-slate-800">
                  <div className="md:col-span-5 relative">
                    <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={templateSearchQuery}
                      onChange={(e) => setTemplateSearchQuery(e.target.value)}
                      placeholder="Szukaj szablonu po nazwie, slugu, tagach lub narzędziu…"
                      className="w-full pl-8 pr-3 py-1.5 text-xs rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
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
                            ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900 border-slate-900 dark:border-slate-100 font-medium'
                            : 'bg-slate-50 dark:bg-[#0B0F17] border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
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
                    className="p-4 rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 space-y-3"
                  >
                    <div className="flex items-center justify-between">
                      <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                        Importuj udostępniony szablon JSON (mcp-aio.dojo-template.v1)
                      </h3>
                      <button
                        type="button"
                        onClick={() => {
                          if (activeTemplate) {
                            setImportJsonText(JSON.stringify(activeTemplate, null, 2))
                          }
                        }}
                        className="text-[11px] text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                      >
                        Wstaw przykładowy schemat z wybranego szablonu
                      </button>
                    </div>
                    <textarea
                      rows={7}
                      value={importJsonText}
                      onChange={(e) => setImportJsonText(e.target.value)}
                      placeholder='{"schemaVersion": "mcp-aio.dojo-template.v1", "name": "...", "executionConfig": {...}, "multiStepWorkflow": [...]}'
                      className="w-full px-3 py-2 text-xs font-mono rounded-md bg-white dark:bg-[#111827] border border-slate-300 dark:border-slate-700"
                    />
                    <div className="flex justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setShowImportTemplatePanel(false)}
                        className="px-3 py-1.5 text-xs rounded-md border border-slate-300 dark:border-slate-700 cursor-pointer"
                      >
                        Anuluj
                      </button>
                      <button
                        type="submit"
                        disabled={templateBusy || !importJsonText.trim()}
                        className="px-3.5 py-1.5 text-xs font-medium rounded-md bg-blue-600 hover:bg-blue-500 text-white disabled:opacity-50 cursor-pointer"
                      >
                        {templateBusy ? 'Importowanie…' : 'Zaimportuj szablon do biblioteki'}
                      </button>
                    </div>
                  </form>
                )}

                {/* Save Current Workflow as JSON Template Panel */}
                {showSaveTemplatePanel && (
                  <form
                    onSubmit={handleSaveCurrentAsTemplate}
                    className="p-4 rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 space-y-4"
                  >
                    <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                      Zapisz wielokrokowy przepływ wykonawczy jako szablon JSON
                    </h3>
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                      <div>
                        <label className="block text-[11px] font-medium text-slate-700 dark:text-slate-300 mb-1">
                          Nazwa szablonu
                        </label>
                        <input
                          type="text"
                          value={tplName}
                          onChange={(e) => setTplName(e.target.value)}
                          className="w-full px-2.5 py-1.5 text-xs rounded-md bg-white dark:bg-[#111827] border border-slate-300 dark:border-slate-700"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-medium text-slate-700 dark:text-slate-300 mb-1">
                          Kategoria przepływu
                        </label>
                        <select
                          value={tplCategory}
                          onChange={(e) => setTplCategory(e.target.value as DojoTemplateCategory)}
                          className="w-full px-2.5 py-1.5 text-xs rounded-md bg-white dark:bg-[#111827] border border-slate-300 dark:border-slate-700"
                        >
                          <option value="security_audit">Audyt Bezpieczeństwa & PolicyGate</option>
                          <option value="progressive_coding">Progresywne Kodowanie (L1/L2)</option>
                          <option value="rag_knowledge_vault">Hybrid RAG & Knowledge Vault</option>
                          <option value="multi_agent_collab">Orkiestracja Wieloagentowa</option>
                          <option value="finops_optimization">FinOps & Kompresja Śladów</option>
                          <option value="custom">Szablon Własny Operatora</option>
                        </select>
                      </div>
                      <div>
                        <label className="block text-[11px] font-medium text-slate-700 dark:text-slate-300 mb-1">
                          Tagi (rozdzielone przecinkami)
                        </label>
                        <input
                          type="text"
                          value={tplTagsRaw}
                          onChange={(e) => setTplTagsRaw(e.target.value)}
                          className="w-full px-2.5 py-1.5 text-xs font-mono rounded-md bg-white dark:bg-[#111827] border border-slate-300 dark:border-slate-700"
                        />
                      </div>
                    </div>

                    <div>
                      <label className="block text-[11px] font-medium text-slate-700 dark:text-slate-300 mb-1">
                        Opis przeznaczenia szablonu
                      </label>
                      <input
                        type="text"
                        value={tplDescription}
                        onChange={(e) => setTplDescription(e.target.value)}
                        className="w-full px-2.5 py-1.5 text-xs rounded-md bg-white dark:bg-[#111827] border border-slate-300 dark:border-slate-700"
                      />
                    </div>

                    <div className="space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="text-[11px] font-semibold text-slate-700 dark:text-slate-300">
                          Kroki przepływu wykonawczego i bramki weryfikacji ({tplWorkflowSteps.length})
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            setTplWorkflowSteps((prev) => [
                              ...prev,
                              {
                                stepOrder: prev.length + 1,
                                phaseTitle: `Faza ${prev.length + 1}: Weryfikacja i komit wyników`,
                                objective: 'Sprawdź spójność rezultatów i zapisz ślad w pamięci.',
                                recommendedTool: 'memory_set',
                                expectedArtifactOrMemoryKey: `workflow:step${prev.length + 1}:output`,
                                verificationGate: 'Potwierdzono zapis klucza bez błędów wykonania.',
                              },
                            ])
                          }
                          className="px-2.5 py-1 text-[11px] rounded-md border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                        >
                          + Dodaj krok przepływu
                        </button>
                      </div>

                      <div className="space-y-2">
                        {tplWorkflowSteps.map((step, idx) => (
                          <div
                            key={idx}
                            className="p-3 rounded-md bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 grid grid-cols-1 md:grid-cols-12 gap-2 items-start"
                          >
                            <div className="md:col-span-3">
                              <label className="block text-[10px] font-mono text-slate-500 mb-0.5">
                                Krok #{idx + 1} — Tytuł fazy
                              </label>
                              <input
                                type="text"
                                value={step.phaseTitle}
                                onChange={(e) => {
                                  const val = e.target.value
                                  setTplWorkflowSteps((prev) =>
                                    prev.map((s, i) => (i === idx ? { ...s, phaseTitle: val } : s)),
                                  )
                                }}
                                className="w-full px-2 py-1 text-xs rounded bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
                              />
                            </div>
                            <div className="md:col-span-3">
                              <label className="block text-[10px] font-mono text-slate-500 mb-0.5">
                                Cel operacyjny kroku
                              </label>
                              <input
                                type="text"
                                value={step.objective}
                                onChange={(e) => {
                                  const val = e.target.value
                                  setTplWorkflowSteps((prev) =>
                                    prev.map((s, i) => (i === idx ? { ...s, objective: val } : s)),
                                  )
                                }}
                                className="w-full px-2 py-1 text-xs rounded bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
                              />
                            </div>
                            <div className="md:col-span-2">
                              <label className="block text-[10px] font-mono text-slate-500 mb-0.5">
                                Narzędzie MCP
                              </label>
                              <input
                                type="text"
                                value={step.recommendedTool}
                                onChange={(e) => {
                                  const val = e.target.value
                                  setTplWorkflowSteps((prev) =>
                                    prev.map((s, i) => (i === idx ? { ...s, recommendedTool: val } : s)),
                                  )
                                }}
                                className="w-full px-2 py-1 text-xs font-mono rounded bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
                              />
                            </div>
                            <div className="md:col-span-3">
                              <label className="block text-[10px] font-mono text-slate-500 mb-0.5">
                                Bramka weryfikacji (Verification Gate)
                              </label>
                              <input
                                type="text"
                                value={step.verificationGate}
                                onChange={(e) => {
                                  const val = e.target.value
                                  setTplWorkflowSteps((prev) =>
                                    prev.map((s, i) => (i === idx ? { ...s, verificationGate: val } : s)),
                                  )
                                }}
                                className="w-full px-2 py-1 text-xs rounded bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
                              />
                            </div>
                            <div className="md:col-span-1 flex justify-end pt-4">
                              {tplWorkflowSteps.length > 1 && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setTplWorkflowSteps((prev) => prev.filter((_, i) => i !== idx))
                                  }
                                  className="text-[11px] text-red-600 dark:text-red-400 hover:underline cursor-pointer"
                                >
                                  Usuń
                                </button>
                              )}
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>

                    <div className="flex items-center justify-between pt-2 border-t border-slate-200 dark:border-slate-800">
                      <span className="text-[11px] font-mono text-slate-500">
                        Konfiguracja bazowa: skill={chosenSkill || 'brak'} · grupy={selectedGroups.length} · maxSteps={maxSteps} · budżet={maxTokenBudget.toLocaleString('pl-PL')} tok
                      </span>
                      <div className="flex gap-2">
                        <button
                          type="button"
                          onClick={() => setShowSaveTemplatePanel(false)}
                          className="px-3 py-1.5 text-xs rounded-md border border-slate-300 dark:border-slate-700 cursor-pointer"
                        >
                          Anuluj
                        </button>
                        <button
                          type="submit"
                          disabled={templateBusy}
                          className="px-3.5 py-1.5 text-xs font-medium rounded-md bg-blue-600 hover:bg-blue-500 text-white disabled:opacity-50 cursor-pointer"
                        >
                          {templateBusy ? 'Zapisywanie…' : 'Zapisz szablon JSON'}
                        </button>
                      </div>
                    </div>
                  </form>
                )}
              </div>

              {/* Master-Detail Template Library Grid */}
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
                {/* Left column: Template Catalog List */}
                <div className="lg:col-span-5 bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg divide-y divide-slate-200 dark:divide-slate-800">
                  <div className="p-4 flex items-center justify-between">
                    <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                      Dostępne Szablony JSON ({filteredTemplates.length})
                    </h3>
                    <span className="text-[11px] font-mono text-slate-500">
                      mcp-aio.dojo-template.v1
                    </span>
                  </div>

                  {filteredTemplates.length === 0 ? (
                    <div className="p-6 text-center text-xs text-slate-500 dark:text-slate-400">
                      Brak szablonów spełniających kryteria filtra.
                    </div>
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
                              ? 'bg-blue-50/60 dark:bg-blue-950/25 border-l-2 border-l-blue-600'
                              : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                          }`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                              {tpl.name}
                            </p>
                            <span className="text-[11px] font-mono tabular-nums text-slate-500 shrink-0">
                              v{tpl.version} · {tpl.multiStepWorkflow.length} kroków
                            </span>
                          </div>
                          <p className="text-xs text-slate-600 dark:text-slate-400 mt-1 line-clamp-2">
                            {tpl.description}
                          </p>
                          <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                            <span>Kategoria: {tpl.category}</span>
                            <span aria-hidden="true">·</span>
                            <span>Wdrożenia: {tpl.deploymentsCount}</span>
                            <span aria-hidden="true">·</span>
                            <span>Budżet: {tpl.executionConfig.maxTokenBudget.toLocaleString('pl-PL')} tok</span>
                          </div>
                        </button>
                      )
                    })
                  )}
                </div>

                {/* Right column: Selected Template Multi-Step Workflow & JSON Export/Deploy */}
                <div className="lg:col-span-7 bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-5">
                  {!activeTemplate ? (
                    <p className="text-sm text-slate-500 dark:text-slate-400">
                      Wybierz szablon z listy po lewej stronie, aby przejrzeć wielokrokowy przepływ wykonawczy lub wdrożyć go w Poligonie Dojo.
                    </p>
                  ) : (
                    <>
                      <div className="flex flex-wrap items-start justify-between gap-4 pb-4 border-b border-slate-200 dark:border-slate-800">
                        <div className="space-y-1">
                          <div className="flex flex-wrap items-center gap-2 text-xs font-mono text-slate-500 dark:text-slate-400">
                            <span>slug: {activeTemplate.slug}</span>
                            <span aria-hidden="true">·</span>
                            <span>wersja: v{activeTemplate.version}</span>
                            <span aria-hidden="true">·</span>
                            <span>autor: {activeTemplate.author}</span>
                            <span aria-hidden="true">·</span>
                            <span>wdrożeń: {activeTemplate.deploymentsCount}</span>
                          </div>
                          <h3 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
                            {activeTemplate.name}
                          </h3>
                          <p className="text-xs text-slate-600 dark:text-slate-400">
                            {activeTemplate.description}
                          </p>
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            disabled={templateBusy}
                            onClick={() => void handleDeployTemplate(activeTemplate.id, false)}
                            className="px-3 py-2 text-xs font-medium rounded-md border border-blue-500/70 text-blue-700 dark:text-blue-300 hover:bg-blue-50 dark:hover:bg-blue-950/30 cursor-pointer"
                          >
                            Wczytaj do formularza Poligonu
                          </button>
                          <button
                            type="button"
                            disabled={templateBusy}
                            onClick={() => void handleDeployTemplate(activeTemplate.id, true)}
                            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-md bg-blue-600 hover:bg-blue-500 text-white cursor-pointer"
                          >
                            <Play className="w-3.5 h-3.5" />
                            Wdróż i uruchom teraz
                          </button>
                        </div>
                      </div>

                      {/* Execution Parameters Summary */}
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 p-3.5 rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 text-xs">
                        <div>
                          <span className="text-[11px] text-slate-500 block">Przypięty Skill</span>
                          <span className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                            {activeTemplate.executionConfig.skillSlug || 'brak'}
                          </span>
                        </div>
                        <div>
                          <span className="text-[11px] text-slate-500 block">Limit kroków ReAct</span>
                          <span className="font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100">
                            {activeTemplate.executionConfig.maxSteps} kroków
                          </span>
                        </div>
                        <div>
                          <span className="text-[11px] text-slate-500 block">Budżet tokenów</span>
                          <span className="font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100">
                            {activeTemplate.executionConfig.maxTokenBudget.toLocaleString('pl-PL')} tok
                          </span>
                        </div>
                        <div>
                          <span className="text-[11px] text-slate-500 block">Grupy narzędzi MCP</span>
                          <span className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                            {activeTemplate.executionConfig.allowedToolGroups.join(', ')}
                          </span>
                        </div>
                      </div>

                      {/* Ordered Multi-Step Workflow Phases */}
                      <div className="space-y-3">
                        <div className="flex items-center justify-between">
                          <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                            Wielokrokowy Przepływ Wykonawczy ({activeTemplate.multiStepWorkflow.length} etapów)
                          </h4>
                          <span className="text-[11px] font-mono text-slate-500">
                            Tagi: {activeTemplate.tags.join(', ')}
                          </span>
                        </div>

                        <div className="divide-y divide-slate-200 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-md">
                          {activeTemplate.multiStepWorkflow.map((step) => (
                            <div key={step.stepOrder} className="p-3.5 space-y-1.5">
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                                  Krok {step.stepOrder}: {step.phaseTitle}
                                </span>
                                <span className="text-[11px] font-mono text-blue-600 dark:text-blue-400">
                                  narzędzie: {step.recommendedTool}
                                </span>
                              </div>
                              <p className="text-xs text-slate-600 dark:text-slate-400">
                                {step.objective}
                              </p>
                              <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-[11px] font-mono text-slate-500 dark:text-slate-400">
                                <span>Klucz artefaktu/pamięci: {step.expectedArtifactOrMemoryKey}</span>
                                <span className="text-emerald-700 dark:text-emerald-400">
                                  Bramka: {step.verificationGate}
                                </span>
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>

                      {/* Shareable JSON Bundle Actions & Raw Preview */}
                      <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-2">
                            <button
                              type="button"
                              onClick={() => void handleCopyTemplateJson(activeTemplate)}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                            >
                              {copiedTemplateId === activeTemplate.id ? (
                                <>
                                  <Check className="w-3.5 h-3.5 text-emerald-500" />
                                  Skopiowano pakiet JSON
                                </>
                              ) : (
                                <>
                                  <Copy className="w-3.5 h-3.5" />
                                  Kopiuj przenośny szablon JSON
                                </>
                              )}
                            </button>
                            <button
                              type="button"
                              onClick={() => setShowRawJsonPreview((v) => !v)}
                              className="px-3 py-1.5 text-xs rounded-md border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                            >
                              {showRawJsonPreview ? 'Ukryj kod JSON' : 'Podgląd surowego JSON'}
                            </button>
                          </div>

                          {!activeTemplate.builtIn && (
                            <button
                              type="button"
                              disabled={templateBusy}
                              onClick={() => void handleDeleteTemplate(activeTemplate.id)}
                              className="px-3 py-1.5 text-xs text-red-600 dark:text-red-400 hover:underline cursor-pointer"
                            >
                              Usuń własny szablon
                            </button>
                          )}
                        </div>

                        {showRawJsonPreview && (
                          <pre className="p-3.5 rounded-md bg-slate-900 text-slate-100 text-xs font-mono overflow-auto max-h-72">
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
            className="lg:col-span-5 bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-4"
          >
            <div className="flex items-center gap-2">
              <Terminal className="w-4 h-4 text-blue-600 dark:text-blue-400" />
              <h2 className="text-sm font-semibold">Wywołaj pojedyncze narzędzie MCP</h2>
            </div>

            <div>
              <label htmlFor="bench-tool" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                Narzędzie z rejestru ({catalogTools.length})
              </label>
              <select
                id="bench-tool"
                value={benchTool}
                onChange={(e) => setBenchTool(e.target.value)}
                className="w-full px-3 py-2 text-sm rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700 font-mono"
              >
                {toolGroups.map((grp) => (
                  <optgroup key={grp.group} label={`Grupa: ${grp.group}`}>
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
              <div className="p-3 rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 text-xs space-y-1.5">
                <p className="font-medium text-slate-800 dark:text-slate-200">{activeBenchMeta.title}</p>
                <p className="text-slate-600 dark:text-slate-400 line-clamp-4 whitespace-pre-line">
                  {activeBenchMeta.description}
                </p>
              </div>
            )}

            <div>
              <label htmlFor="bench-args" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                Argumenty wejściowe (JSON)
              </label>
              <textarea
                id="bench-args"
                rows={5}
                value={benchArgsRaw}
                onChange={(e) => setBenchArgsRaw(e.target.value)}
                className="w-full px-3 py-2 text-xs font-mono rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
              />
            </div>

            <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={benchBypassGate}
                onChange={(e) => setBenchBypassGate(e.target.checked)}
                className="rounded border-slate-300 dark:border-slate-700"
              />
              <span>Wykonaj bezpośrednio z uprawnieniami operatora (pomiń kolejkę Bramki Zgód)</span>
            </label>

            <button
              type="submit"
              disabled={benchRunning}
              className="w-full py-2 px-4 rounded-md text-xs font-medium bg-blue-600 hover:bg-blue-500 text-white disabled:opacity-50 cursor-pointer"
            >
              {benchRunning ? 'Wykonywanie narzędzia…' : 'Uruchom narzędzie MCP'}
            </button>
          </form>

          <div className="lg:col-span-7 bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg p-5">
            <h2 className="text-sm font-semibold mb-3">Surowa odpowiedź protokołu MCP i ślad</h2>
            {!benchOutput ? (
              <p className="text-sm text-slate-500 dark:text-slate-400">
                Wybierz narzędzie po lewej stronie (np. <code className="font-mono">env_overview</code>, <code className="font-mono">skill_list</code>, <code className="font-mono">knowledge_context</code>) i uruchom je, aby zobaczyć dokładny wynik przekazywany do modelu oraz zapisany w rejestrze śladów.
              </p>
            ) : (
              <div className="space-y-3">
                <div className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                  <span>Narzędzie: {benchOutput.tool}</span>
                  <span aria-hidden="true"> · </span>
                  <span className={benchOutput.isError ? 'text-red-600 dark:text-red-400' : 'text-emerald-600 dark:text-emerald-400'}>
                    Status: {benchOutput.isError ? 'isError=true' : 'ok'}
                  </span>
                  <span aria-hidden="true"> · </span>
                  <span>Czas: {benchOutput.durationMs} ms</span>
                  <span aria-hidden="true"> · </span>
                  <span>Sesja: {benchOutput.sessionId}</span>
                </div>
                <pre className="p-4 rounded-md bg-slate-900 text-slate-100 text-xs font-mono overflow-auto max-h-[480px] whitespace-pre-wrap break-words">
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
            setDraftBannerLabel(`Archetyp YAML: ${persona.name} (${persona.slug})`)
            setShowNewForm(true)
            setMode('runner')
            void loadRunsAndCatalog()
            setActionSuccess(
              `Aktywowano archetyp YAML "${persona.name}" jako modyfikator promptu systemowego dla nowych sesji Dojo.`,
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
            setDraftBannerLabel('Multi-Modal Context Grounders (Obraz / PDF / Kod)')
            setShowNewForm(true)
            setMode('runner')
            setActionSuccess(summaryMessage)
          }}
          onApplyReanchorToDojo={(reanchorPrompt, reportId) => {
            setPrompt(reanchorPrompt)
            setDraftBannerLabel(`Korekta Agent Drift Detector (${reportId})`)
            setShowNewForm(true)
            setMode('runner')
            setActionSuccess(`Zastosowano dyrektywę naprawczą Re-Anchor (${reportId}) w formularzu uruchomienia Dojo.`)
          }}
        />
      ) : mode === 'vram-history' ? (
        <div className="space-y-4">
          <DojoVramUsageTrendChart
            standaloneCard
            refreshToken={refreshSignal + vramHistorySyncTick}
          />
          <DojoVramBreachHistoryView
            refreshToken={refreshSignal}
            onHardwareReportUpdated={() => setVramHistorySyncTick((prev) => prev + 1)}
            onSelectRun={(runId) => {
              setSelectedRunId(runId)
              setMode('runner')
              void loadRunDetail(runId)
            }}
          />
        </div>
      ) : (
        <>
          {/* Real-Time Hardware Resource Monitor (CPU / GPU / RAM) for Active Dojo Environment */}
          <DojoRealtimeHardwareMonitorPanel
            refreshSignal={refreshSignal}
            onSelectRun={(runId) => {
              setSelectedRunId(runId)
              void loadRunDetail(runId)
            }}
          />

          {/* Agent Health Guardian Live Alert Banner when Stuck Agent Processes are Detected */}
          {guardianData && guardianData.activeStuckCount > 0 && (() => {
            const firstStuck = guardianData.incidents.find((i) => i.status === 'detected') ?? guardianData.incidents[0]
            if (!firstStuck) return null
            return (
              <div className="p-4 rounded-lg bg-amber-50/80 dark:bg-amber-950/25 border border-amber-300 dark:border-amber-800/80 flex flex-wrap items-center justify-between gap-4">
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <ShieldAlert className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
                    <span className="text-xs font-semibold text-amber-900 dark:text-amber-200">
                      Agent Health Guardian: Wykryto {guardianData.activeStuckCount} zawieszony proces z powtarzającą się sekwencją błędów ({firstStuck.runId})
                    </span>
                  </div>
                  <p className="text-xs font-mono text-amber-800 dark:text-amber-300/90">
                    Sygnatura ({firstStuck.repeatingErrorCount}x błąd): {firstStuck.errorSignature}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={guardianBusy}
                    onClick={() => void handleTriggerResetAndRetry(firstStuck.id, firstStuck.runId)}
                    className="px-3 py-1.5 text-xs font-medium rounded-md bg-amber-600 hover:bg-amber-500 text-white cursor-pointer"
                  >
                    Uruchom Reset-and-Retry teraz
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedIncidentId(firstStuck.id)
                      setMode('guardian')
                    }}
                    className="px-3 py-1.5 text-xs font-medium rounded-md border border-amber-500/70 text-amber-900 dark:text-amber-200 hover:bg-amber-100/60 dark:hover:bg-amber-900/40 cursor-pointer"
                  >
                    Otwórz Health Guardian
                  </button>
                </div>
              </div>
            )
          })()}

          {/* Dojo Auto-Scale Concurrency Live Telemetry Bar & Collapsible Settings */}
          {autoScaleData && (() => {
            const activeGov = simulatedGovernor ?? autoScaleData.governor
            const autoScaleEnabled = activeGov.config.autoScaleConcurrencyEnabled ?? activeGov.config.autoThrottleEnabled
            return (
              <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="space-y-0.5">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span className="font-semibold text-slate-900 dark:text-slate-100">
                        Auto-Scale Concurrency (Ochrona OOM i Budżetu Tokenów)
                      </span>
                      <span aria-hidden="true" className="text-slate-400">·</span>
                      <span
                        className={`font-mono tabular-nums font-medium ${
                          activeGov.metrics.oomPreventionActive
                            ? 'text-red-600 dark:text-red-400'
                            : activeGov.metrics.tokenBudgetThrottled || activeGov.pressureLevel !== 'nominal'
                              ? 'text-amber-600 dark:text-amber-400'
                              : 'text-emerald-600 dark:text-emerald-400'
                        }`}
                      >
                        {activeGov.metrics.oomPreventionActive
                          ? 'OCHRONA OOM AKTYWNA (redukcja instancji)'
                          : activeGov.metrics.tokenBudgetThrottled
                            ? 'THROTTLING BUDŻETU TOKENÓW'
                            : `STAN: ${activeGov.pressureLevel.toUpperCase()}`}
                      </span>
                      {simulatedGovernor && (
                        <>
                          <span aria-hidden="true" className="text-slate-400">·</span>
                          <span className="font-mono text-[11px] text-amber-600 dark:text-amber-400">
                            [Tryb symulacji przeciążenia]
                          </span>
                        </>
                      )}
                    </div>
                    <p className="text-[11px] font-mono tabular-nums text-slate-600 dark:text-slate-400">
                      Aktywne instancje równoległe:{' '}
                      <strong className="text-slate-900 dark:text-slate-100">
                        {autoScaleData.runnerConcurrency.activeInstancesCount} / ×{activeGov.effectiveConcurrencyLimit}
                      </strong>{' '}
                      (pułap ×{activeGov.config.maxConcurrencyCeiling}) · W kolejce OOM:{' '}
                      <strong className="text-slate-900 dark:text-slate-100">
                        {autoScaleData.runnerConcurrency.queuedInstancesCount}
                      </strong>{' '}
                      · Wolny RAM:{' '}
                      <strong
                        className={
                          activeGov.metrics.oomPreventionActive
                            ? 'text-red-600 dark:text-red-400'
                            : 'text-slate-900 dark:text-slate-100'
                        }
                      >
                        {activeGov.metrics.memoryAvailableMb} MB
                      </strong>{' '}
                      (min. {activeGov.config.minAvailableMemoryMb} MB, użycie {activeGov.metrics.memoryUtilizationPct}%) · Budżet tokenów w locie:{' '}
                      <strong
                        className={
                          activeGov.metrics.tokenBudgetThrottled
                            ? 'text-amber-600 dark:text-amber-400'
                            : 'text-slate-900 dark:text-slate-100'
                        }
                      >
                        {activeGov.metrics.activeTokenBudgetCommitted.toLocaleString('pl-PL')} /{' '}
                        {activeGov.config.maxParallelTokenBudget.toLocaleString('pl-PL')} tok
                      </strong>{' '}
                      ({activeGov.metrics.tokenBudgetUtilizationPct}%)
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-300 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={autoScaleEnabled}
                        disabled={autoScaleBusy}
                        onChange={(e) => void handleToggleAutoScaleConcurrency(e.target.checked)}
                        className="rounded border-slate-300 dark:border-slate-700"
                      />
                      <span>Dynamiczne skalowanie instancji (Auto-Scale)</span>
                    </label>
                    <button
                      type="button"
                      onClick={() => setShowAutoScaleSettings((v) => !v)}
                      className="px-2.5 py-1 text-xs rounded-md border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                    >
                      {showAutoScaleSettings ? 'Zwiń konfigurację' : 'Konfiguruj progi OOM i tokenów'}
                    </button>
                  </div>
                </div>

                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  {activeGov.adaptationReason}
                </p>

                {showAutoScaleSettings && (
                  <form
                    onSubmit={handleSaveAutoScaleSettings}
                    className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-3"
                  >
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                      <div>
                        <label
                          htmlFor="autoscale-max-ceiling"
                          className="block text-[11px] font-medium text-slate-700 dark:text-slate-300 mb-1"
                        >
                          Maks. instancje równoległe (1–6)
                        </label>
                        <input
                          id="autoscale-max-ceiling"
                          type="number"
                          min={1}
                          max={6}
                          value={draftMaxConcurrencyCeiling}
                          onChange={(e) => setDraftMaxConcurrencyCeiling(Number.parseInt(e.target.value, 10) || 4)}
                          className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
                        />
                      </div>

                      <div>
                        <label
                          htmlFor="autoscale-min-ram"
                          className="block text-[11px] font-medium text-slate-700 dark:text-slate-300 mb-1"
                        >
                          Rezerwa wolnego RAM przed OOM (MB)
                        </label>
                        <input
                          id="autoscale-min-ram"
                          type="number"
                          min={64}
                          max={4096}
                          step={32}
                          value={draftMinAvailableMemoryMb}
                          onChange={(e) => setDraftMinAvailableMemoryMb(Number.parseInt(e.target.value, 10) || 256)}
                          className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
                        />
                      </div>

                      <div>
                        <label
                          htmlFor="autoscale-token-budget"
                          className="block text-[11px] font-medium text-slate-700 dark:text-slate-300 mb-1"
                        >
                          Równoległy budżet tokenów (tok)
                        </label>
                        <input
                          id="autoscale-token-budget"
                          type="number"
                          min={10000}
                          max={1000000}
                          step={6000}
                          value={draftMaxParallelTokenBudget}
                          onChange={(e) => setDraftMaxParallelTokenBudget(Number.parseInt(e.target.value, 10) || 96000)}
                          className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
                        />
                      </div>

                      <div>
                        <label
                          htmlFor="autoscale-mem-pct"
                          className="block text-[11px] font-medium text-slate-700 dark:text-slate-300 mb-1"
                        >
                          Próg utylizacji pamięci RAM (30–98%)
                        </label>
                        <input
                          id="autoscale-mem-pct"
                          type="number"
                          min={30}
                          max={98}
                          value={draftMemoryThresholdPct}
                          onChange={(e) => setDraftMemoryThresholdPct(Number.parseInt(e.target.value, 10) || 82)}
                          className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
                        />
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          disabled={autoScaleBusy}
                          onClick={() => void handleSimulateAutoScaleLoad('oom_ram')}
                          className="px-2.5 py-1 text-[11px] rounded-md border border-amber-400/70 dark:border-amber-800 text-amber-800 dark:text-amber-300 hover:bg-amber-50/60 dark:hover:bg-amber-950/30 cursor-pointer"
                        >
                          Testuj ochronę OOM (niski RAM)
                        </button>
                        <button
                          type="button"
                          disabled={autoScaleBusy}
                          onClick={() => void handleSimulateAutoScaleLoad('token_budget')}
                          className="px-2.5 py-1 text-[11px] rounded-md border border-amber-400/70 dark:border-amber-800 text-amber-800 dark:text-amber-300 hover:bg-amber-50/60 dark:hover:bg-amber-950/30 cursor-pointer"
                        >
                          Testuj przeciążenie budżetu tokenów
                        </button>
                        {simulatedGovernor && (
                          <button
                            type="button"
                            onClick={() => void handleSimulateAutoScaleLoad('reset')}
                            className="px-2.5 py-1 text-[11px] rounded-md border border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                          >
                            Przywróć odczyt rzeczywisty
                          </button>
                        )}
                      </div>

                      <button
                        type="submit"
                        disabled={autoScaleBusy}
                        className="px-3.5 py-1.5 text-xs font-medium rounded-md bg-blue-600 hover:bg-blue-500 text-white disabled:opacity-50 cursor-pointer"
                      >
                        Zapisz progi Auto-Scale
                      </button>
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
              className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-4"
            >
              <h2 className="text-sm font-semibold">Konfiguracja procesu agentowego (z kontrolą budżetu i zgód)</h2>
              {draftBannerLabel && (
                <div className="p-2.5 rounded-md border border-blue-300 dark:border-blue-800 bg-blue-50/70 dark:bg-blue-950/30 text-xs text-blue-800 dark:text-blue-200 flex items-center justify-between gap-2">
                  <span>
                    Wstępnie wypełniono formularz ze źródła: <strong>{draftBannerLabel}</strong>
                    {activeSourceForkId ? ` (powiązanie z forkiem: ${activeSourceForkId})` : ''}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setDraftBannerLabel(null)
                      setActiveSourceForkId(null)
                    }}
                    className="text-[11px] underline cursor-pointer"
                  >
                    Ukryj
                  </button>
                </div>
              )}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div>
                  <label htmlFor="run-title" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Nazwa zadania
                  </label>
                  <input
                    id="run-title"
                    type="text"
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    className="w-full px-3 py-2 text-sm rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
                  />
                </div>

                <div>
                  <label htmlFor="run-skill" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Aktywny skill (procedura)
                  </label>
                  <select
                    id="run-skill"
                    value={chosenSkill}
                    onChange={(e) => {
                      setChosenSkill(e.target.value)
                      setChosenVersion('latest')
                    }}
                    className="w-full px-3 py-2 text-sm rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
                  >
                    <option value="">(Brak przypiętego skilla)</option>
                    {skills.map((s) => (
                      <option key={s.slug} value={s.slug}>
                        {s.name} ({s.latestVersion ?? 'v1'})
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label htmlFor="run-version" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Przypięta wersja skilla
                  </label>
                  <select
                    id="run-version"
                    value={chosenVersion}
                    disabled={!chosenSkill}
                    onChange={(e) => setChosenVersion(e.target.value)}
                    className="w-full px-3 py-2 text-sm rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700 font-mono disabled:opacity-50"
                  >
                    <option value="latest">Najnowsza aktywna</option>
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
                    <label htmlFor="run-persona" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                      Archetyp Behawioralny (Agent Persona Modeler YAML)
                    </label>
                    <button
                      type="button"
                      onClick={() => setMode('personas')}
                      className="text-[11px] text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                    >
                      Edytuj szablony YAML →
                    </button>
                  </div>
                  <select
                    id="run-persona"
                    value={chosenPersonaSlug}
                    onChange={(e) => setChosenPersonaSlug(e.target.value)}
                    className="w-full px-3 py-2 text-sm rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
                  >
                    <option value="">
                      Auto-Inject Domyślny ({personaReport?.activeDefaultPersona?.name ?? 'Conservative Debugger'})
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
                    <label htmlFor="run-provider" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                      Dostawca AI (Inference API)
                    </label>
                    <button
                      type="button"
                      onClick={() => onNavigate('inference')}
                      className="text-[11px] text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                    >
                      Zarządzaj dostawcami →
                    </button>
                  </div>
                  <select
                    id="run-provider"
                    value={selectedProviderId}
                    onChange={(e) => {
                      setSelectedProviderId(e.target.value)
                      setSelectedModel('')
                    }}
                    className="w-full px-3 py-2 text-sm rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
                  >
                    <option value="">
                      Domyślny dostawca ({inferenceProviders.find((p) => p.id === defaultProviderId)?.name ?? 'Gemini'})
                    </option>
                    {inferenceProviders
                      .filter((p) => p.enabled)
                      .map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name} — {p.defaultModel}
                          {!p.configured ? ' [brak klucza]' : p.isDefault ? ' [domyślny]' : ''}
                        </option>
                      ))}
                  </select>
                </div>

                <div>
                  <label htmlFor="run-model" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Model (opcjonalne nadpisanie)
                  </label>
                  <input
                    id="run-model"
                    type="text"
                    list="dojo-provider-models"
                    value={selectedModel}
                    onChange={(e) => setSelectedModel(e.target.value)}
                    placeholder={activeSelectedProvider?.defaultModel || 'domyślny model dostawcy'}
                    className="w-full px-3 py-2 text-sm font-mono rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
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
                  <label htmlFor="run-prompt" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                    Polecenie wejściowe zadania
                  </label>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      disabled={skillSuggestionLoading || !prompt.trim()}
                      onClick={() => void handleAnalyzeSkillSuggestions()}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md border border-indigo-300 dark:border-indigo-800 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-50 dark:hover:bg-indigo-950/30 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <Sparkles className="w-3.5 h-3.5" />
                      {skillSuggestionLoading
                        ? 'Skanowanie Universal Registry…'
                        : 'Skill Suggestion Engine (Universal Registry)'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setMode('multimodal-drift')}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md border border-emerald-300 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-50 dark:hover:bg-emerald-950/30 whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <FileCode2 className="w-3.5 h-3.5" />
                      Multi-Modal Grounders (Kamera / Schowek / PDF)
                    </button>
                    <button
                      type="button"
                      disabled={optimizingPrompt || !prompt.trim()}
                      onClick={() => void handleOptimizeDraftPrompt()}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md border border-blue-300 dark:border-blue-800 text-blue-700 dark:text-blue-300 hover:bg-blue-50 dark:hover:bg-blue-950/30 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <Sparkles className="w-3.5 h-3.5" />
                      {optimizingPrompt ? 'Analizowanie śladów…' : 'Optymalizuj prompt i grupy ze śladów'}
                    </button>
                  </div>
                </div>
                <textarea
                  id="run-prompt"
                  rows={inlineOptimization ? 6 : 3}
                  value={prompt}
                  onChange={(e) => setPrompt(e.target.value)}
                  className="w-full px-3 py-2 text-sm rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
                />
                {inlineOptimization && (
                  <div className="mt-2 p-3 rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 text-xs space-y-1.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="font-medium text-slate-800 dark:text-slate-200">
                        Zastosowano dyrektywy Trace Auto-Optimizer ({inlineOptimization.result.appliedDirectives.length})
                      </p>
                      <button
                        type="button"
                        onClick={handleRevertInlineOptimization}
                        className="text-[11px] text-slate-600 dark:text-slate-400 hover:underline whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        Cofnij do oryginału
                      </button>
                    </div>
                    <p className="font-mono tabular-nums text-[11px] text-slate-600 dark:text-slate-400">
                      Tokeny: {inlineOptimization.result.optimization.estimatedTokensBefore.toLocaleString('pl-PL')} →{' '}
                      {inlineOptimization.result.optimization.estimatedTokensAfter.toLocaleString('pl-PL')} (
                      <span className="text-emerald-600 dark:text-emerald-400">
                        -{inlineOptimization.result.optimization.tokenSavingsPct}%
                      </span>
                      ) · Czas: {inlineOptimization.result.optimization.estimatedDurationMsBefore} →{' '}
                      {inlineOptimization.result.optimization.estimatedDurationMsAfter} ms (
                      <span className="text-emerald-600 dark:text-emerald-400">
                        -{inlineOptimization.result.optimization.speedupPct}%
                      </span>
                      ) · Kotwice pamięci: {inlineOptimization.result.matchedMemories.length}
                      {inlineOptimization.result.matchedSkill
                        ? ` · Skill: ${inlineOptimization.result.matchedSkill.slug} (${inlineOptimization.result.matchedSkill.similarityPct}%)`
                        : ''}
                    </p>
                    {inlineOptimization.result.matchedMemories.length > 0 && (
                      <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400 truncate">
                        Wstrzyknięte klucze: {inlineOptimization.result.matchedMemories.map((m) => m.key).join(', ')}
                      </p>
                    )}
                  </div>
                )}
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4 items-end">
                <div>
                  <label htmlFor="run-steps" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Maksymalna liczba kroków (1–20)
                  </label>
                  <input
                    id="run-steps"
                    type="number"
                    min={1}
                    max={20}
                    value={maxSteps}
                    onChange={(e) => setMaxSteps(Number.parseInt(e.target.value, 10) || 6)}
                    className="w-full px-3 py-2 text-sm font-mono tabular-nums rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
                  />
                </div>
                <div>
                  <label htmlFor="run-tokens" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Budżet tokenów wyjść (500–150000)
                  </label>
                  <input
                    id="run-tokens"
                    type="number"
                    min={500}
                    max={150000}
                    step={1000}
                    value={maxTokenBudget}
                    onChange={(e) => setMaxTokenBudget(Number.parseInt(e.target.value, 10) || 24000)}
                    className="w-full px-3 py-2 text-sm font-mono tabular-nums rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
                  />
                </div>
                <div className="flex flex-wrap justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setTplName(title || 'Wielokrokowy Przepływ Dojo')
                      setShowSaveTemplatePanel(true)
                      setMode('templates')
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-md border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    <FileCode2 className="w-3.5 h-3.5" />
                    Zapisz jako szablon JSON
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowNewForm(false)}
                    className="px-4 py-2 text-xs font-medium rounded-md border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    Anuluj
                  </button>
                  <button
                    type="submit"
                    disabled={launching}
                    className="px-4 py-2 text-xs font-medium rounded-md bg-blue-600 hover:bg-blue-500 text-white disabled:opacity-50 cursor-pointer"
                  >
                    {launching ? 'Kolejkowanie…' : 'Uruchom proces'}
                  </button>
                </div>
              </div>

              <div className="space-y-2 pt-2 border-t border-slate-200 dark:border-slate-800">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="space-y-0.5">
                    <p className="text-xs font-medium text-slate-700 dark:text-slate-300">
                      Dozwolone grupy narzędzi MCP w tym uruchomieniu
                    </p>
                    <p className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                      Aktywne grupy: {selectedGroups.length} · Narzędzia: {schemaOverhead.selectedToolsCount} · Szacowany narzut schematu:{' '}
                      <span
                        className={
                          schemaOverhead.isHigh
                            ? 'text-amber-600 dark:text-amber-400 font-semibold'
                            : 'text-slate-700 dark:text-slate-300'
                        }
                      >
                        ~{schemaOverhead.estimatedTokensPerTurn.toLocaleString('pl-PL')} tok/turę
                        {schemaOverhead.isHigh ? ' (wysoki narzut — rozważ zawężenie grup)' : ''}
                      </span>
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => applyGroupPreset(['memory', 'skills', 'evolution'])}
                      className="px-2.5 py-1 text-[11px] rounded-md border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      Minimalny (3 grupy)
                    </button>
                    <button
                      type="button"
                      onClick={() => applyGroupPreset(['environment', 'files', 'memory', 'skills', 'sandbox', 'git'])}
                      className="px-2.5 py-1 text-[11px] rounded-md border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      Audyt + Sandbox + Git
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        applyGroupPreset(['memory', 'skills', 'orchestrator', 'graph', 'tasks', 'handovers'])
                      }
                      className="px-2.5 py-1 text-[11px] rounded-md border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      Orkiestracja
                    </button>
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
                            ? 'bg-blue-600/15 border-blue-500 text-blue-700 dark:text-blue-300'
                            : 'bg-slate-50 dark:bg-[#0B0F17] border-slate-300 dark:border-slate-700 text-slate-500'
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
          <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="space-y-0.5">
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <Sparkles className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0" />
                  <span className="font-semibold text-slate-900 dark:text-slate-100">
                    Dojo Skill Suggestion Engine (Niewykorzystane Narzędzia MCP z Universal Registry)
                  </span>
                  {skillSuggestionReport && (
                    <>
                      <span aria-hidden="true" className="text-slate-400">·</span>
                      <span className="font-mono tabular-nums text-emerald-600 dark:text-emerald-400 font-semibold">
                        +{skillSuggestionReport.recommendedDojoPatch.combinedSuccessRateLiftPct}% prognozowany wzrost skuteczności
                      </span>
                      <span aria-hidden="true" className="text-slate-400">·</span>
                      <span className="font-mono tabular-nums text-slate-500">
                        {skillSuggestionReport.suggestedMcpTools.length} sugerowanych narzędzi MCP ·{' '}
                        {skillSuggestionReport.alreadyUtilizedMcpTools.length} już użytych
                      </span>
                    </>
                  )}
                </div>
                <p className="text-xs text-slate-600 dark:text-slate-400">
                  Analizuje opis bieżącego zadania Dojo, odfiltrowuje narzędzia już wykorzystane przez agenta i rekomenduje najwyżej oceniane narzędzia MCP oraz skille z Universal Registry zwiększające szanse powodzenia.
                </p>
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
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${skillSuggestionLoading ? 'animate-spin' : ''}`} />
                  {skillSuggestionLoading ? 'Analizowanie zadania…' : 'Analizuj opis zadania'}
                </button>
                {skillSuggestionReport && skillSuggestionReport.suggestedMcpTools.length > 0 && (
                  <button
                    type="button"
                    disabled={skillSuggestionApplying}
                    onClick={() => void handleApplySkillSuggestion()}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md bg-indigo-600 hover:bg-indigo-500 text-white disabled:opacity-50 cursor-pointer"
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    {skillSuggestionApplying
                      ? 'Wdrażanie sugestii…'
                      : `Zastosuj rekomendowany pakiet (+${skillSuggestionReport.recommendedDojoPatch.combinedSuccessRateLiftPct}% sukcesu)`}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setShowSkillSuggestionPanel((v) => !v)}
                  className="px-2.5 py-1.5 text-xs rounded-md border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                >
                  {showSkillSuggestionPanel ? 'Zwiń' : 'Rozwiń sugestie'}
                </button>
              </div>
            </div>

            {lastSkillSuggestionReceipt && (
              <div className="p-2.5 rounded-md bg-emerald-50/70 dark:bg-emerald-950/25 border border-emerald-300 dark:border-emerald-800/80 text-xs flex flex-wrap items-center justify-between gap-2">
                <div className="space-y-0.5">
                  <span className="font-semibold text-emerald-900 dark:text-emerald-200">
                    Wdrożono sugestię Universal Registry:{' '}
                    <code className="font-mono">
                      {lastSkillSuggestionReceipt.adoptedSkillSlug ?? 'unutilized-mcp-tools'}
                    </code>{' '}
                    (+{lastSkillSuggestionReceipt.estimatedSuccessRateLiftPct}% est. lift)
                  </span>
                  <p className="text-[11px] font-mono tabular-nums text-emerald-800 dark:text-emerald-300/90">
                    Zaadoptowane narzędzia MCP: {lastSkillSuggestionReceipt.adoptedMcpTools.join(', ')} · Pokwitowanie SHA-256:{' '}
                    {lastSkillSuggestionReceipt.receiptSha256.slice(0, 16)}…
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setLastSkillSuggestionReceipt(null)}
                  className="text-[11px] text-emerald-800 dark:text-emerald-300 underline cursor-pointer"
                >
                  Ukryj
                </button>
              </div>
            )}

            {showSkillSuggestionPanel && skillSuggestionReport && (
              <div className="pt-2 border-t border-slate-200 dark:border-slate-800 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                  <span>
                    Wykryte domeny zadania: {skillSuggestionReport.detectedTaskDomains.join(', ')}
                  </span>
                  <span>
                    Już użyte narzędzia ({skillSuggestionReport.alreadyUtilizedMcpTools.length}):{' '}
                    {skillSuggestionReport.alreadyUtilizedMcpTools.length > 0
                      ? skillSuggestionReport.alreadyUtilizedMcpTools.slice(0, 6).join(', ')
                      : 'brak (czysta sesja)'}
                  </span>
                </div>

                {/* Suggested Unutilized MCP Tools Grid */}
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                  {skillSuggestionReport.suggestedMcpTools.map((toolSug) => (
                    <div
                      key={toolSug.toolName}
                      className="p-3 rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 flex flex-col justify-between gap-2.5"
                    >
                      <div className="space-y-1.5">
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <code className="text-xs font-mono font-semibold text-indigo-700 dark:text-indigo-300">
                              {toolSug.toolName}
                            </code>
                            <span className="block text-[10px] font-mono text-slate-500">
                              grupa: {toolSug.toolGroup} · skill: {toolSug.sourceSkillSlug}@{toolSug.sourceSkillSemver}
                            </span>
                          </div>
                          <div className="text-right font-mono tabular-nums shrink-0">
                            <span className="text-xs font-semibold text-emerald-600 dark:text-emerald-400 block">
                              +{toolSug.estimatedSuccessRateLiftPct}% sukcesu
                            </span>
                            <span className="text-[10px] text-slate-500">
                              trafność: {toolSug.relevanceScorePct}%
                            </span>
                          </div>
                        </div>

                        <p className="text-[11px] text-slate-600 dark:text-slate-400 leading-relaxed">
                          {toolSug.whySuggested}
                        </p>
                      </div>

                      <div className="pt-2 border-t border-slate-200/80 dark:border-slate-800 flex items-center justify-between gap-2">
                        <span className="text-[10px] font-mono tabular-nums text-slate-500">
                          Hist. skuteczność: {toolSug.historicalSuccessRatePct}% · Oszczędność: ~{toolSug.avgTokensSaved} tok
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
                          className="px-2.5 py-1 text-[11px] font-medium rounded bg-indigo-600/15 border border-indigo-500/60 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-600/25 whitespace-nowrap cursor-pointer"
                        >
                          + Dodaj do zadania
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Master-Detail Flow: Runs List -> Selected Run Lifecycle, Logs & Evidence */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            <div className="lg:col-span-5 bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
              <div className="p-4 border-b border-slate-200 dark:border-slate-800 space-y-3">
                <div className="relative">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5 pointer-events-none" />
                  <input
                    type="search"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Szukaj po tytule, ID lub skillu…"
                    className="w-full pl-9 pr-3 py-1.5 text-xs rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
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
                          ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900 font-medium'
                          : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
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
                    <div key={n} className="h-14 rounded bg-slate-100 dark:bg-slate-800 animate-pulse" />
                  ))}
                </div>
              ) : error ? (
                <div className="p-5 text-xs text-red-600 dark:text-red-400">{error}</div>
              ) : runs.length === 0 ? (
                <div className="p-6 text-xs text-slate-500 dark:text-slate-400 space-y-3">
                  <p>Brak uruchomionych procesów w Poligonie.</p>
                  <button
                    type="button"
                    onClick={() => setShowNewForm(true)}
                    className="px-3 py-1.5 rounded-md bg-blue-600 text-white font-medium cursor-pointer"
                  >
                    Uruchom pierwsze zadanie
                  </button>
                </div>
              ) : filteredRuns.length === 0 ? (
                <div className="p-6 text-xs text-slate-500 dark:text-slate-400 space-y-2">
                  <p>Brak procesów pasujących do aktualnego filtra.</p>
                  <button
                    type="button"
                    onClick={() => {
                      setSearchQuery('')
                      setStatusFilter('all')
                    }}
                    className="text-blue-600 dark:text-blue-400 underline cursor-pointer"
                  >
                    Wyczyść filtry
                  </button>
                </div>
              ) : (
                <div className="divide-y divide-slate-200 dark:divide-slate-800 max-h-[600px] overflow-y-auto">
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
                          active ? 'bg-blue-50/70 dark:bg-blue-950/30' : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <p className="text-xs font-semibold line-clamp-1">{run.title}</p>
                          <span className="text-[11px] font-mono tabular-nums shrink-0 text-slate-500 dark:text-slate-400">
                            {run.status}
                          </span>
                        </div>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums mt-1 truncate">
                          {run.id} · kroki {run.stepsUsed}/{run.maxSteps} · {run.tokensUsed} tok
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
                <div className="p-6 rounded-lg bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 space-y-3">
                  <div className="h-6 w-2/3 rounded bg-slate-100 dark:bg-slate-800 animate-pulse" />
                  <div className="h-4 w-1/2 rounded bg-slate-100 dark:bg-slate-800 animate-pulse" />
                  <div className="h-48 rounded bg-slate-100 dark:bg-slate-800 animate-pulse" />
                </div>
              ) : detailError && !selectedDetail ? (
                <div
                  role="alert"
                  className="p-6 rounded-lg bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300 space-y-3"
                >
                  <div className="flex items-start gap-2">
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                    <div>
                      <p className="font-semibold">Błąd pobierania szczegółów i dowodów uruchomienia</p>
                      <p className="mt-1">{detailError}</p>
                    </div>
                  </div>
                  {selectedRunId && (
                    <button
                      type="button"
                      onClick={() => void loadRunDetail(selectedRunId, false)}
                      className="px-3 py-1.5 text-xs font-medium rounded-md bg-red-600 hover:bg-red-500 text-white cursor-pointer"
                    >
                      Ponów ładowanie szczegółów
                    </button>
                  )}
                </div>
              ) : !selectedDetail ? (
                <div className="p-8 rounded-lg bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 text-sm text-slate-500 dark:text-slate-400">
                  Wybierz uruchomienie z listy po lewej stronie lub skonfiguruj nowy scenariusz w Poligonie.
                </div>
              ) : (
                <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-5">
                  <div className="flex flex-wrap items-start justify-between gap-4 pb-4 border-b border-slate-200 dark:border-slate-800">
                    <div className="space-y-1.5 min-w-0">
                      <h2 className="text-base font-semibold break-words">{selectedDetail.run.title}</h2>
                      <div className="flex flex-wrap items-center gap-2 text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
                        <span className="break-all">ID: {selectedDetail.run.id}</span>
                        <button
                          type="button"
                          onClick={async () => {
                            if (await copyTextSafe(selectedDetail.run.id)) {
                              setCopiedIdKey('runId')
                              setTimeout(() => setCopiedIdKey(null), 1500)
                            }
                          }}
                          className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded border border-slate-300 dark:border-slate-700 text-[11px] hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                          title="Kopiuj pełne ID uruchomienia"
                        >
                          {copiedIdKey === 'runId' ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                          {copiedIdKey === 'runId' ? 'Skopiowano' : 'Kopiuj ID'}
                        </button>
                        <span aria-hidden="true">·</span>
                        <span className="break-all">Sesja: {selectedDetail.run.sessionId}</span>
                        <button
                          type="button"
                          onClick={async () => {
                            if (await copyTextSafe(selectedDetail.run.sessionId)) {
                              setCopiedIdKey('sessionId')
                              setTimeout(() => setCopiedIdKey(null), 1500)
                            }
                          }}
                          className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded border border-slate-300 dark:border-slate-700 text-[11px] hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                          title="Kopiuj pełne ID sesji"
                        >
                          {copiedIdKey === 'sessionId' ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                          {copiedIdKey === 'sessionId' ? 'Skopiowano' : 'Kopiuj sesję'}
                        </button>
                      </div>
                      <p className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
                        Stan: <strong className="text-slate-900 dark:text-slate-100">{selectedDetail.run.status}</strong> ·
                        Kroki: {selectedDetail.run.stepsUsed}/{selectedDetail.run.maxSteps} · Tokeny wyjść:{' '}
                        {selectedDetail.run.tokensUsed}/{selectedDetail.run.maxTokenBudget} · Start:{' '}
                        {formatTimestamp(selectedDetail.run.startedAt ?? selectedDetail.run.createdAt)}
                        {selectedDetail.run.skillSlug
                          ? ` · Skill: ${selectedDetail.run.skillSlug}@${selectedDetail.run.skillVersion ?? 'latest'}`
                          : ''}
                        {selectedDetail.run.personaName
                          ? ` · Persona YAML: ${selectedDetail.run.personaName} (${selectedDetail.run.personaSlug})`
                          : ''}
                        {selectedDetail.run.providerId || selectedDetail.run.model
                          ? ` · AI: ${selectedDetail.run.providerId ?? 'default'}${selectedDetail.run.model ? ` (${selectedDetail.run.model})` : ''}`
                          : ''}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => setShowExportSessionReportModal(true)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md bg-blue-600 hover:bg-blue-500 text-white cursor-pointer"
                        title="Pobierz raport audytowy sesji Dojo jako PDF 1.4 lub Markdown"
                      >
                        <Download className="w-3.5 h-3.5" /> Eksportuj Raport (PDF / MD)
                      </button>

                      <button
                        type="button"
                        onClick={() => onNavigate('timeline', selectedDetail.run.sessionId)}
                        className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium rounded-md border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                      >
                        <History className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" /> Oś czasu
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setProfilerRunId(selectedDetail.run.id)
                          setMode('profiler')
                        }}
                        className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium rounded-md border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                      >
                        <Activity className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" /> Profiluj przebieg
                      </button>

                      <button
                        type="button"
                        onClick={() => setMode('multimodal-drift')}
                        className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium rounded-md border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                      >
                        <ShieldAlert className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" /> Drift Detector
                      </button>

                      <button
                        type="button"
                        onClick={() => void loadRunDetail(selectedDetail.run.id, false)}
                        className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium rounded-md border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                      >
                        <RefreshCw className={`w-3.5 h-3.5 ${detailLoading ? 'animate-spin' : ''}`} /> Synchronizuj
                      </button>

                      {['queued', 'running', 'awaiting_approval', 'cancelling'].includes(selectedDetail.run.status) && (
                        <button
                          type="button"
                          disabled={selectedDetail.run.status === 'cancelling'}
                          onClick={() => handleCancelRun(selectedDetail.run.id)}
                          className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium rounded-md bg-red-600 hover:bg-red-500 text-white disabled:opacity-60 cursor-pointer"
                        >
                          <Square className="w-3.5 h-3.5" />
                          {selectedDetail.run.status === 'cancelling' ? 'Zatrzymywanie (cancelling)…' : 'Anuluj proces'}
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={() => onNavigate('heatmap')}
                        className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium rounded-md border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                      >
                        <Flame className="w-3.5 h-3.5 text-amber-500" /> Mapa ciepła
                      </button>

                      {['succeeded', 'failed', 'cancelled', 'timed_out'].includes(selectedDetail.run.status) && (
                        <button
                          type="button"
                          disabled={generatingReflection}
                          onClick={() => handleGenerateReflection(selectedDetail.run.sessionId)}
                          className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium rounded-md bg-blue-600 hover:bg-blue-500 text-white disabled:opacity-50 cursor-pointer"
                        >
                          <Sparkles className="w-3.5 h-3.5" />
                          {generatingReflection ? 'Analiza…' : 'Refleksja z sesji'}
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Separated Verification Status, Eval Assertions, Reflections & Spilled Artifacts Summary */}
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                    <div className="p-3 rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 space-y-1">
                      <span className="text-slate-500 block">Asercje ewaluacyjne (Eval Suite)</span>
                      {selectedDetail.evalRuns && selectedDetail.evalRuns.length > 0 ? (
                        <div>
                          <p
                            className={`font-mono font-semibold ${
                              selectedDetail.evalRuns[0]!.passed
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : 'text-amber-600 dark:text-amber-400'
                            }`}
                          >
                            {selectedDetail.evalRuns[0]!.passed ? 'VERIFIED PASS' : 'ASSERTION FAIL'} (
                            {selectedDetail.evalRuns[0]!.passedAssertions}/{selectedDetail.evalRuns[0]!.totalAssertions} asercji)
                          </p>
                          <p className="text-[11px] text-slate-500 truncate">
                            Suite: {selectedDetail.evalRuns[0]!.suiteName}
                          </p>
                        </div>
                      ) : (
                        <p className="font-mono text-slate-600 dark:text-slate-400">
                          Brak przypiętego benchmarku (uruchomienie ad-hoc)
                        </p>
                      )}
                    </div>

                    <div className="p-3 rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 space-y-1">
                      <span className="text-slate-500 block">Raporty refleksji i weryfikacji</span>
                      {selectedDetail.reflections && selectedDetail.reflections.length > 0 ? (
                        <div className="flex items-center justify-between gap-2">
                          <div className="min-w-0">
                            <p className="font-mono font-semibold truncate">
                              waga: {selectedDetail.reflections[0]!.severity} · status:{' '}
                              {selectedDetail.reflections[0]!.verificationStatus}
                            </p>
                            <p className="text-[11px] text-slate-500 font-mono">
                              pewność: {selectedDetail.reflections[0]!.confidence} · dowody:{' '}
                              {selectedDetail.reflections[0]!.evidence.length}
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() => onNavigate('reflections', selectedDetail.reflections![0]!.id)}
                            className="text-blue-600 dark:text-blue-400 hover:underline shrink-0 cursor-pointer"
                          >
                            Otwórz →
                          </button>
                        </div>
                      ) : (
                        <p className="font-mono text-slate-600 dark:text-slate-400">
                          Brak raportu — użyj „Refleksja z sesji”
                        </p>
                      )}
                    </div>

                    <div className="p-3 rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 space-y-1">
                      <span className="text-slate-500 block">Dowody i artefakty SHA-256</span>
                      <div className="flex items-center justify-between gap-2">
                        <p className="font-mono font-semibold">
                          {selectedDetail.traces.length} śladów · {selectedDetail.artifacts?.length ?? 0} artefaktów
                        </p>
                        {selectedDetail.artifacts && selectedDetail.artifacts.length > 0 && (
                          <button
                            type="button"
                            onClick={() =>
                              setEvidenceSubject({
                                title: `Przelany artefakt ${selectedDetail.artifacts![0]!.id}`,
                                sessionId: selectedDetail.run.sessionId,
                                tool: selectedDetail.artifacts![0]!.tool,
                                artifactId: selectedDetail.artifacts![0]!.id,
                              })
                            }
                            className="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400 hover:underline shrink-0 cursor-pointer"
                          >
                            <FileCode2 className="w-3.5 h-3.5" /> Artefakty
                          </button>
                        )}
                      </div>
                      <p className="text-[11px] text-slate-500 font-mono">
                        Kroki z dowodem: {selectedDetail.run.steps.filter((s) => s.traceId || s.outputExcerpt).length}
                      </p>
                    </div>
                  </div>

                  {/* Signed Auto-Snapshot Checkpoint Banner when milestone recorded */}
                  {selectedDetail.snapshots && selectedDetail.snapshots.length > 0 && (
                    <div className="p-3 rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3 text-xs">
                      <div className="flex items-center gap-2 min-w-0">
                        <Lock className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                        <span className="truncate font-mono text-[11px] text-slate-700 dark:text-slate-300">
                          Podpisany Auto-Snapshot Ed25519: {selectedDetail.snapshots[0]!.id} · root{' '}
                          {selectedDetail.snapshots[0]!.envelope.stateRootHash.slice(0, 14)}…
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => onNavigate('workspace', selectedDetail.snapshots![0]!.id)}
                        className="text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline whitespace-nowrap cursor-pointer"
                      >
                        Sprawdź podpis / przywróć
                      </button>
                    </div>
                  )}

                  {/* Inline Approval Gate if awaiting_approval */}
                  {selectedDetail.run.status === 'awaiting_approval' && selectedDetail.run.pendingApprovalId && (
                    <div className="p-4 rounded-md bg-amber-50 dark:bg-amber-950/30 border border-amber-300 dark:border-amber-800 space-y-3">
                      <div className="flex items-start gap-2.5">
                        <ShieldAlert className="w-5 h-5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                        <div className="text-xs space-y-1">
                          <p className="font-semibold text-slate-900 dark:text-slate-100">
                            Proces wstrzymany na Bramce Zgód ({selectedDetail.run.pendingApprovalId})
                          </p>
                          {selectedDetail.approvals
                            .filter((a) => a.id === selectedDetail.run.pendingApprovalId)
                            .map((a) => (
                              <div key={a.id} className="space-y-1 text-slate-700 dark:text-slate-300">
                                <p>{a.reason}</p>
                                <p className="font-mono break-all">
                                  Narzędzie: {a.tool} · Skrót parametrów: {a.paramsHash.slice(0, 16)} · Argumenty: {a.argsSummary}
                                </p>
                              </div>
                            ))}
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => handleInlineApproval(selectedDetail.run.pendingApprovalId!, 'approved')}
                          className="px-3 py-1.5 text-xs font-medium rounded-md bg-emerald-600 hover:bg-emerald-500 text-white cursor-pointer"
                        >
                          Zatwierdź i wznów wykonanie
                        </button>
                        <button
                          type="button"
                          onClick={() => handleInlineApproval(selectedDetail.run.pendingApprovalId!, 'rejected')}
                          className="px-3 py-1.5 text-xs font-medium rounded-md bg-red-600 hover:bg-red-500 text-white cursor-pointer"
                        >
                          Odrzuć wywołanie narzędzia
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Error / Budget Exceeded Notice */}
                  {selectedDetail.run.errorReason && (
                    <div className="p-3.5 rounded-md bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300 flex items-start gap-2">
                      <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                      <div>
                        <p className="font-semibold">
                          Przyczyna zatrzymania{selectedDetail.run.budgetExceeded ? ` (przekroczono limit: ${selectedDetail.run.budgetExceeded})` : ''}:
                        </p>
                        <p className="mt-0.5 break-words">{selectedDetail.run.errorReason}</p>
                      </div>
                    </div>
                  )}

                  {/* Prompt */}
                  <div className="p-3 rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 text-xs">
                    <span className="font-semibold text-slate-700 dark:text-slate-300">Zadanie wejściowe: </span>
                    <span className="text-slate-600 dark:text-slate-400 whitespace-pre-wrap">{selectedDetail.run.prompt}</span>
                  </div>

                  {/* Searchable & Copyable Step Log Stream */}
                  <div className="space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h3 className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                        Dziennik kroków procesu i materiał dowodowy ({filteredSteps.length})
                      </h3>
                      <div className="flex items-center gap-2">
                        <input
                          type="search"
                          value={stepSearch}
                          onChange={(e) => setStepSearch(e.target.value)}
                          placeholder="Filtruj logi…"
                          className="px-2.5 py-1 text-xs rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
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
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-xs rounded-md border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                        >
                          {copiedLog ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                          {copiedLog ? 'Skopiowano' : 'Kopiuj log'}
                        </button>
                      </div>
                    </div>

                    <div
                      ref={logContainerRef}
                      onScroll={handleLogScroll}
                      className="max-h-[400px] overflow-y-auto rounded-md bg-slate-900 text-slate-100 p-3.5 space-y-3 font-mono text-xs select-text"
                    >
                      {filteredSteps.length === 0 ? (
                        <p className="text-slate-400">Brak zarejestrowanych kroków dla bieżącego filtra.</p>
                      ) : (
                        filteredSteps.map((step) => {
                          const stepArtifactIds = extractArtifactIdsFromText(step.outputExcerpt, step.argsSummary)
                          const correlatedTrace =
                            (step.traceId && selectedDetail.traces.find((t) => t.id === step.traceId)) ||
                            (step.tool && selectedDetail.traces.find((t) => t.tool === step.tool)) ||
                            null
                          return (
                            <div key={step.index} className="pb-2.5 border-b border-slate-800 last:border-b-0 space-y-1">
                              <div className="flex flex-wrap items-center justify-between gap-2 text-slate-400">
                                <span>
                                  #{step.index} · {step.kind} · <strong className="text-slate-100">{step.title}</strong>
                                  {step.traceId ? ` · ślad ${step.traceId}` : ''}
                                </span>
                                <div className="flex items-center gap-2 shrink-0">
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
                                          title: `Krok #${step.index}: ${step.title}`,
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
                                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-blue-300 text-[11px] font-sans cursor-pointer"
                                    >
                                      <Eye className="w-3 h-3" />
                                      {step.truncated || stepArtifactIds.length > 0 ? 'Pełna treść / Artefakt' : 'Dowód'}
                                    </button>
                                  )}
                                </div>
                              </div>
                              {step.argsSummary && (
                                <pre className="mt-1 text-blue-300 whitespace-pre-wrap break-all">
                                  args: {step.argsSummary}
                                </pre>
                              )}
                              {step.outputExcerpt && (
                                <pre className="mt-1 text-slate-300 whitespace-pre-wrap break-words">
                                  {step.outputExcerpt}
                                  {step.truncated ? '\n[wyjście skrócone inline — kliknij „Pełna treść / Artefakt”, aby otworzyć widok dedykowany]' : ''}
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
                        className="inline-flex items-center gap-1 text-xs text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                      >
                        <ArrowDown className="w-3.5 h-3.5" /> Wróć do najnowszych zdarzeń
                      </button>
                    )}
                  </div>

                  {/* Final AI Synthesis explicitly separated from Raw Trace Evidence */}
                  {selectedDetail.run.finalOutput && (
                    <div className="space-y-1.5 pt-2 border-t border-slate-200 dark:border-slate-800">
                      <div className="flex items-center justify-between gap-2">
                        <h3 className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                          Synteza końcowa agenta (interpretacja modelu — oddzielona od surowych śladów MCP)
                        </h3>
                        <button
                          type="button"
                          onClick={() =>
                            setEvidenceSubject({
                              title: `Pełna synteza końcowa (${selectedDetail.run.id})`,
                              sessionId: selectedDetail.run.sessionId,
                              tool: selectedDetail.run.model ?? 'final_answer',
                              status: selectedDetail.run.status,
                              ts: selectedDetail.run.finishedAt ?? selectedDetail.run.updatedAt,
                              tokens: selectedDetail.run.tokensUsed,
                              rawOutputOrExcerpt: selectedDetail.run.finalOutput,
                            })
                          }
                          className="inline-flex items-center gap-1 text-xs text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                        >
                          <Eye className="w-3.5 h-3.5" /> Widok dedykowany
                        </button>
                      </div>
                      <div className="p-3.5 rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 text-xs whitespace-pre-wrap leading-relaxed max-h-60 overflow-y-auto">
                        {selectedDetail.run.finalOutput}
                      </div>
                    </div>
                  )}

                  {/* Raw Protocol Traces with Full Inspector Action */}
                  <div className="space-y-1.5 pt-2 border-t border-slate-200 dark:border-slate-800">
                    <h3 className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                      Powiązane surowe ślady protokołu MCP ({selectedDetail.traces.length})
                    </h3>
                    {selectedDetail.traces.length === 0 ? (
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        Brak zarejestrowanych surowych śladów protokołu dla tej sesji.
                      </p>
                    ) : (
                      <div className="max-h-52 overflow-y-auto divide-y divide-slate-200 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-md text-xs font-mono">
                        {selectedDetail.traces.map((tr) => (
                          <div
                            key={tr.id}
                            className="px-3 py-2 flex flex-wrap items-center justify-between gap-3 hover:bg-slate-50 dark:hover:bg-slate-800/40"
                          >
                            <div className="min-w-0 flex-1 space-y-0.5">
                              <div className="flex items-center gap-2">
                                <span className="font-semibold text-slate-900 dark:text-slate-100">
                                  {tr.tool ?? tr.kind}
                                </span>
                                <span
                                  className={
                                    tr.status === 'error'
                                      ? 'text-red-600 dark:text-red-400 font-semibold'
                                      : 'text-emerald-600 dark:text-emerald-400'
                                  }
                                >
                                  {tr.status}
                                </span>
                                <span className="text-slate-500">{tr.id}</span>
                              </div>
                              {(tr.error || tr.args) && (
                                <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                                  {tr.error ? `Błąd: ${tr.error}` : `args: ${tr.args}`}
                                </p>
                              )}
                            </div>
                            <div className="flex items-center gap-2.5 shrink-0">
                              <span className="tabular-nums text-slate-500">
                                {tr.durationMs ?? 0} ms · {tr.tokens ?? 0} tok
                              </span>
                              <button
                                type="button"
                                onClick={() =>
                                  setEvidenceSubject({
                                    title: `Ślad protokołu MCP ${tr.id} (${tr.tool ?? tr.kind})`,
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
                                className="inline-flex items-center gap-1 px-2 py-1 rounded border border-slate-300 dark:border-slate-700 font-sans text-xs text-blue-600 dark:text-blue-400 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                              >
                                <Eye className="w-3 h-3" /> Inspekcja
                              </button>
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
