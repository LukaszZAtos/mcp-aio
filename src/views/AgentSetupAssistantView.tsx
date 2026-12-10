import React, { useCallback, useEffect, useMemo, useState } from 'react'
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
  const [role, setRole] = useState('Inżynier Oprogramowania & Wykonawca Sandbox')
  const [goal, setGoal] = useState(
    'Implementacja zmian w kodzie z weryfikacją testów regresyjnych i pełną izolacją ścieżek zapisu',
  )
  const [projectId, setProjectId] = useState('proj_mcp_core_v2')
  const [model, setModel] = useState('gemini-2.5-flash')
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
        setError(err instanceof Error ? err.message : 'Nie udało się pobrać danych Asystenta Konfiguracji Agenta.')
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
        description: newEnvDesc.trim() || `Zmienna środowiskowa ${cleanKey} skonfigurowana dla agenta`,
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
          `Reguła bezpieczeństwa dla ${pattern} (${newRuleAction}, ryzyko: ${newRuleRisk})`,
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
      setError(err instanceof Error ? err.message : 'Nie udało się zastosować konfiguracji agenta.')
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
      setError(err instanceof Error ? err.message : 'Nie udało się wstrzymać zadania.')
    } finally {
      setPausingNotifId(null)
    }
  }

  if (loading && !overview) {
    return (
      <div className="flex items-center justify-center py-20 text-sm text-zinc-400">
        <RefreshCw className="mr-2 h-4 w-4 animate-spin text-sky-400" />
        <span>Ładowanie Asystenta Konfiguracji Agenta i katalogu MCP...</span>
      </div>
    )
  }

  return (
    <div className="space-y-6 pb-16">
      {/* Header Banner */}
      <div className="flex flex-col justify-between gap-4 border-b border-zinc-800/80 pb-5 lg:flex-row lg:items-center">
        <div>
          <div className="flex items-center gap-2 text-xs text-sky-400">
            <Wrench className="h-3.5 w-3.5" />
            <span className="font-semibold uppercase tracking-wider">
              Agent Setup Assistant · Resource Notification Service
            </span>
          </div>
          <h1 className="mt-1 text-xl font-semibold tracking-tight text-zinc-100">
            Asystent Konfiguracji Agenta & Powiadomienia Budżetowe (80%)
          </h1>
          <p className="mt-1 max-w-3xl text-xs leading-relaxed text-zinc-400">
            Przeprowadź spójne wdrożenie nowej instancji agenta: skonfiguruj szyfrowane zmienne środowiskowe (
            <span className="font-mono text-zinc-300">SecretStore AES-256-GCM</span>), dobierz początkowe grupy narzędzi z katalogu MCP pod limit okna kontekstu i zdefiniuj nadrzędne reguły bezpieczeństwa (
            <span className="font-mono text-zinc-300">PolicyStore + Resource Notification Service @ 80%</span>).
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void fetchOverview(false)}
            className="flex items-center gap-1.5 rounded-md border border-zinc-800 bg-zinc-900 px-3 py-1.5 text-xs text-zinc-300 transition-colors hover:border-zinc-700 hover:text-zinc-100"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            <span>Odśwież stan</span>
          </button>
          <button
            type="button"
            disabled={applying}
            onClick={() => void handleApplyAgentSetup()}
            className="flex items-center gap-1.5 rounded-md bg-sky-500 px-3.5 py-1.5 text-xs font-semibold text-zinc-950 transition-colors hover:bg-sky-400 disabled:opacity-50"
          >
            <ShieldCheck className="h-3.5 w-3.5" />
            <span>
              {applying ? 'Wdrażanie konfiguracji...' : 'Zastosuj i wdróż instancję agenta'}
            </span>
          </button>
        </div>
      </div>

      {error && (
        <div className="flex items-center gap-2.5 rounded-lg border border-rose-500/40 bg-rose-950/30 p-3 text-xs text-rose-200">
          <AlertTriangle className="h-4 w-4 shrink-0 text-rose-400" />
          <span>{error}</span>
        </div>
      )}

      {/* High-Value Presets Bar */}
      <section aria-label="Szablony konfiguracji o wysokiej wartości" className="space-y-2.5">
        <div className="flex items-center justify-between text-xs">
          <span className="font-semibold text-zinc-200">
            Szablony startowe wysokiej wartości (High-Value Agent Presets)
          </span>
          <span className="text-zinc-400">
            Wybierz szablon lub wczytaj istniejący profil ({overview?.profiles.length ?? 0} zapisanych)
          </span>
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
                    ? 'border-sky-500/60 bg-zinc-900/90 ring-1 ring-sky-500/30'
                    : 'border-zinc-800/90 bg-zinc-950/70 hover:border-zinc-700 hover:bg-zinc-900/50'
                }`}
              >
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-zinc-100">{preset.name}</span>
                    <Sparkles className={`h-3.5 w-3.5 shrink-0 ${isSelected ? 'text-sky-400' : 'text-zinc-500'}`} />
                  </div>
                  <div className="mt-1 font-mono text-[11px] text-sky-400">
                    {preset.badge} · {preset.selectedToolGroups.length} grup MCP · {preset.safetyRules.length} reguł
                  </div>
                  <p className="mt-1.5 text-[11px] leading-relaxed text-zinc-400">
                    {preset.description}
                  </p>
                </div>
                <div className="mt-2.5 border-t border-zinc-800/70 pt-2 font-mono text-[11px] text-zinc-400 tabular-nums">
                  Budżet: {preset.maxTokenBudget.toLocaleString()} tok. · {Math.round(preset.maxMemoryBytes / 1024)} KB RAM · model: {preset.defaultModel}
                </div>
              </button>
            )
          })}
        </div>
      </section>

      {/* 4-Step Wizard Navigation Bar */}
      <nav
        aria-label="Kroki Asystenta Konfiguracji Agenta"
        className="grid grid-cols-1 gap-2 rounded-lg border border-zinc-800 bg-zinc-950/90 p-2 sm:grid-cols-4"
      >
        {[
          {
            step: 1 as SetupWizardStep,
            title: '1. Tożsamość & Zmienne Env',
            sub: `${envVars.length} zmiennych · SecretStore AES-256`,
            icon: Key,
          },
          {
            step: 2 as SetupWizardStep,
            title: '2. Katalog Narzędzi MCP',
            sub: `${catalogMetrics.estimatedToolCount} narz. · ~${catalogMetrics.estimatedSchemaTokens} tok.`,
            icon: Boxes,
          },
          {
            step: 3 as SetupWizardStep,
            title: '3. Reguły Bezpieczeństwa',
            sub: `${safetyRules.filter((r) => r.enabled).length} aktywnych reguł · próg ${safetyInvariants.notifyAtResourceThresholdPct}%`,
            icon: Shield,
          },
          {
            step: 4 as SetupWizardStep,
            title: '4. Weryfikacja & Wdrożenie',
            sub: applyResult ? 'Wdrożono spójnie' : 'Gotowe do zapisu',
            icon: CheckCircle2,
          },
        ].map((item) => {
          const Icon = item.icon
          const active = activeStep === item.step
          return (
            <button
              key={item.step}
              type="button"
              onClick={() => setActiveStep(item.step)}
              className={`flex items-center gap-2.5 rounded-md px-3 py-2.5 text-left transition-colors ${
                active
                  ? 'bg-zinc-900 text-zinc-100 ring-1 ring-sky-500/40'
                  : 'text-zinc-400 hover:bg-zinc-900/50 hover:text-zinc-200'
              }`}
            >
              <Icon className={`h-4 w-4 shrink-0 ${active ? 'text-sky-400' : 'text-zinc-500'}`} />
              <div className="min-w-0">
                <div className="truncate text-xs font-semibold">{item.title}</div>
                <div className="truncate font-mono text-[11px] text-zinc-400 tabular-nums">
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
            <div className="space-y-5 rounded-lg border border-zinc-800 bg-zinc-950/80 p-5">
              <div>
                <h2 className="text-sm font-semibold text-zinc-100">
                  Krok 1: Tożsamość Instancji Agenta, Budżety i Zmienne Środowiskowe
                </h2>
                <p className="mt-0.5 text-xs text-zinc-400">
                  Zdefiniuj parametry wykonawcze agenta oraz zmienne środowiskowe. Zmienne oznaczone jako poufne są automatycznie szyfrowane algorytmem AES-256-GCM w <span className="font-mono text-zinc-300">SecretStore</span>.
                </p>
              </div>

              <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-medium text-zinc-300">
                    Identyfikator Agenta (Agent ID)
                  </label>
                  <input
                    type="text"
                    value={agentId}
                    onChange={(e) => setAgentId(e.target.value)}
                    className="w-full rounded-md border border-zinc-800 bg-zinc-900 px-3 py-1.5 font-mono text-xs text-zinc-100 focus:border-sky-500 focus:outline-none"
                    placeholder="np. agent-progressive-coder"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-xs font-medium text-zinc-300">
                    Nazwa Wyświetlana Agenta
                  </label>
                  <input
                    type="text"
                    value={agentName}
                    onChange={(e) => setAgentName(e.target.value)}
                    className="w-full rounded-md border border-zinc-800 bg-zinc-900 px-3 py-1.5 text-xs text-zinc-100 focus:border-sky-500 focus:outline-none"
                    placeholder="np. Progressive Gateway Coder"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-xs font-medium text-zinc-300">
                    Rola Operacyjna w Zespole
                  </label>
                  <input
                    type="text"
                    value={role}
                    onChange={(e) => setRole(e.target.value)}
                    className="w-full rounded-md border border-zinc-800 bg-zinc-900 px-3 py-1.5 text-xs text-zinc-100 focus:border-sky-500 focus:outline-none"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-xs font-medium text-zinc-300">
                    Model Wnioskowania & Projekt
                  </label>
                  <div className="grid grid-cols-2 gap-2">
                    <select
                      value={model}
                      onChange={(e) => setModel(e.target.value)}
                      className="rounded-md border border-zinc-800 bg-zinc-900 px-2.5 py-1.5 font-mono text-xs text-zinc-100 focus:border-sky-500 focus:outline-none"
                    >
                      <option value="gemini-2.5-flash">gemini-2.5-flash</option>
                      <option value="gemini-2.5-pro">gemini-2.5-pro</option>
                      <option value="gemini-2.5-flash-lite">gemini-2.5-flash-lite</option>
                    </select>
                    <input
                      type="text"
                      value={projectId}
                      onChange={(e) => setProjectId(e.target.value)}
                      className="rounded-md border border-zinc-800 bg-zinc-900 px-2.5 py-1.5 font-mono text-xs text-zinc-100 focus:border-sky-500 focus:outline-none"
                      placeholder="proj_mcp_core_v2"
                    />
                  </div>
                </div>

                <div className="sm:col-span-2">
                  <label className="mb-1 block text-xs font-medium text-zinc-300">
                    Główny Cel Misji (Workstream Goal)
                  </label>
                  <input
                    type="text"
                    value={goal}
                    onChange={(e) => setGoal(e.target.value)}
                    className="w-full rounded-md border border-zinc-800 bg-zinc-900 px-3 py-1.5 text-xs text-zinc-100 focus:border-sky-500 focus:outline-none"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-xs font-medium text-zinc-300">
                    Budżet Tokenów Instancji (80% alert = {Math.round(maxTokenBudget * 0.8).toLocaleString()} tok.)
                  </label>
                  <input
                    type="number"
                    min={2000}
                    max={200000}
                    step={2000}
                    value={maxTokenBudget}
                    onChange={(e) => setMaxTokenBudget(Number(e.target.value) || 32000)}
                    className="w-full rounded-md border border-zinc-800 bg-zinc-900 px-3 py-1.5 font-mono text-xs text-zinc-100 tabular-nums focus:border-sky-500 focus:outline-none"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-xs font-medium text-zinc-300">
                    Budżet Pamięci Roboczej (Bajtów · 80% alert = {Math.round((maxMemoryBytes * 0.8) / 1024)} KB)
                  </label>
                  <input
                    type="number"
                    min={64000}
                    max={10000000}
                    step={32000}
                    value={maxMemoryBytes}
                    onChange={(e) => setMaxMemoryBytes(Number(e.target.value) || 512000)}
                    className="w-full rounded-md border border-zinc-800 bg-zinc-900 px-3 py-1.5 font-mono text-xs text-zinc-100 tabular-nums focus:border-sky-500 focus:outline-none"
                  />
                </div>
              </div>

              {/* Environment Variables Table & Editor */}
              <div className="space-y-3 border-t border-zinc-800/80 pt-4">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2 text-xs font-semibold text-zinc-200">
                    <Terminal className="h-3.5 w-3.5 text-sky-400" />
                    <span>Zmienne Środowiskowe i Poświadczenia ({envVars.length})</span>
                  </div>
                  <span className="text-[11px] text-zinc-400">
                    Zapisywane w SecretStore (AES-256-GCM) i profilu pamięci agenta
                  </span>
                </div>

                <div className="divide-y divide-zinc-800/80 rounded-md border border-zinc-800 bg-zinc-900/40">
                  {envVars.map((env) => (
                    <div
                      key={env.key}
                      className="flex flex-col justify-between gap-2 px-3.5 py-2.5 text-xs sm:flex-row sm:items-center"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-mono font-semibold text-zinc-100">{env.key}</span>
                          <span className="font-mono text-[11px] text-zinc-400">
                            = {env.isSecret ? '•••••••• (AES-256-GCM)' : env.value}
                          </span>
                          <span className="text-[11px] text-sky-400">· {env.category}</span>
                          {env.isSecret && (
                            <span className="flex items-center gap-0.5 text-[11px] text-amber-300">
                              · <Lock className="h-3 w-3" /> SecretStore
                            </span>
                          )}
                        </div>
                        <p className="mt-0.5 text-[11px] text-zinc-400">{env.description}</p>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleRemoveEnvVar(env.key)}
                        className="self-end rounded p-1 text-zinc-500 hover:bg-zinc-800 hover:text-rose-400 sm:self-center"
                        title="Usuń zmienną środowiskową"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ))}
                </div>

                {/* Add new Environment Variable */}
                <div className="grid grid-cols-1 gap-2.5 rounded-md border border-zinc-800/90 bg-zinc-900/60 p-3 sm:grid-cols-12">
                  <input
                    type="text"
                    value={newEnvKey}
                    onChange={(e) => setNewEnvKey(e.target.value)}
                    placeholder="KLUCZ_ENV (np. SANDBOX_TIMEOUT_MS)"
                    className="rounded border border-zinc-800 bg-zinc-950 px-2.5 py-1.5 font-mono text-xs text-zinc-100 sm:col-span-4"
                  />
                  <input
                    type={newEnvSecret ? 'password' : 'text'}
                    value={newEnvValue}
                    onChange={(e) => setNewEnvValue(e.target.value)}
                    placeholder="Wartość zmiennej lub sekretu"
                    className="rounded border border-zinc-800 bg-zinc-950 px-2.5 py-1.5 font-mono text-xs text-zinc-100 sm:col-span-4"
                  />
                  <select
                    value={newEnvCategory}
                    onChange={(e) =>
                      setNewEnvCategory(e.target.value as AgentSetupEnvVarItem['category'])
                    }
                    className="rounded border border-zinc-800 bg-zinc-950 px-2 py-1.5 text-xs text-zinc-200 sm:col-span-2"
                  >
                    <option value="runtime">runtime</option>
                    <option value="security">security</option>
                    <option value="limits">limits</option>
                    <option value="credentials">credentials</option>
                  </select>
                  <button
                    type="button"
                    onClick={handleAddEnvVar}
                    className="flex items-center justify-center gap-1 rounded bg-zinc-800 px-2.5 py-1.5 text-xs font-medium text-zinc-100 hover:bg-zinc-700 sm:col-span-2"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>Dodaj</span>
                  </button>
                  <div className="flex flex-wrap items-center justify-between gap-2 sm:col-span-12">
                    <input
                      type="text"
                      value={newEnvDesc}
                      onChange={(e) => setNewEnvDesc(e.target.value)}
                      placeholder="Opis przeznaczenia zmiennej środowiskowej (opcjonalnie)"
                      className="min-w-0 flex-1 rounded border border-zinc-800 bg-zinc-950 px-2.5 py-1 text-xs text-zinc-300"
                    />
                    <label className="flex items-center gap-1.5 text-xs text-zinc-300">
                      <input
                        type="checkbox"
                        checked={newEnvSecret}
                        onChange={(e) => setNewEnvSecret(e.target.checked)}
                        className="rounded border-zinc-700 bg-zinc-900"
                      />
                      <span>Szyfruj jako sekret AES-256-GCM</span>
                    </label>
                  </div>
                </div>
              </div>

              <div className="flex justify-end pt-2">
                <button
                  type="button"
                  onClick={() => setActiveStep(2)}
                  className="flex items-center gap-1.5 rounded-md bg-zinc-100 px-3.5 py-1.5 text-xs font-semibold text-zinc-950 hover:bg-white"
                >
                  <span>Dalej: Wybór Narzędzi z Katalogu MCP</span>
                  <ChevronRight className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          )}

          {activeStep === 2 && (
            <div className="space-y-5 rounded-lg border border-zinc-800 bg-zinc-950/80 p-5">
              <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
                <div>
                  <h2 className="text-sm font-semibold text-zinc-100">
                    Krok 2: Wybór Początkowych Narzędzi z Katalogu MCP
                  </h2>
                  <p className="mt-0.5 text-xs text-zinc-400">
                    Dobierz profil klienta MCP lub zaznacz grupy narzędzi. Kontroluj narzut tokenów schematu i limit 40 narzędzi dla Cursor / Claude Code.
                  </p>
                </div>
                <div className="rounded-md border border-zinc-800 bg-zinc-900 px-3 py-2 font-mono text-xs tabular-nums">
                  <span className="font-semibold text-zinc-100">
                    {catalogMetrics.estimatedToolCount} narzędzi
                  </span>
                  <span className="text-zinc-400">
                    {' '}
                    · ~{catalogMetrics.estimatedSchemaTokens.toLocaleString()} tok./turę ·{' '}
                  </span>
                  <span
                    className={
                      catalogMetrics.cursorLimitCompliant ? 'text-emerald-400' : 'text-amber-400'
                    }
                  >
                    {catalogMetrics.cursorLimitCompliant
                      ? `Zgodny z Cursor ≤${catalogMetrics.cursorLimit}`
                      : `Przekracza limit ${catalogMetrics.cursorLimit} (zalecany profil Gateway)`}
                  </span>
                </div>
              </div>

              {/* Client Profiles Quick Selector */}
              <div className="space-y-2">
                <div className="text-xs font-medium text-zinc-300">
                  Predefiniowane Profile Katalogu MCP:
                </div>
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
                            ? 'border-sky-500/60 bg-zinc-900 text-zinc-100 ring-1 ring-sky-500/30'
                            : 'border-zinc-800 bg-zinc-900/40 text-zinc-300 hover:border-zinc-700'
                        }`}
                      >
                        <div className="flex items-center justify-between text-xs font-semibold">
                          <span>{prof.name}</span>
                          <span className="font-mono text-[11px] text-sky-400">
                            {prof.groups.length} grup
                          </span>
                        </div>
                        <p className="mt-1 text-[11px] leading-relaxed text-zinc-400">
                          {prof.description}
                        </p>
                      </button>
                    )
                  })}
                </div>
              </div>

              {/* Granular Tool Groups Grid */}
              <div className="space-y-2 border-t border-zinc-800/80 pt-4">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium text-zinc-300">
                    Grupy Narzędzi w Katalogu MCP ({selectedToolGroups.length} wybranych):
                  </span>
                  <span className="font-mono text-[11px] text-zinc-400 tabular-nums">
                    {overview?.mcpCatalog.estimatedTokensPerTool ?? 65} tokenów schematu / narzędzie
                  </span>
                </div>

                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 md:grid-cols-3">
                  {(overview?.mcpCatalog.toolGroups ?? []).map((grp) => {
                    const checked = selectedToolGroups.includes(grp.group)
                    return (
                      <label
                        key={grp.group}
                        className={`flex cursor-pointer items-start gap-2.5 rounded-md border p-2.5 text-xs transition-colors ${
                          checked
                            ? 'border-sky-500/50 bg-zinc-900/90 text-zinc-100'
                            : 'border-zinc-800/80 bg-zinc-950/60 text-zinc-400 hover:border-zinc-700'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => handleToggleToolGroup(grp.group)}
                          className="mt-0.5 rounded border-zinc-700 bg-zinc-900"
                        />
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between font-mono font-semibold">
                            <span className="truncate">{grp.group}</span>
                            <span className="text-[11px] font-normal text-zinc-400 tabular-nums">
                              {grp.toolCount} narz.
                            </span>
                          </div>
                          <div className="mt-0.5 truncate font-mono text-[10px] text-zinc-500">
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
                  className="rounded-md border border-zinc-800 bg-zinc-900 px-3 py-1.5 text-xs text-zinc-300 hover:border-zinc-700"
                >
                  ← Wstecz
                </button>
                <button
                  type="button"
                  onClick={() => setActiveStep(3)}
                  className="flex items-center gap-1.5 rounded-md bg-zinc-100 px-3.5 py-1.5 text-xs font-semibold text-zinc-950 hover:bg-white"
                >
                  <span>Dalej: Podstawowe Reguły Bezpieczeństwa</span>
                  <ChevronRight className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          )}

          {activeStep === 3 && (
            <div className="space-y-5 rounded-lg border border-zinc-800 bg-zinc-950/80 p-5">
              <div>
                <h2 className="text-sm font-semibold text-zinc-100">
                  Krok 3: Podstawowe Reguły Bezpieczeństwa i Niezmienniki (Primary Safety Rules)
                </h2>
                <p className="mt-0.5 text-xs text-zinc-400">
                  Skonfiguruj reguły egzekwowane przez <span className="font-mono text-zinc-300">PolicyStore</span> przed każdym wywołaniem narzędzia MCP oraz niezmienniki ochrony kontekstu i powiadomień zasobowych.
                </p>
              </div>

              {/* Primary Safety Invariants Toggles */}
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <label className="flex items-start gap-2.5 rounded-md border border-zinc-800 bg-zinc-900/50 p-3 text-xs">
                  <input
                    type="checkbox"
                    checked={safetyInvariants.enforceApprovalGates}
                    onChange={(e) =>
                      setSafetyInvariants((prev) => ({
                        ...prev,
                        enforceApprovalGates: e.target.checked,
                      }))
                    }
                    className="mt-0.5 rounded border-zinc-700 bg-zinc-900"
                  />
                  <div>
                    <div className="font-semibold text-zinc-100">
                      Bramka Zgód Operatora (Policy Approval Gates)
                    </div>
                    <p className="mt-0.5 text-[11px] text-zinc-400">
                      Wymaga kryptograficznie powiązanej zgody (SHA-256 parametrów) dla operacji wysokiego ryzyka.
                    </p>
                  </div>
                </label>

                <label className="flex items-start gap-2.5 rounded-md border border-zinc-800 bg-zinc-900/50 p-3 text-xs">
                  <input
                    type="checkbox"
                    checked={safetyInvariants.enableIndirectInjectionFirewall}
                    onChange={(e) =>
                      setSafetyInvariants((prev) => ({
                        ...prev,
                        enableIndirectInjectionFirewall: e.target.checked,
                      }))
                    }
                    className="mt-0.5 rounded border-zinc-700 bg-zinc-900"
                  />
                  <div>
                    <div className="font-semibold text-zinc-100">
                      Firewall Indirect Prompt Injection
                    </div>
                    <p className="mt-0.5 text-[11px] text-zinc-400">
                      Skanuje zewnętrzne treści HTTP/Web/RAG pod kątem prób nadpisania reguł bezpieczeństwa.
                    </p>
                  </div>
                </label>

                <label className="flex items-start gap-2.5 rounded-md border border-zinc-800 bg-zinc-900/50 p-3 text-xs">
                  <input
                    type="checkbox"
                    checked={safetyInvariants.sandboxZeroIoDefault}
                    onChange={(e) =>
                      setSafetyInvariants((prev) => ({
                        ...prev,
                        sandboxZeroIoDefault: e.target.checked,
                      }))
                    }
                    className="mt-0.5 rounded border-zinc-700 bg-zinc-900"
                  />
                  <div>
                    <div className="font-semibold text-zinc-100">
                      Domyślna Izolacja Sandbox Zero-I/O
                    </div>
                    <p className="mt-0.5 text-[11px] text-zinc-400">
                      Uruchamia skrypty pomocnicze w izolowanej piaskownicy V8 bez dostępu do sieci i plików hosta.
                    </p>
                  </div>
                </label>

                <div className="rounded-md border border-zinc-800 bg-zinc-900/50 p-3 text-xs">
                  <div className="flex items-center justify-between font-semibold text-zinc-100">
                    <span>Próg Alertu Toast Zarządcy Zasobów</span>
                    <span className="font-mono text-amber-300 tabular-nums">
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
                  <p className="mt-1 text-[11px] text-zinc-400">
                    Wysyła systemowe powiadomienie toast ze skrótem wstrzymania zadania przy osiągnięciu progu budżetu.
                  </p>
                </div>
              </div>

              {/* Policy Rules List */}
              <div className="space-y-3 border-t border-zinc-800/80 pt-4">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-zinc-200">
                    Reguły Polityki Narzędzi MCP ({safetyRules.length})
                  </span>
                  <span className="text-zinc-400">
                    Synchronizowane bezpośrednio z PolicyStore
                  </span>
                </div>

                <div className="divide-y divide-zinc-800/80 rounded-md border border-zinc-800 bg-zinc-900/40">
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
                          className="mt-0.5 rounded border-zinc-700 bg-zinc-900"
                        />
                        <div>
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="font-mono font-semibold text-zinc-100">
                              {rule.toolPattern}
                            </span>
                            {rule.matchArgsSubstring && (
                              <span className="font-mono text-[11px] text-zinc-400">
                                (args zawiera "{rule.matchArgsSubstring}")
                              </span>
                            )}
                            <span
                              className={`font-mono text-[11px] font-semibold ${
                                rule.action === 'deny'
                                  ? 'text-rose-400'
                                  : rule.action === 'require_approval'
                                    ? 'text-amber-300'
                                    : 'text-emerald-400'
                              }`}
                            >
                              · {rule.action}
                            </span>
                            <span className="font-mono text-[11px] text-zinc-400">
                              · ryzyko: {rule.riskLevel}
                            </span>
                          </div>
                          <p className="mt-0.5 text-[11px] text-zinc-400">{rule.description}</p>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleRemoveSafetyRule(rule.id)}
                        className="self-end rounded p-1 text-zinc-500 hover:bg-zinc-800 hover:text-rose-400 sm:self-center"
                        title="Usuń regułę"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ))}
                </div>

                {/* Add Custom Safety Rule */}
                <div className="grid grid-cols-1 gap-2 rounded-md border border-zinc-800/90 bg-zinc-900/60 p-3 sm:grid-cols-12">
                  <input
                    type="text"
                    value={newRulePattern}
                    onChange={(e) => setNewRulePattern(e.target.value)}
                    placeholder="Wzorzec narzędzia (np. sandbox_exec, db_*)"
                    className="rounded border border-zinc-800 bg-zinc-950 px-2.5 py-1.5 font-mono text-xs text-zinc-100 sm:col-span-4"
                  />
                  <select
                    value={newRuleAction}
                    onChange={(e) =>
                      setNewRuleAction(e.target.value as AgentSetupSafetyRuleSpec['action'])
                    }
                    className="rounded border border-zinc-800 bg-zinc-950 px-2 py-1.5 text-xs text-zinc-200 sm:col-span-3"
                  >
                    <option value="require_approval">require_approval</option>
                    <option value="deny">deny</option>
                    <option value="allow">allow</option>
                  </select>
                  <select
                    value={newRuleRisk}
                    onChange={(e) =>
                      setNewRuleRisk(e.target.value as AgentSetupSafetyRuleSpec['riskLevel'])
                    }
                    className="rounded border border-zinc-800 bg-zinc-950 px-2 py-1.5 text-xs text-zinc-200 sm:col-span-3"
                  >
                    <option value="critical">critical</option>
                    <option value="high">high</option>
                    <option value="medium">medium</option>
                    <option value="low">low</option>
                  </select>
                  <button
                    type="button"
                    onClick={handleAddSafetyRule}
                    className="flex items-center justify-center gap-1 rounded bg-zinc-800 px-2.5 py-1.5 text-xs font-medium text-zinc-100 hover:bg-zinc-700 sm:col-span-2"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>Dodaj</span>
                  </button>
                  <input
                    type="text"
                    value={newRuleDesc}
                    onChange={(e) => setNewRuleDesc(e.target.value)}
                    placeholder="Uzasadnienie reguły bezpieczeństwa..."
                    className="rounded border border-zinc-800 bg-zinc-950 px-2.5 py-1 text-xs text-zinc-300 sm:col-span-12"
                  />
                </div>
              </div>

              <div className="flex items-center justify-between pt-2">
                <button
                  type="button"
                  onClick={() => setActiveStep(2)}
                  className="rounded-md border border-zinc-800 bg-zinc-900 px-3 py-1.5 text-xs text-zinc-300 hover:border-zinc-700"
                >
                  ← Wstecz
                </button>
                <button
                  type="button"
                  disabled={applying}
                  onClick={() => void handleApplyAgentSetup()}
                  className="flex items-center gap-1.5 rounded-md bg-sky-500 px-4 py-1.5 text-xs font-semibold text-zinc-950 hover:bg-sky-400 disabled:opacity-50"
                >
                  <ShieldCheck className="h-3.5 w-3.5" />
                  <span>
                    {applying
                      ? 'Zapisywanie i wdrażanie...'
                      : 'Zastosuj konfigurację i przejdź do weryfikacji →'}
                  </span>
                </button>
              </div>
            </div>
          )}

          {activeStep === 4 && (
            <div className="space-y-5 rounded-lg border border-zinc-800 bg-zinc-950/80 p-5">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h2 className="text-sm font-semibold text-zinc-100">
                    Krok 4: Weryfikacja Spójności i Uruchomienie Instancji Agenta
                  </h2>
                  <p className="mt-0.5 text-xs text-zinc-400">
                    Podsumowanie spójnego wdrożenia zmiennych środowiskowych, narzędzi katalogu MCP i podstawowych reguł bezpieczeństwa.
                  </p>
                </div>
                {!applyResult && (
                  <button
                    type="button"
                    disabled={applying}
                    onClick={() => void handleApplyAgentSetup()}
                    className="flex items-center gap-1.5 rounded-md bg-sky-500 px-3.5 py-1.5 text-xs font-semibold text-zinc-950 hover:bg-sky-400"
                  >
                    <ShieldCheck className="h-3.5 w-3.5" />
                    <span>Zastosuj teraz</span>
                  </button>
                )}
              </div>

              {applyResult ? (
                <div className="space-y-4">
                  <div className="rounded-lg border border-emerald-500/40 bg-emerald-950/20 p-4">
                    <div className="flex items-center gap-2 text-xs font-semibold text-emerald-300">
                      <CheckCircle2 className="h-4 w-4 text-emerald-400" />
                      <span>
                        Instancja "{applyResult.profile.agentName}" ({applyResult.profile.agentId}) została spójnie skonfigurowana
                      </span>
                    </div>
                    <div className="mt-3 grid grid-cols-2 gap-3 text-xs sm:grid-cols-4">
                      <div className="rounded border border-zinc-800 bg-zinc-950/80 p-2.5">
                        <div className="text-[11px] text-zinc-400">Zmienne w SecretStore</div>
                        <div className="mt-0.5 font-mono text-sm font-semibold text-zinc-100 tabular-nums">
                          {applyResult.verification.appliedSecretsCount} zaszyfrowanych
                        </div>
                      </div>
                      <div className="rounded border border-zinc-800 bg-zinc-950/80 p-2.5">
                        <div className="text-[11px] text-zinc-400">Reguły w PolicyStore</div>
                        <div className="mt-0.5 font-mono text-sm font-semibold text-zinc-100 tabular-nums">
                          {applyResult.verification.appliedSafetyRulesCount} aktywnych
                        </div>
                      </div>
                      <div className="rounded border border-zinc-800 bg-zinc-950/80 p-2.5">
                        <div className="text-[11px] text-zinc-400">Katalog Narzędzi MCP</div>
                        <div className="mt-0.5 font-mono text-sm font-semibold text-zinc-100 tabular-nums">
                          {applyResult.verification.estimatedToolCount} narz. (~
                          {applyResult.verification.estimatedSchemaTokens} tok.)
                        </div>
                      </div>
                      <div className="rounded border border-zinc-800 bg-zinc-950/80 p-2.5">
                        <div className="text-[11px] text-zinc-400">Workstream Orkiestratora</div>
                        <div className="mt-0.5 font-mono text-sm font-semibold text-sky-400">
                          {applyResult.verification.registeredWorkstreamId ?? 'Zarejestrowano'}
                        </div>
                      </div>
                    </div>

                    <div className="mt-3 font-mono text-[11px] text-zinc-300">
                      Kotwica konfiguracji pamięci: <span className="text-sky-300">{applyResult.verification.memoryConfigKey}</span>
                    </div>
                  </div>

                  {onLaunchDojoWithDraft && (
                    <div className="flex flex-col justify-between gap-3 rounded-lg border border-zinc-800 bg-zinc-900/60 p-4 sm:flex-row sm:items-center">
                      <div>
                        <div className="text-xs font-semibold text-zinc-100">
                          Gotowy do uruchomienia w Autonomicznym Dojo
                        </div>
                        <p className="mt-0.5 text-[11px] text-zinc-400">
                          Przekaż skonfigurowane grupy narzędzi MCP, budżet tokenów i kotwicę środowiskową bezpośrednio do nowego wykonania Dojo.
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => onLaunchDojoWithDraft(applyResult.dojoPrefillDraft)}
                        className="flex items-center gap-1.5 rounded-md bg-emerald-500 px-3.5 py-2 text-xs font-semibold text-zinc-950 transition-colors hover:bg-emerald-400"
                      >
                        <Play className="h-3.5 w-3.5" />
                        <span>Uruchom skonfigurowanego agenta w Dojo</span>
                        <ArrowRight className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  )}
                </div>
              ) : (
                <div className="rounded-md border border-zinc-800 bg-zinc-900/40 p-4 text-xs text-zinc-300">
                  Kliknij <strong>"Zastosuj i wdróż instancję agenta"</strong>, aby zapisać zmienne środowiskowe w SecretStore, zaktualizować reguły w PolicyStore i utworzyć workstream w Orkiestratorze.
                </div>
              )}
            </div>
          )}
        </div>

        {/* Right Column: Live Summary & Resource Notification Service Monitor */}
        <div className="space-y-5">
          {/* Saved Agent Setup Profiles */}
          <div className="rounded-lg border border-zinc-800 bg-zinc-950/80 p-4">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-300">
                Zapisane Profile Instancji ({overview?.profiles.length ?? 0})
              </h3>
              <Layers className="h-3.5 w-3.5 text-sky-400" />
            </div>

            <div className="mt-3 space-y-2">
              {(overview?.profiles ?? []).map((prof) => (
                <div
                  key={prof.id}
                  className="rounded-md border border-zinc-800/90 bg-zinc-900/50 p-3 text-xs"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-zinc-100">{prof.agentName}</span>
                    <button
                      type="button"
                      onClick={() => loadSavedProfileIntoDraft(prof)}
                      className="text-[11px] font-medium text-sky-400 hover:text-sky-300"
                    >
                      Wczytaj
                    </button>
                  </div>
                  <div className="mt-0.5 font-mono text-[11px] text-zinc-400 tabular-nums">
                    {prof.agentId} · {prof.estimatedToolCount} narz. MCP · {prof.safetyRules.length} reguł
                  </div>
                  <div className="mt-1 text-[11px] text-zinc-400">
                    Budżet: {prof.maxTokenBudget.toLocaleString()} tok. · {Math.round(prof.maxMemoryBytes / 1024)} KB RAM
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Resource Notification Service Live Monitor (80% Token/Memory Threshold) */}
          <div className="rounded-lg border border-zinc-800 bg-zinc-950/80 p-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1.5">
                <Bell className="h-3.5 w-3.5 text-amber-400" />
                <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-300">
                  Resource Notification Service (Próg {notifReport?.config.thresholdPct ?? 80}%)
                </h3>
              </div>
              <span className="font-mono text-[11px] text-zinc-400 tabular-nums">
                {notifReport?.summary.activeToastCount ?? 0} aktywne
              </span>
            </div>

            <p className="mt-1.5 text-[11px] leading-relaxed text-zinc-400">
              Odpytuje Global Resource Governor i wysyła powiadomienia systemowe toast po przekroczeniu 80% budżetu tokenów lub pamięci, umożliwiając natychmiastowe wstrzymanie zadania.
            </p>

            <div className="mt-3 space-y-2.5">
              {(notifReport?.notifications ?? []).slice(0, 4).map((notif) => (
                <div
                  key={notif.id}
                  className={`rounded-md border p-3 text-xs ${
                    notif.status === 'paused'
                      ? 'border-emerald-500/30 bg-emerald-950/15'
                      : notif.severity === 'critical'
                        ? 'border-rose-500/40 bg-rose-950/15'
                        : 'border-amber-500/35 bg-amber-950/10'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-zinc-100">{notif.agentName}</span>
                    <span className="font-mono text-[11px] font-semibold text-zinc-200 tabular-nums">
                      {notif.utilizationPct}% · {notif.status}
                    </span>
                  </div>
                  <p className="mt-1 text-[11px] text-zinc-300">{notif.message}</p>
                  {notif.status === 'active' ? (
                    <button
                      type="button"
                      disabled={pausingNotifId === notif.id}
                      onClick={() => void handlePauseFromNotificationTable(notif)}
                      className="mt-2 flex w-full items-center justify-center gap-1.5 rounded bg-amber-500 px-2.5 py-1 text-[11px] font-semibold text-zinc-950 hover:bg-amber-400 disabled:opacity-50"
                    >
                      <PauseCircle className="h-3.5 w-3.5" />
                      <span>
                        {pausingNotifId === notif.id
                          ? 'Wstrzymywanie...'
                          : 'Wstrzymaj zadanie (Pause Task)'}
                      </span>
                    </button>
                  ) : (
                    <div className="mt-1.5 font-mono text-[11px] text-emerald-300">
                      {notif.pauseConfirmationNote ?? 'Zadanie wstrzymane przez operatora.'}
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
