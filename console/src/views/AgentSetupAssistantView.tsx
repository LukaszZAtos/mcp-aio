import { __t } from '../lib/i18n'
import { ListState, safeErrorMessage } from '../components/ListState'
import React, { lazy, Suspense, useCallback, useEffect, useMemo, useState } from 'react'
import {
  AlertTriangle,
  ArrowRight,
  Bell,
  Boxes,
  CheckCircle2,
  ChevronRight,
  Cpu,
  Key,
  Layers,
  Lock,
  PauseCircle,
  Play,
  Plus,
  RefreshCw,
  Shield,
  ShieldCheck,
  Sliders,
  Sparkles,
  Terminal,
  Trash2,
  Wrench,
} from 'lucide-react'
import { apiRequest as apiFetch } from '../lib/api'
import { useInferenceModels } from '../lib/use-inference-models'

const HostSetupDoctorPanel = lazy(() => import('../components/HostSetupDoctorPanel'))
import type {
  AgentSetupApplyResult,
  AgentSetupEnvVarItem,
  AgentSetupOverviewResponse,
  AgentSetupPresetTemplate,
  AgentSetupProfile,
  AgentSetupSafetyInvariants,
  AgentSetupSafetyRuleSpec,
  DojoRunPrefillDraft,
  ResourceGovernorNotification,
  ResourceNotificationPollReport,
} from '../types'

interface AgentSetupAssistantViewProps {
  refreshTick: number
  onLaunchDojoWithDraft?: (draft: DojoRunPrefillDraft) => void
}

type SetupWizardStep = 1 | 2 | 3 | 4

export const AgentSetupAssistantView: React.FC<AgentSetupAssistantViewProps> = ({
  refreshTick,
  onLaunchDojoWithDraft,
}) => {
  const [overview, setOverview] = useState<AgentSetupOverviewResponse | null>(null)
  const [notifReport, setNotifReport] = useState<ResourceNotificationPollReport | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const [activeStep, setActiveStep] = useState<SetupWizardStep>(1)
  const [selectedPresetId, setSelectedPresetId] = useState<string>('preset-progressive-coding-agent')

  // Form state for the Agent Setup Assistant
  const [agentId, setAgentId] = useState('agent-progressive-coder')
  const [agentName, setAgentName] = useState('Progressive Gateway Coder')
  const [role, setRole] = useState(__t('inzynier-oprogramowania-wykonawca-sandbox-ns6pgs'))
  const [goal, setGoal] = useState(
    __t('implementacja-zmian-w-kodzie-z-3zncr8'),
  )
  const [projectId, setProjectId] = useState('proj_mcp_core_v2')
  const [model, setModel] = useState('gemini-2.5-flash')
  const inferenceModels = useInferenceModels(refreshTick)
  const modelOptions = useMemo(() => {
    const list = inferenceModels.models
    if (list.length === 0) return model ? [model] : []
    return list.includes(model) ? list : [model, ...list]
  }, [inferenceModels.models, model])
  const modelStatus = inferenceModels.loading
    ? __t('r192.models.loading')
    : inferenceModels.error
      ? inferenceModels.error
      : inferenceModels.usingFallback
        ? __t('r192.models.fallback')
        : inferenceModels.providerName
          ? __t('r192.models.fromProvider', { 0: inferenceModels.providerName })
          : ''
  const [skillSlug, setSkillSlug] = useState<string>('mcp-progressive-discovery-playbook')
  const [maxTokenBudget, setMaxTokenBudget] = useState<number>(48_000)
  const [maxMemoryBytes, setMaxMemoryBytes] = useState<number>(512_000)
  const [maxSteps, setMaxSteps] = useState<number>(12)

  // Step 1: Environment Variables
  const [envVars, setEnvVars] = useState<AgentSetupEnvVarItem[]>([])
  const [newEnvKey, setNewEnvKey] = useState('')
  const [newEnvValue, setNewEnvValue] = useState('')
  const [newEnvCategory, setNewEnvCategory] = useState<AgentSetupEnvVarItem['category']>('runtime')
  const [newEnvSecret, setNewEnvSecret] = useState(false)
  const [newEnvDesc, setNewEnvDesc] = useState('')

  // Step 2: MCP Catalog Tool Selection
  const [mcpProfileId, setMcpProfileId] = useState<AgentSetupProfile['mcpProfileId']>('coding')
  const [selectedToolGroups, setSelectedToolGroups] = useState<string[]>([
    'environment',
    'files',
    'memory',
    'skills',
    'git',
    'sandbox',
    'tasks',
    'artifacts',
  ])
  const [selectedExtraTools, setSelectedExtraTools] = useState<string[]>(['tool_search'])

  // Step 3: Primary Safety Rules & Invariants
  const [safetyRules, setSafetyRules] = useState<AgentSetupSafetyRuleSpec[]>([])
  const [safetyInvariants, setSafetyInvariants] = useState<AgentSetupSafetyInvariants>({
    enforceApprovalGates: true,
    enableIndirectInjectionFirewall: true,
    sandboxZeroIoDefault: true,
    contextGuardMaxInlineChars: 8000,
    autoScaleConcurrencyReserve: true,
    notifyAtResourceThresholdPct: 80,
  })
  const [newRulePattern, setNewRulePattern] = useState('')
  const [newRuleAction, setNewRuleAction] = useState<AgentSetupSafetyRuleSpec['action']>('require_approval')
  const [newRuleRisk, setNewRuleRisk] = useState<AgentSetupSafetyRuleSpec['riskLevel']>('high')
  const [newRuleDesc, setNewRuleDesc] = useState('')

  // Step 4: Application result
  const [applying, setApplying] = useState(false)
  const [applyResult, setApplyResult] = useState<AgentSetupApplyResult | null>(null)
  const [pausingNotifId, setPausingNotifId] = useState<string | null>(null)

  useEffect(() => {
    if (!model && inferenceModels.models.length > 0) setModel(inferenceModels.models[0]!)
  }, [model, inferenceModels.models])

  const loadPresetIntoDraft = useCallback((preset: AgentSetupPresetTemplate) => {
    setSelectedPresetId(preset.id)
    setAgentId(preset.defaultAgentId)
    setAgentName(preset.defaultAgentName)
    setRole(preset.defaultRole)
    setGoal(preset.defaultGoal)
    setModel(preset.defaultModel)
    setSkillSlug(preset.defaultSkillSlug ?? '')
    setMaxTokenBudget(preset.maxTokenBudget)
    setMaxMemoryBytes(preset.maxMemoryBytes)
    setMaxSteps(preset.maxSteps)
    setMcpProfileId(preset.mcpProfileId)
    setSelectedToolGroups([...preset.selectedToolGroups])
    setSelectedExtraTools([...preset.selectedExtraTools])
    setEnvVars(preset.envVars.map((e) => ({ ...e })))
    setSafetyRules(preset.safetyRules.map((r) => ({ ...r })))
    setSafetyInvariants({ ...preset.safetyInvariants })
    setApplyResult(null)
  }, [])

  const loadSavedProfileIntoDraft = useCallback((profile: AgentSetupProfile) => {
    setAgentId(profile.agentId)
    setAgentName(profile.agentName)
    setRole(profile.role)
    setGoal(profile.goal)
    setProjectId(profile.projectId)
    setModel(profile.model)
    setSkillSlug(profile.skillSlug ?? '')
    setMaxTokenBudget(profile.maxTokenBudget)
    setMaxMemoryBytes(profile.maxMemoryBytes)
    setMaxSteps(profile.maxSteps)
    setMcpProfileId(profile.mcpProfileId)
    setSelectedToolGroups([...profile.selectedToolGroups])
    setSelectedExtraTools([...profile.selectedExtraTools])
    setEnvVars(profile.envVars.map((e) => ({ ...e })))
    setSafetyRules(profile.safetyRules.map((r) => ({ ...r })))
    setSafetyInvariants({ ...profile.safetyInvariants })
    setApplyResult(null)
  }, [])

  const fetchOverview = useCallback(
    async (initializeFromPreset = false) => {
      try {
        setError(null)
        const [setupData, pollData] = await Promise.all([
          apiFetch<AgentSetupOverviewResponse>('/api/agent-setup'),
          apiFetch<ResourceNotificationPollReport>('/api/resource-notifications/poll'),
        ])
        setOverview(setupData)
        setNotifReport(pollData)
        if (initializeFromPreset && setupData.presets.length > 0) {
          loadPresetIntoDraft(setupData.presets[0]!)
          if (setupData.projects.length > 0) {
            setProjectId(setupData.projects[0]!.id)
          }
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : __t('nie-udalo-sie-pobrac-danych-4cbtnl'))
      } finally {
        setLoading(false)
      }
    },
    [loadPresetIntoDraft],
  )

  useEffect(() => {
    void fetchOverview(true)
  }, [fetchOverview])

  useEffect(() => {
    if (refreshTick > 0) {
      void fetchOverview(false)
    }
  }, [refreshTick, fetchOverview])

  // Live MCP Catalog metrics calculation
  const catalogMetrics = useMemo(() => {
    const groupsMap = new Map(
      (overview?.mcpCatalog.toolGroups ?? []).map((g) => [g.group, g.tools]),
    )
    const toolsSet = new Set<string>()
    for (const g of selectedToolGroups) {
      const list = groupsMap.get(g) ?? []
      for (const t of list) toolsSet.add(t)
    }
    for (const extra of selectedExtraTools) {
      if (extra.trim()) toolsSet.add(extra.trim())
    }
    const estimatedToolCount = toolsSet.size
    const tokensPerTool = overview?.mcpCatalog.estimatedTokensPerTool ?? 65
    const cursorLimit = overview?.mcpCatalog.cursorToolLimit ?? 40
    return {
      toolNames: Array.from(toolsSet),
      estimatedToolCount,
      estimatedSchemaTokens: estimatedToolCount * tokensPerTool,
      cursorLimit,
      cursorLimitCompliant: estimatedToolCount <= cursorLimit,
    }
  }, [overview, selectedToolGroups, selectedExtraTools])

  const handleSelectClientProfile = (
    profileId: 'gateway' | 'minimal' | 'coding' | 'orchestrator' | 'research' | 'ops' | 'full',
  ) => {
    const clientProf = overview?.mcpCatalog.clientProfiles.find((p) => p.id === profileId)
    if (!clientProf) return
    setMcpProfileId(profileId)
    setSelectedToolGroups([...clientProf.groups])
    setSelectedExtraTools([...(clientProf.extraTools ?? [])])
  }

  const handleToggleToolGroup = (groupName: string) => {
    setMcpProfileId('custom')
    setSelectedToolGroups((prev) =>
      prev.includes(groupName) ? prev.filter((g) => g !== groupName) : [...prev, groupName],
    )
  }

  const handleAddEnvVar = () => {
    const cleanKey = newEnvKey.trim().toUpperCase().replace(/[^A-Z0-9_]/g, '_')
    if (!cleanKey || !newEnvValue.trim()) return
    setEnvVars((prev) => [
      ...prev.filter((item) => item.key !== cleanKey),
      {
        key: cleanKey,
        value: newEnvValue.trim(),
        isSecret: newEnvSecret,
        category: newEnvCategory,
        description: newEnvDesc.trim() || __t('zmienna-srodowiskowa-0-skonfigurowana-dla-pn1x0e', { 0: cleanKey }),
        required: true,
      },
    ])
    setNewEnvKey('')
    setNewEnvValue('')
    setNewEnvDesc('')
    setNewEnvSecret(false)
  }

  const handleRemoveEnvVar = (key: string) => {
    setEnvVars((prev) => prev.filter((e) => e.key !== key))
  }

  const handleAddSafetyRule = () => {
    const pattern = newRulePattern.trim()
    if (!pattern) return
    setSafetyRules((prev) => [
      ...prev,
      {
        id: `rule_custom_${Date.now().toString(36)}`,
        toolPattern: pattern,
        action: newRuleAction,
        riskLevel: newRuleRisk,
        description:
          newRuleDesc.trim() ||
          __t('regula-bezpieczenstwa-dla-0-1-i3yh1o', { 0: pattern, 1: newRuleAction, 2: newRuleRisk }),
        enabled: true,
      },
    ])
    setNewRulePattern('')
    setNewRuleDesc('')
  }

  const handleToggleSafetyRule = (id: string) => {
    setSafetyRules((prev) =>
      prev.map((r) => (r.id === id ? { ...r, enabled: !r.enabled } : r)),
    )
  }

  const handleRemoveSafetyRule = (id: string) => {
    setSafetyRules((prev) => prev.filter((r) => r.id !== id))
  }

  const handleApplyAgentSetup = async () => {
    setApplying(true)
    setError(null)
    try {
      const res = await apiFetch<
        AgentSetupApplyResult & { overview: AgentSetupOverviewResponse }
      >('/api/agent-setup/apply', {
        method: 'POST',
        body: JSON.stringify({
          agentId,
          agentName,
          role,
          goal,
          projectId,
          model,
          skillSlug: skillSlug.trim() || null,
          maxTokenBudget,
          maxMemoryBytes,
          maxSteps,
          mcpProfileId,
          selectedToolGroups,
          selectedExtraTools,
          envVars,
          safetyRules,
          safetyInvariants,
        }),
      })
      setApplyResult(res)
      if (res.overview) {
        setOverview(res.overview)
      }
      setActiveStep(4)
    } catch (err) {
      setError(err instanceof Error ? err.message : __t('nie-udalo-sie-zastosowac-konfiguracji-gbdl07'))
    } finally {
      setApplying(false)
    }
  }

  const handlePauseFromNotificationTable = async (notif: ResourceGovernorNotification) => {
    setPausingNotifId(notif.id)
    try {
      const res = await apiFetch<{
        report: ResourceNotificationPollReport
      }>(`/api/resource-notifications/${encodeURIComponent(notif.id)}/pause-task`, {
        method: 'POST',
      })
      setNotifReport(res.report)
    } catch (err) {
      setError(err instanceof Error ? err.message : __t('nie-udalo-sie-wstrzymac-zadania-2aeqfd'))
    } finally {
      setPausingNotifId(null)
    }
  }

  if (loading && !overview) {
    return (
      <div className="flex items-center justify-center py-20 text-sm text-muted-ink">
        <RefreshCw className="mr-2 h-4 w-4 animate-spin text-accent" />
        <span>{__t('ladowanie-asystenta-konfiguracji-agenta-i-tkfp55')}</span>
      </div>
    )
  }

  return (
    <div className="space-y-6 pb-16">
      {/* Header Banner */}
      <div className="flex flex-col justify-between gap-4 border-b border-line-strong/80 pb-5 lg:flex-row lg:items-center">
        <div>
          <div className="flex items-center gap-2 text-xs text-accent">
            <Wrench className="h-3.5 w-3.5" />
            <span className="font-semibold uppercase tracking-wider">
              Agent Setup Assistant · Resource Notification Service
            </span>
          </div>
          <h1 className="mt-1 text-xl font-semibold tracking-tight text-ink">
            {__t('asystent-konfiguracji-agenta-powiadomienia-budze-2ihm77')}</h1>
          <p className="mt-1 max-w-3xl text-xs leading-relaxed text-muted-ink">
            {__t('przeprowadz-spojne-wdrozenie-nowej-instancji-zdu5s8')}{' '}<span className="font-mono text-ink">SecretStore AES-256-GCM</span>{__t('dobierz-poczatkowe-grupy-narzedzi-z-k01cm3')}{' '}<span className="font-mono text-ink">PolicyStore + Resource Notification Service @ 80%</span>).
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void fetchOverview(false)}
            className="flex items-center gap-1.5 rounded-md border border-line-strong bg-raised px-3 py-1.5 text-xs text-ink transition-colors hover:border-line-strong hover:text-ink"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            <span>{__t('odswiez-stan-3r816q')}</span>
          </button>
          <button
            type="button"
            disabled={applying}
            onClick={() => void handleApplyAgentSetup()}
            className="flex items-center gap-1.5 rounded-md bg-accent px-3.5 py-1.5 text-xs font-semibold text-on-accent transition-colors hover:bg-accent disabled:grayscale disabled:cursor-not-allowed"
          >
            <ShieldCheck className="h-3.5 w-3.5" />
            <span>
              {applying ? __t('wdrazanie-konfiguracji-yueb4a') : __t('zastosuj-i-wdroz-instancje-agenta-1nqm4s')}
            </span>
          </button>
        </div>
      </div>

      {error && (
        <ListState
          kind="error"
          message={safeErrorMessage(error, __t('r352.error.none'))}
          onAction={() => void fetchOverview(false)}
        />
      )}

      {/* High-Value Presets Bar */}
      <section aria-label={__t('szablony-konfiguracji-o-wysokiej-wartosci-bhhz2n')} className="space-y-2.5">
        <div className="flex items-center justify-between text-xs">
          <span className="font-semibold text-ink">
            {__t('szablony-startowe-wysokiej-wartosci-high-v2wdal')}</span>
          <span className="text-muted-ink">
            {__t('wybierz-szablon-lub-wczytaj-istniejacy-5brncw')}{overview?.profiles.length ?? 0} {__t('zapisanych-m7r02k')}{' '}</span>
        </div>

        <div className="grid grid-cols-1 gap-3 lg:grid-cols-3">
          {(overview?.presets ?? []).map((preset) => {
            const isSelected = selectedPresetId === preset.id
            return (
              <button
                key={preset.id}
                type="button"
                onClick={() => loadPresetIntoDraft(preset)}
                className={`flex flex-col justify-between rounded-lg border p-3.5 text-left transition-all ${
                  isSelected
                    ? 'border-accent/60 bg-raised/90 ring-1 ring-accent/30'
                    : 'border-line-strong/90 bg-raised/70 hover:border-line-strong hover:bg-raised/50'
                }`}
              >
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-ink">{preset.name}</span>
                    <Sparkles className={`h-3.5 w-3.5 shrink-0 ${isSelected ? 'text-accent' : 'text-muted-ink'}`} />
                  </div>
                  <div className="mt-1 font-mono text-xs text-accent">
                    {preset.badge} · {preset.selectedToolGroups.length} {__t('grup-mcp-7sapzw')}{' '}{preset.safetyRules.length} {__t('regul-vxm7ra')}{' '}</div>
                  <p className="mt-1.5 text-xs leading-relaxed text-muted-ink">
                    {preset.description}
                  </p>
                </div>
                <div className="mt-2.5 border-t border-line-strong/70 pt-2 font-mono text-xs text-muted-ink tabular-nums">
                  {__t('budzet-ajkor5')}{' '}{preset.maxTokenBudget.toLocaleString()} tok. · {Math.round(preset.maxMemoryBytes / 1024)} {__t('kb-ram-model-v15ur6')}{' '}{preset.defaultModel}
                </div>
              </button>
            )
          })}
        </div>
      </section>

      {/* 4-Step Wizard Navigation Bar */}
      <nav
        aria-label={__t('kroki-asystenta-konfiguracji-agenta-dmebzp')}
        className="grid grid-cols-1 gap-2 rounded-lg border border-line-strong bg-raised/90 p-2 sm:grid-cols-4"
      >
        {[
          {
            step: 1 as SetupWizardStep,
            title: __t('1-tozsamosc-zmienne-env-jra7r0'),
            sub: __t('0-zmiennych-secretstore-aes-256-i342xf', { 0: envVars.length }),
            icon: Key,
          },
          {
            step: 2 as SetupWizardStep,
            title: __t('2-katalog-narzedzi-mcp-mhbkbz'),
            sub: __t('r130.toolTokenEstimate', { tools: catalogMetrics.estimatedToolCount, tokens: catalogMetrics.estimatedSchemaTokens }),
            icon: Boxes,
          },
          {
            step: 3 as SetupWizardStep,
            title: __t('3-reguly-bezpieczenstwa-a3vgf6'),
            sub: __t('0-aktywnych-regul-prog-1-9lbl5d', { 0: safetyRules.filter((r) => r.enabled).length, 1: safetyInvariants.notifyAtResourceThresholdPct }),
            icon: Shield,
          },
          {
            step: 4 as SetupWizardStep,
            title: __t('4-weryfikacja-wdrozenie-uu5mu0'),
            sub: applyResult ? __t('wdrozono-spojnie-4et1ah') : __t('gotowe-do-zapisu-iuaeuv'),
            icon: CheckCircle2,
          },
        ].map((item) => {
          const Icon = item.icon
          const active = activeStep === item.step
          return (
            <button
              key={item.step}
              type="button"
              title={`${item.title} — ${item.sub}`}
              onClick={() => setActiveStep(item.step)}
              className={`flex items-center gap-2.5 rounded-md px-3 py-2.5 text-left transition-colors ${
                active
                  ? 'bg-raised text-ink ring-1 ring-accent/40'
                  : 'text-muted-ink hover:bg-raised/50 hover:text-ink'
              }`}
            >
              <Icon className={`h-4 w-4 shrink-0 ${active ? 'text-accent' : 'text-muted-ink'}`} />
              <div className="min-w-0 flex-1">
                <div className="truncate text-xs font-semibold">{item.title}</div>
                <div className="truncate font-mono text-xs text-muted-ink tabular-nums">
                  {item.sub}
                </div>
              </div>
            </button>
          )
        })}
      </nav>

      {/* Main Wizard Content Area */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        {/* Left 2 Columns: Active Step Configuration */}
        <div className="space-y-5 lg:col-span-2">
          {activeStep === 1 && (
            <div className="space-y-5 rounded-lg border border-line-strong bg-raised/80 p-5">
              <div>
                <h2 className="text-sm font-semibold text-ink">
                  {__t('krok-1-tozsamosc-instancji-agenta-u4lvzm')}</h2>
                <p className="mt-0.5 text-xs text-muted-ink">
                  {__t('zdefiniuj-parametry-wykonawcze-agenta-oraz-run3vd')}{' '}<span className="font-mono text-ink">SecretStore</span>.
                </p>
              </div>

              <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-medium text-ink">
                    {__t('identyfikator-agenta-agent-id-znme3v')}</label>
                  <input aria-label={__t('szablony-konfiguracji-o-wysokiej-wartosci-bhhz2n')}
                    type="text"
                    value={agentId}
                    onChange={(e) => setAgentId(e.target.value)}
                    className="w-full rounded-md border border-line-strong bg-raised px-3 py-1.5 font-mono text-xs text-ink focus:border-accent focus:outline-none"
                    placeholder={__t('r130.example', { example: 'agent-progressive-coder' })}
                  />
                </div>

                <div>
                  <label className="mb-1 block text-xs font-medium text-ink">
                    {__t('nazwa-wyswietlana-agenta-mg7a1s')}</label>
                  <input aria-label={__t('nazwa-wyswietlana-agenta-mg7a1s')}
                    type="text"
                    value={agentName}
                    onChange={(e) => setAgentName(e.target.value)}
                    className="w-full rounded-md border border-line-strong bg-raised px-3 py-1.5 text-xs text-ink focus:border-accent focus:outline-none"
                    placeholder={__t('np-progressive-gateway-coder-kjoajn')}
                  />
                </div>

                <div>
                  <label className="mb-1 block text-xs font-medium text-ink">
                    {__t('rola-operacyjna-w-zespole-8f4qmc')}</label>
                  <input aria-label={__t('rola-operacyjna-w-zespole-8f4qmc')}
                    type="text"
                    value={role}
                    onChange={(e) => setRole(e.target.value)}
                    className="w-full rounded-md border border-line-strong bg-raised px-3 py-1.5 text-xs text-ink focus:border-accent focus:outline-none"
                  />
                </div>

                <div>
                  <div className="mb-1 flex items-center justify-between gap-2">
                    <label htmlFor="setup-inference-model" className="block text-xs font-medium text-ink">
                      {__t('model-wnioskowania-projekt-8dk9sp')}</label>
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
                  <div className="grid grid-cols-2 gap-2">
                    <select
                      id="setup-inference-model"
                      aria-label={__t('model-wnioskowania-projekt-8dk9sp')}
                      value={model}
                      onChange={(e) => setModel(e.target.value)}
                      disabled={inferenceModels.loading && modelOptions.length === 0}
                      className="rounded-md border border-line-strong bg-raised px-2.5 py-1.5 font-mono text-xs text-ink focus:border-accent focus:outline-none disabled:opacity-60"
                    >
                      {modelOptions.map((option) => (
                        <option key={option} value={option}>
                          {option}
                          {inferenceModels.models.length > 0 && !inferenceModels.models.includes(option)
                            ? ` ${__t('r192.models.notOnList')}`
                            : ''}
                        </option>
                      ))}
                    </select>
                    <input
                      type="text"
                      value={projectId}
                      onChange={(e) => setProjectId(e.target.value)}
                      className="rounded-md border border-line-strong bg-raised px-2.5 py-1.5 font-mono text-xs text-ink focus:border-accent focus:outline-none"
                      placeholder="proj_mcp_core_v2"
                    />
                  </div>
                  {modelStatus && (
                    <p className="mt-1 text-xs text-muted-ink" role="status">
                      {modelStatus}
                    </p>
                  )}
                  {inferenceModels.models.length > 0 && !inferenceModels.models.includes(model) && (
                    <p className="mt-1 text-xs text-muted-ink">
                      {__t('r192.models.notOnListNote', { 0: model })}
                    </p>
                  )}
                </div>

                <div className="sm:col-span-2">
                  <label className="mb-1 block text-xs font-medium text-ink">
                    {__t('glowny-cel-misji-workstream-goal-ildg9i')}</label>
                  <input aria-label={__t('glowny-cel-misji-workstream-goal-ildg9i')}
                    type="text"
                    value={goal}
                    onChange={(e) => setGoal(e.target.value)}
                    className="w-full rounded-md border border-line-strong bg-raised px-3 py-1.5 text-xs text-ink focus:border-accent focus:outline-none"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-xs font-medium text-ink">
                    {__t('budzet-tokenow-instancji-80-alert-4uizhj')}{' '}{Math.round(maxTokenBudget * 0.8).toLocaleString()} tok.)
                  </label>
                  <input
                    type="number"
                    aria-label={__t('budzet-tokenow-instancji-80-alert-4uizhj')}
                    min={2000}
                    max={200000}
                    step={2000}
                    value={maxTokenBudget}
                    onChange={(e) => setMaxTokenBudget(Number(e.target.value) || 32000)}
                    className="w-full rounded-md border border-line-strong bg-raised px-3 py-1.5 font-mono text-xs text-ink tabular-nums focus:border-accent focus:outline-none"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-xs font-medium text-ink">
                    {__t('budzet-pamieci-roboczej-bajtow-80-dl2mxr')}{' '}{Math.round((maxMemoryBytes * 0.8) / 1024)} KB)
                  </label>
                  <input
                    type="number"
                    aria-label={__t('budzet-pamieci-roboczej-bajtow-80-dl2mxr')}
                    min={64000}
                    max={10000000}
                    step={32000}
                    value={maxMemoryBytes}
                    onChange={(e) => setMaxMemoryBytes(Number(e.target.value) || 512000)}
                    className="w-full rounded-md border border-line-strong bg-raised px-3 py-1.5 font-mono text-xs text-ink tabular-nums focus:border-accent focus:outline-none"
                  />
                </div>
              </div>

              {/* Environment Variables Table & Editor */}
              <div className="space-y-3 border-t border-line-strong/80 pt-4">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2 text-xs font-semibold text-ink">
                    <Terminal className="h-3.5 w-3.5 text-accent" />
                    <span>{__t('zmienne-srodowiskowe-i-poswiadczenia-d22du8')}{envVars.length})</span>
                  </div>
                  <span className="text-xs text-muted-ink">
                    {__t('zapisywane-w-secretstore-aes-256-7oxdt2')}</span>
                </div>

                <div className="divide-y divide-line-strong/80 rounded-md border border-line-strong bg-raised/40">
                  {envVars.map((env) => (
                    <div
                      key={env.key}
                      className="flex flex-col justify-between gap-2 px-3.5 py-2.5 text-xs sm:flex-row sm:items-center"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-mono font-semibold text-ink">{env.key}</span>
                          <span className="font-mono text-xs text-muted-ink">
                            = {env.isSecret ? '•••••••• (AES-256-GCM)' : env.value}
                          </span>
                          <span className="text-xs text-accent">· {env.category}</span>
                          {env.isSecret && (
                            <span className="flex items-center gap-0.5 text-xs text-warn">
                              · <Lock className="h-3 w-3" /> SecretStore
                            </span>
                          )}
                        </div>
                        <p className="mt-0.5 text-xs text-muted-ink">{env.description}</p>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleRemoveEnvVar(env.key)}
                        className="self-end rounded p-1 text-muted-ink hover:bg-raised hover:text-danger sm:self-center"
                        title={__t('usun-zmienna-srodowiskowa-9fj944')}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ))}
                </div>

                {/* Add new Environment Variable */}
                <div className="grid grid-cols-1 gap-2.5 rounded-md border border-line-strong/90 bg-raised/60 p-3 sm:grid-cols-12">
                  <input
                    type="text"
                    value={newEnvKey}
                    onChange={(e) => setNewEnvKey(e.target.value)}
                    placeholder={__t('klucz-env-np-sandbox-timeout-1of92v')}
                    className="rounded border border-line-strong bg-raised px-2.5 py-1.5 font-mono text-xs text-ink sm:col-span-4"
                  />
                  <input
                    type={newEnvSecret ? 'password' : 'text'}
                    value={newEnvValue}
                    onChange={(e) => setNewEnvValue(e.target.value)}
                    placeholder={__t('wartosc-zmiennej-lub-sekretu-kpm6ta')}
                    className="rounded border border-line-strong bg-raised px-2.5 py-1.5 font-mono text-xs text-ink sm:col-span-4"
                  />
                  <select
                    aria-label={__t('ui.envCategory')}
                    value={newEnvCategory}
                    onChange={(e) =>
                      setNewEnvCategory(e.target.value as AgentSetupEnvVarItem['category'])
                    }
                    className="rounded border border-line-strong bg-raised px-2 py-1.5 text-xs text-ink sm:col-span-2"
                  >
                    <option value="runtime">{__t('r130.category.runtime')}</option>
                    <option value="security">{__t('r130.category.security')}</option>
                    <option value="limits">{__t('r130.category.limits')}</option>
                    <option value="credentials">{__t('r130.category.credentials')}</option>
                  </select>
                  <button
                    type="button"
                    onClick={handleAddEnvVar}
                    className="flex items-center justify-center gap-1 rounded bg-raised px-2.5 py-1.5 text-xs font-medium text-ink hover:bg-raised sm:col-span-2"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>{__t('dodaj-p2fvrf')}</span>
                  </button>
                  <div className="flex flex-wrap items-center justify-between gap-2 sm:col-span-12">
                    <input
                      type="text"
                      value={newEnvDesc}
                      onChange={(e) => setNewEnvDesc(e.target.value)}
                      placeholder={__t('opis-przeznaczenia-zmiennej-srodowiskowej-opcjon-796e9h')}
                      className="min-w-0 flex-1 rounded border border-line-strong bg-raised px-2.5 py-1 text-xs text-ink"
                    />
                    <label className="flex items-center gap-1.5 text-xs text-ink">
                      <input
                        type="checkbox"
                        checked={newEnvSecret}
                        onChange={(e) => setNewEnvSecret(e.target.checked)}
                        className="rounded border-line-strong bg-raised"
                      />
                      <span>{__t('szyfruj-jako-sekret-aes-256-iavgxi')}</span>
                    </label>
                  </div>
                </div>
              </div>

              <div className="flex justify-end pt-2">
                <button
                  type="button"
                  onClick={() => setActiveStep(2)}
                  className="flex items-center gap-1.5 rounded-md bg-raised px-3.5 py-1.5 text-xs font-semibold text-ink hover:bg-surface"
                >
                  <span>{__t('dalej-wybor-narzedzi-z-katalogu-fcohal')}</span>
                  <ChevronRight className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          )}

          {activeStep === 2 && (
            <div className="space-y-5 rounded-lg border border-line-strong bg-raised/80 p-5">
              <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
                <div>
                  <h2 className="text-sm font-semibold text-ink">
                    {__t('krok-2-wybor-poczatkowych-narzedzi-f1tu1s')}</h2>
                  <p className="mt-0.5 text-xs text-muted-ink">
                    {__t('dobierz-profil-klienta-mcp-lub-ljqa1f')}</p>
                </div>
                <div className="rounded-md border border-line-strong bg-raised px-3 py-2 font-mono text-xs tabular-nums">
                  <span className="font-semibold text-ink">
                    {catalogMetrics.estimatedToolCount} {__t('narzedzi-jgbrgg')}{' '}</span>
                  <span className="text-muted-ink">
                    {' '}
                    · ~{catalogMetrics.estimatedSchemaTokens.toLocaleString()} {__t('tok-ture-32enr5')}{' '}
                  </span>
                  <span
                    className={
                      catalogMetrics.cursorLimitCompliant ? 'text-ok' : 'text-warn'
                    }
                  >
                    {catalogMetrics.cursorLimitCompliant
                      ? __t('zgodny-z-cursor-0-ygbo86', { 0: catalogMetrics.cursorLimit })
                      : __t('przekracza-limit-0-zalecany-profil-d1d94f', { 0: catalogMetrics.cursorLimit })}
                  </span>
                </div>
              </div>

              {/* Client Profiles Quick Selector */}
              <div className="space-y-2">
                <div className="text-xs font-medium text-ink">
                  {__t('predefiniowane-profile-katalogu-mcp-vi12d2')}</div>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {(overview?.mcpCatalog.clientProfiles ?? []).map((prof) => {
                    const selected = mcpProfileId === prof.id
                    return (
                      <button
                        key={prof.id}
                        type="button"
                        onClick={() => handleSelectClientProfile(prof.id)}
                        className={`rounded-md border p-3 text-left transition-colors ${
                          selected
                            ? 'border-accent/60 bg-raised text-ink ring-1 ring-accent/30'
                            : 'border-line-strong bg-raised/40 text-ink hover:border-line-strong'
                        }`}
                      >
                        <div className="flex items-center justify-between text-xs font-semibold">
                          <span>{prof.name}</span>
                          <span className="font-mono text-xs text-accent">
                            {prof.groups.length} {__t('grup-fzzp0h')}{' '}</span>
                        </div>
                        <p className="mt-1 text-xs leading-relaxed text-muted-ink">
                          {prof.description}
                        </p>
                      </button>
                    )
                  })}
                </div>
              </div>

              {/* Granular Tool Groups Grid */}
              <div className="space-y-2 border-t border-line-strong/80 pt-4">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium text-ink">
                    {__t('grupy-narzedzi-w-katalogu-mcp-ekfeo2')}{selectedToolGroups.length} {__t('wybranych-okv10t')}{' '}</span>
                  <span className="font-mono text-xs text-muted-ink tabular-nums">
                    {overview?.mcpCatalog.estimatedTokensPerTool ?? 65} {__t('tokenow-schematu-narzedzie-vcl8pl')}{' '}</span>
                </div>

                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 md:grid-cols-3">
                  {(overview?.mcpCatalog.toolGroups ?? []).map((grp) => {
                    const checked = selectedToolGroups.includes(grp.group)
                    return (
                      <label
                        key={grp.group}
                        className={`flex cursor-pointer items-start gap-2.5 rounded-md border p-2.5 text-xs transition-colors ${
                          checked
                            ? 'border-accent/50 bg-raised/90 text-ink'
                            : 'border-line-strong/80 bg-raised/60 text-muted-ink hover:border-line-strong'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => handleToggleToolGroup(grp.group)}
                          className="mt-0.5 rounded border-line-strong bg-raised"
                        />
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between font-mono font-semibold">
                            <span className="truncate">{grp.group}</span>
                            <span className="text-xs font-normal text-muted-ink tabular-nums">
                              {__t('r130.mcpToolCount', { count: grp.toolCount })}
                            </span>
                          </div>
                          <div className="mt-0.5 truncate font-mono text-micro text-muted-ink">
                            {grp.tools.slice(0, 3).join(', ')}
                            {grp.tools.length > 3 ? ` +${grp.tools.length - 3}` : ''}
                          </div>
                        </div>
                      </label>
                    )
                  })}
                </div>
              </div>

              <div className="flex items-center justify-between pt-2">
                <button
                  type="button"
                  onClick={() => setActiveStep(1)}
                  className="rounded-md border border-line-strong bg-raised px-3 py-1.5 text-xs text-ink hover:border-line-strong"
                >
                  {__t('r130.back')}
                </button>
                <button
                  type="button"
                  onClick={() => setActiveStep(3)}
                  className="flex items-center gap-1.5 rounded-md bg-raised px-3.5 py-1.5 text-xs font-semibold text-ink hover:bg-surface"
                >
                  <span>{__t('dalej-podstawowe-reguly-bezpieczenstwa-dsk888')}</span>
                  <ChevronRight className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          )}

          {activeStep === 3 && (
            <div className="space-y-5 rounded-lg border border-line-strong bg-raised/80 p-5">
              <div>
                <h2 className="text-sm font-semibold text-ink">
                  {__t('krok-3-podstawowe-reguly-bezpieczenstwa-ixpgdh')}</h2>
                <p className="mt-0.5 text-xs text-muted-ink">
                  {__t('skonfiguruj-reguly-egzekwowane-przez-84bv4a')}{' '}<span className="font-mono text-ink">PolicyStore</span> {__t('przed-kazdym-wywolaniem-narzedzia-mcp-5wpnts')}{' '}</p>
              </div>

              {/* Primary Safety Invariants Toggles */}
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <label className="flex items-start gap-2.5 rounded-md border border-line-strong bg-raised/50 p-3 text-xs">
                  <input
                    type="checkbox"
                    checked={safetyInvariants.enforceApprovalGates}
                    onChange={(e) =>
                      setSafetyInvariants((prev) => ({
                        ...prev,
                        enforceApprovalGates: e.target.checked,
                      }))
                    }
                    className="mt-0.5 rounded border-line-strong bg-raised"
                  />
                  <div>
                    <div className="font-semibold text-ink">
                      {__t('bramka-zgod-operatora-policy-approval-mzg69a')}</div>
                    <p className="mt-0.5 text-xs text-muted-ink">
                      {__t('wymaga-kryptograficznie-powiazanej-zgody-sha-mtn183')}</p>
                  </div>
                </label>

                <label className="flex items-start gap-2.5 rounded-md border border-line-strong bg-raised/50 p-3 text-xs">
                  <input
                    type="checkbox"
                    checked={safetyInvariants.enableIndirectInjectionFirewall}
                    onChange={(e) =>
                      setSafetyInvariants((prev) => ({
                        ...prev,
                        enableIndirectInjectionFirewall: e.target.checked,
                      }))
                    }
                    className="mt-0.5 rounded border-line-strong bg-raised"
                  />
                  <div>
                    <div className="font-semibold text-ink">
                      {__t('firewall-indirect-prompt-injection-ib8feg')}</div>
                    <p className="mt-0.5 text-xs text-muted-ink">
                      {__t('skanuje-zewnetrzne-tresci-http-web-ny48rt')}</p>
                  </div>
                </label>

                <label className="flex items-start gap-2.5 rounded-md border border-line-strong bg-raised/50 p-3 text-xs">
                  <input
                    type="checkbox"
                    checked={safetyInvariants.sandboxZeroIoDefault}
                    onChange={(e) =>
                      setSafetyInvariants((prev) => ({
                        ...prev,
                        sandboxZeroIoDefault: e.target.checked,
                      }))
                    }
                    className="mt-0.5 rounded border-line-strong bg-raised"
                  />
                  <div>
                    <div className="font-semibold text-ink">
                      {__t('domyslna-izolacja-sandbox-zero-i-yij8dc')}</div>
                    <p className="mt-0.5 text-xs text-muted-ink">
                      {__t('uruchamia-skrypty-pomocnicze-w-izolowanej-kkl7p4')}</p>
                  </div>
                </label>

                <div className="rounded-md border border-line-strong bg-raised/50 p-3 text-xs">
                  <div className="flex items-center justify-between font-semibold text-ink">
                    <span>{__t('prog-alertu-toast-zarzadcy-zasobow-kxnmha')}</span>
                    <span className="font-mono text-warn tabular-nums">
                      {safetyInvariants.notifyAtResourceThresholdPct}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min={60}
                    max={95}
                    step={5}
                    value={safetyInvariants.notifyAtResourceThresholdPct}
                    onChange={(e) =>
                      setSafetyInvariants((prev) => ({
                        ...prev,
                        notifyAtResourceThresholdPct: Number(e.target.value) || 80,
                      }))
                    }
                    className="mt-2 w-full accent-amber-400"
                  />
                  <p className="mt-1 text-xs text-muted-ink">
                    {__t('wysyla-systemowe-powiadomienie-toast-ze-8zqegf')}</p>
                </div>
              </div>

              {/* Policy Rules List */}
              <div className="space-y-3 border-t border-line-strong/80 pt-4">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-ink">
                    {__t('reguly-polityki-narzedzi-mcp-axeir7')}{safetyRules.length})
                  </span>
                  <span className="text-muted-ink">
                    {__t('synchronizowane-bezposrednio-z-policystore-m6oabd')}</span>
                </div>

                <div className="divide-y divide-line-strong/80 rounded-md border border-line-strong bg-raised/40">
                  {safetyRules.map((rule) => (
                    <div
                      key={rule.id}
                      className="flex flex-col justify-between gap-2 px-3.5 py-2.5 text-xs sm:flex-row sm:items-center"
                    >
                      <div className="flex items-start gap-2.5">
                        <input
                          type="checkbox"
                          checked={rule.enabled}
                          onChange={() => handleToggleSafetyRule(rule.id)}
                          className="mt-0.5 rounded border-line-strong bg-raised"
                        />
                        <div>
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="font-mono font-semibold text-ink">
                              {rule.toolPattern}
                            </span>
                            {rule.matchArgsSubstring && (
                              <span className="font-mono text-xs text-muted-ink">
                                {__t('args-zawiera-0407w1')}{rule.matchArgsSubstring}")
                              </span>
                            )}
                            <span
                              className={`font-mono text-xs font-semibold ${
                                rule.action === 'deny'
                                  ? 'text-danger'
                                  : rule.action === 'require_approval'
                                    ? 'text-warn'
                                    : 'text-ok'
                              }`}
                            >
                              · {rule.action}
                            </span>
                            <span className="font-mono text-xs text-muted-ink">
                              {__t('ryzyko-nxynsu')}{' '}{rule.riskLevel}
                            </span>
                          </div>
                          <p className="mt-0.5 text-xs text-muted-ink">{rule.description}</p>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleRemoveSafetyRule(rule.id)}
                        className="self-end rounded p-1 text-muted-ink hover:bg-raised hover:text-danger sm:self-center"
                        title={__t('usun-regule-nqcz70')}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ))}
                </div>

                {/* Add Custom Safety Rule */}
                <div className="grid grid-cols-1 gap-2 rounded-md border border-line-strong/90 bg-raised/60 p-3 sm:grid-cols-12">
                  <input
                    type="text"
                    value={newRulePattern}
                    onChange={(e) => setNewRulePattern(e.target.value)}
                    placeholder={__t('wzorzec-narzedzia-np-sandbox-exec-t950n6')}
                    className="rounded border border-line-strong bg-raised px-2.5 py-1.5 font-mono text-xs text-ink sm:col-span-4"
                  />
                  <select
                    value={newRuleAction}
                    onChange={(e) =>
                      setNewRuleAction(e.target.value as AgentSetupSafetyRuleSpec['action'])
                    }
                    className="rounded border border-line-strong bg-raised px-2 py-1.5 text-xs text-ink sm:col-span-3"
                  >
                    <option value="require_approval">{__t('r130.action.requireApproval')}</option>
                    <option value="deny">{__t('r130.action.deny')}</option>
                    <option value="allow">{__t('r130.action.allow')}</option>
                  </select>
                  <select
                    value={newRuleRisk}
                    onChange={(e) =>
                      setNewRuleRisk(e.target.value as AgentSetupSafetyRuleSpec['riskLevel'])
                    }
                    className="rounded border border-line-strong bg-raised px-2 py-1.5 text-xs text-ink sm:col-span-3"
                  >
                    <option value="critical">{__t('r130.risk.critical')}</option>
                    <option value="high">{__t('r130.risk.high')}</option>
                    <option value="medium">{__t('r130.risk.medium')}</option>
                    <option value="low">{__t('r130.risk.low')}</option>
                  </select>
                  <button
                    type="button"
                    onClick={handleAddSafetyRule}
                    className="flex items-center justify-center gap-1 rounded bg-raised px-2.5 py-1.5 text-xs font-medium text-ink hover:bg-raised sm:col-span-2"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>{__t('dodaj-p2fvrf')}</span>
                  </button>
                  <input
                    type="text"
                    value={newRuleDesc}
                    onChange={(e) => setNewRuleDesc(e.target.value)}
                    placeholder={__t('uzasadnienie-reguly-bezpieczenstwa-j6u45d')}
                    className="rounded border border-line-strong bg-raised px-2.5 py-1 text-xs text-ink sm:col-span-12"
                  />
                </div>
              </div>

              <div className="flex items-center justify-between pt-2">
                <button
                  type="button"
                  onClick={() => setActiveStep(2)}
                  className="rounded-md border border-line-strong bg-raised px-3 py-1.5 text-xs text-ink hover:border-line-strong"
                >
                  {__t('r130.back')}
                </button>
                <button
                  type="button"
                  disabled={applying}
                  onClick={() => void handleApplyAgentSetup()}
                  className="flex items-center gap-1.5 rounded-md bg-accent px-4 py-1.5 text-xs font-semibold text-on-accent hover:bg-accent disabled:grayscale disabled:cursor-not-allowed"
                >
                  <ShieldCheck className="h-3.5 w-3.5" />
                  <span>
                    {applying
                      ? __t('zapisywanie-i-wdrazanie-zwt9ih')
                      : __t('zastosuj-konfiguracje-i-przejdz-do-oo9hqz')}
                  </span>
                </button>
              </div>
            </div>
          )}

          {activeStep === 4 && (
            <div className="space-y-5 rounded-lg border border-line-strong bg-raised/80 p-5">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h2 className="text-sm font-semibold text-ink">
                    {__t('krok-4-weryfikacja-spojnosci-i-v68bvl')}</h2>
                  <p className="mt-0.5 text-xs text-muted-ink">
                    {__t('podsumowanie-spojnego-wdrozenia-zmiennych-srodow-c7ykzr')}</p>
                </div>
                {!applyResult && (
                  <button
                    type="button"
                    disabled={applying}
                    onClick={() => void handleApplyAgentSetup()}
                    className="flex items-center gap-1.5 rounded-md bg-accent px-3.5 py-1.5 text-xs font-semibold text-on-accent hover:bg-accent"
                  >
                    <ShieldCheck className="h-3.5 w-3.5" />
                    <span>{__t('zastosuj-teraz-0ktuxm')}</span>
                  </button>
                )}
              </div>

              {applyResult ? (
                <div className="space-y-4">
                  <div className="rounded-lg border border-ok/40 bg-ok/20 p-4">
                    <div className="flex items-center gap-2 text-xs font-semibold text-ok">
                      <CheckCircle2 className="h-4 w-4 text-ok" />
                      <span>
                        {__t('instancja-f2eo94')}{applyResult.profile.agentName}" ({applyResult.profile.agentId}{__t('zostala-spojnie-skonfigurowana-0ssem0')}{' '}</span>
                    </div>
                    <div className="mt-3 grid grid-cols-2 gap-3 text-xs sm:grid-cols-4">
                      <div className="rounded border border-line-strong bg-raised/80 p-2.5">
                        <div className="text-xs text-muted-ink">{__t('zmienne-w-secretstore-1co8wh')}</div>
                        <div className="mt-0.5 font-mono text-sm font-semibold text-ink tabular-nums">
                          {__t('r130.encryptedCount', { count: applyResult.verification.appliedSecretsCount })}
                        </div>
                      </div>
                      <div className="rounded border border-line-strong bg-raised/80 p-2.5">
                        <div className="text-xs text-muted-ink">{__t('reguly-w-policystore-46iwh7')}</div>
                        <div className="mt-0.5 font-mono text-sm font-semibold text-ink tabular-nums">
                          {applyResult.verification.appliedSafetyRulesCount} {__t('aktywnych-7m78rl')}{' '}</div>
                      </div>
                      <div className="rounded border border-line-strong bg-raised/80 p-2.5">
                        <div className="text-xs text-muted-ink">{__t('katalog-narzedzi-mcp-htot3l')}</div>
                        <div className="mt-0.5 font-mono text-sm font-semibold text-ink tabular-nums">
                          {__t('r130.toolTokenEstimate', { tools: applyResult.verification.estimatedToolCount, tokens: applyResult.verification.estimatedSchemaTokens })}
                        </div>
                      </div>
                      <div className="rounded border border-line-strong bg-raised/80 p-2.5">
                        <div className="text-xs text-muted-ink">{__t('workstream-orkiestratora-2js54m')}</div>
                        <div className="mt-0.5 font-mono text-sm font-semibold text-accent">
                          {applyResult.verification.registeredWorkstreamId ?? __t('zarejestrowano-pvblbn')}
                        </div>
                      </div>
                    </div>

                    <div className="mt-3 font-mono text-xs text-ink">
                      {__t('kotwica-konfiguracji-pamieci-sw9pm3')}{' '}<span className="text-accent">{applyResult.verification.memoryConfigKey}</span>
                    </div>
                  </div>

                  {onLaunchDojoWithDraft && (
                    <div className="flex flex-col justify-between gap-3 rounded-lg border border-line-strong bg-raised/60 p-4 sm:flex-row sm:items-center">
                      <div>
                        <div className="text-xs font-semibold text-ink">
                          {__t('gotowy-do-uruchomienia-w-autonomicznym-hyt1ne')}</div>
                        <p className="mt-0.5 text-xs text-muted-ink">
                          {__t('przekaz-skonfigurowane-grupy-narzedzi-mcp-elphd7')}</p>
                      </div>
                      <button
                        type="button"
                        onClick={() => onLaunchDojoWithDraft(applyResult.dojoPrefillDraft)}
                        className="flex items-center gap-1.5 rounded-md bg-ok px-3.5 py-2 text-xs font-semibold text-on-accent transition-colors hover:bg-ok"
                      >
                        <Play className="h-3.5 w-3.5" />
                        <span>{__t('uruchom-skonfigurowanego-agenta-w-dojo-f8c9m1')}</span>
                        <ArrowRight className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  )}
                </div>
              ) : (
                <div className="rounded-md border border-line-strong bg-raised/40 p-4 text-xs text-ink">
                  {__t('kliknij-ty7cdf')}{' '}<strong>{__t('zastosuj-i-wdroz-instancje-agenta-25vznu')}</strong>{__t('aby-zapisac-zmienne-srodowiskowe-w-nmw391')}{' '}</div>
              )}
            </div>
          )}
        </div>

        {/* Right Column: Live Summary & Resource Notification Service Monitor */}
        <div className="space-y-5">
          {/* Saved Agent Setup Profiles */}
          <div className="rounded-lg border border-line-strong bg-raised/80 p-4">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-ink">
                {__t('zapisane-profile-instancji-993pqy')}{overview?.profiles.length ?? 0})
              </h3>
              <Layers className="h-3.5 w-3.5 text-accent" />
            </div>

            <div className="mt-3 space-y-2">
              {(overview?.profiles ?? []).map((prof) => (
                <div
                  key={prof.id}
                  className="rounded-md border border-line-strong/90 bg-raised/50 p-3 text-xs"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-ink">{prof.agentName}</span>
                    <button
                      type="button"
                      onClick={() => loadSavedProfileIntoDraft(prof)}
                      className="text-xs font-medium text-accent hover:text-accent"
                    >
                      {__t('wczytaj-33tlu1')}</button>
                  </div>
                  <div className="mt-0.5 font-mono text-xs text-muted-ink tabular-nums">
                    {prof.agentId} · {__t('r130.mcpToolCount', { count: prof.estimatedToolCount })} · {prof.safetyRules.length} {__t('regul-vxm7ra')}{' '}</div>
                  <div className="mt-1 text-xs text-muted-ink">
                    {__t('budzet-ajkor5')}{' '}{prof.maxTokenBudget.toLocaleString()} tok. · {Math.round(prof.maxMemoryBytes / 1024)} {__t('kb-ram-w90dio')}{' '}</div>
                </div>
              ))}
            </div>
          </div>

          {/* Resource Notification Service Live Monitor (80% Token/Memory Threshold) */}
          <div className="rounded-lg border border-line-strong bg-raised/80 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <Bell className="h-3.5 w-3.5 text-warn" />
                <h3 className="text-xs font-semibold uppercase tracking-wider text-ink">
                  {__t('resource-notification-service-prog-xl0gub')}{' '}{notifReport?.config.thresholdPct ?? 80}%)
                </h3>
              </div>
              <span className="font-mono text-xs text-muted-ink tabular-nums">
                {notifReport?.summary.activeToastCount ?? 0} {__t('aktywne-qicgou')}{' '}</span>
            </div>

            <p className="mt-1.5 text-xs leading-relaxed text-muted-ink">
              {__t('odpytuje-global-resource-governor-i-t6bxnb')}</p>

            <div className="mt-3 space-y-2.5">
              {(notifReport?.notifications ?? []).slice(0, 4).map((notif) => (
                <div
                  key={notif.id}
                  className={`rounded-md border p-3 text-xs ${
                    notif.status === 'paused'
                      ? 'border-ok/30 bg-ok/15'
                      : notif.severity === 'critical'
                        ? 'border-danger/40 bg-danger/15'
                        : 'border-warn/35 bg-warn/10'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-ink">{notif.agentName}</span>
                    <span className="font-mono text-xs font-semibold text-ink tabular-nums">
                      {notif.utilizationPct}% · {notif.status}
                    </span>
                  </div>
                  <p className="mt-1 text-xs text-ink">{notif.message}</p>
                  {notif.status === 'active' ? (
                    <button
                      type="button"
                      disabled={pausingNotifId === notif.id}
                      onClick={() => void handlePauseFromNotificationTable(notif)}
                      className="mt-2 flex w-full items-center justify-center gap-1.5 rounded bg-warn px-2.5 py-1 text-xs font-semibold text-on-accent hover:bg-warn disabled:grayscale disabled:cursor-not-allowed"
                    >
                      <PauseCircle className="h-3.5 w-3.5" />
                      <span>
                        {pausingNotifId === notif.id
                          ? __t('wstrzymywanie-dctxok')
                          : __t('wstrzymaj-zadanie-pause-task-w07ago')}
                      </span>
                    </button>
                  ) : (
                    <div className="mt-1.5 font-mono text-xs text-ok">
                      {notif.pauseConfirmationNote ?? __t('zadanie-wstrzymane-przez-operatora-cn5kkx')}
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      <Suspense fallback={null}>
        <HostSetupDoctorPanel refreshSignal={refreshTick} />
      </Suspense>
    </div>
  )
}
