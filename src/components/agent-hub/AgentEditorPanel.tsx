import { Check, Layers, SlidersHorizontal, X } from 'lucide-react'
import { useEffect, useState } from 'react'

import type { AgentHubAgentView, AgentHubOverviewResponse } from '../../types'

export interface AgentEditorSubmitPayload {
  name: string
  role: string
  specialization: string
  systemPrompt: string
  mcpProfile: string
  allowedGroups: string[]
  providerId: string | null
  model: string
  monthlyBudgetUsd: number
  tags: string[]
}

interface AgentEditorPanelProps {
  mode: 'create' | 'edit'
  initialAgent?: AgentHubAgentView | null
  availableProfiles: AgentHubOverviewResponse['availableProfiles']
  availableGroups: AgentHubOverviewResponse['availableGroups']
  availableProviders: AgentHubOverviewResponse['availableProviders']
  busy: boolean
  onSubmit: (payload: AgentEditorSubmitPayload) => Promise<void>
  onCancel: () => void
}

interface AgentBlueprint {
  id: string
  label: string
  name: string
  role: string
  specialization: string
  mcpProfile: string
  model: string
  monthlyBudgetUsd: number
  tags: string[]
  systemPrompt: string
}

const AGENT_BLUEPRINTS: AgentBlueprint[] = [
  {
    id: 'frontend',
    label: 'Frontend & UX',
    name: 'Inżynier Frontend & UX',
    role: 'Senior Frontend & Accessibility Engineer',
    specialization: 'React, TypeScript, Tailwind CSS, audyty WCAG AA, optymalizacja wydajności UI',
    mcpProfile: 'coding',
    model: 'gemini-2.5-flash',
    monthlyBudgetUsd: 18,
    tags: ['frontend', 'react', 'wcag'],
    systemPrompt:
      'Projektujesz przejrzyste, dostępne interfejsy React/TypeScript (WCAG AA) bez zbędnej złożoności, dbając o typowanie, testy i płynność interakcji.',
  },
  {
    id: 'devops',
    label: 'DevOps & Release',
    name: 'DevOps Release Bot',
    role: 'Release, CI/CD & Container Engineer',
    specialization: 'Docker, kontenery, weryfikacja buildów, polityki wdrażania i rollback',
    mcpProfile: 'ops',
    model: 'gemini-2.5-flash',
    monthlyBudgetUsd: 20,
    tags: ['devops', 'docker', 'release'],
    systemPrompt:
      'Nadzorujesz procesy budowania, uruchamiania testów regresyjnych i kontenerów, przestrzegając zasad najmniejszych uprawnień i bramek jakości.',
  },
  {
    id: 'rag',
    label: 'Wiedza & RAG',
    name: 'Kurator Wiedzy & RAG',
    role: 'Knowledge Graph & Research Specialist',
    specialization: 'Indeksowanie dokumentów, pamięć długoterminowa, graf relacji i synteza badań',
    mcpProfile: 'research',
    model: 'gemini-2.5-pro',
    monthlyBudgetUsd: 16,
    tags: ['rag', 'memory', 'research'],
    systemPrompt:
      'Konsolidujesz ustalenia techniczne w pamięci semantycznej, dbasz o spójność grafu wiedzy i dostarczasz zwięzłe podsumowania oparte na faktach.',
  },
  {
    id: 'orchestrator',
    label: 'Orkiestrator Floty',
    name: 'Koordynator Floty MCP',
    role: 'Multi-Agent Fleet Coordinator',
    specialization: 'Delegowanie poleceń, nadzór nad rojami, optymalizacja kosztów i SLA tokenów',
    mcpProfile: 'orchestrator',
    model: 'gemini-2.5-pro',
    monthlyBudgetUsd: 30,
    tags: ['orchestrator', 'swarms', 'finops'],
    systemPrompt:
      'Koordynujesz pracę wyspecjalizowanych agentów, dobierasz minimalne profile MCP oraz pilnujesz budżetów USD i terminowego domykania celów.',
  },
]

export function AgentEditorPanel({
  mode,
  initialAgent,
  availableProfiles,
  availableGroups,
  availableProviders,
  busy,
  onSubmit,
  onCancel,
}: AgentEditorPanelProps) {
  const [name, setName] = useState(initialAgent?.name ?? '')
  const [role, setRole] = useState(initialAgent?.role ?? '')
  const [specialization, setSpecialization] = useState(initialAgent?.specialization ?? '')
  const [systemPrompt, setSystemPrompt] = useState(initialAgent?.systemPrompt ?? '')
  const [mcpProfile, setMcpProfile] = useState(initialAgent?.mcpProfile ?? 'coding')
  const [allowedGroups, setAllowedGroups] = useState<string[]>(
    initialAgent?.allowedGroups ??
      availableProfiles.find((p) => p.id === 'coding')?.groups ?? ['workspace', 'git', 'workflows'],
  )
  const [providerId, setProviderId] = useState<string>(initialAgent?.providerId ?? '')
  const [model, setModel] = useState(initialAgent?.model ?? 'gemini-2.5-flash')
  const [monthlyBudgetUsd, setMonthlyBudgetUsd] = useState(initialAgent?.monthlyBudgetUsd ?? 20)
  const [tagsRaw, setTagsRaw] = useState((initialAgent?.tags ?? []).join(', '))
  const [validationError, setValidationError] = useState<string | null>(null)

  useEffect(() => {
    if (mode === 'edit' && initialAgent) {
      setName(initialAgent.name)
      setRole(initialAgent.role)
      setSpecialization(initialAgent.specialization)
      setSystemPrompt(initialAgent.systemPrompt)
      setMcpProfile(initialAgent.mcpProfile)
      setAllowedGroups(initialAgent.allowedGroups)
      setProviderId(initialAgent.providerId ?? '')
      setModel(initialAgent.model)
      setMonthlyBudgetUsd(initialAgent.monthlyBudgetUsd)
      setTagsRaw(initialAgent.tags.join(', '))
    }
  }, [mode, initialAgent])

  function applyBlueprint(bp: AgentBlueprint) {
    setName(bp.name)
    setRole(bp.role)
    setSpecialization(bp.specialization)
    setMcpProfile(bp.mcpProfile)
    const profileDef = availableProfiles.find((p) => p.id === bp.mcpProfile)
    if (profileDef) {
      setAllowedGroups([...profileDef.groups])
    }
    setModel(bp.model)
    setMonthlyBudgetUsd(bp.monthlyBudgetUsd)
    setTagsRaw(bp.tags.join(', '))
    setSystemPrompt(bp.systemPrompt)
    setValidationError(null)
  }

  function handleProfileChange(nextProfile: string) {
    setMcpProfile(nextProfile)
    const profileDef = availableProfiles.find((p) => p.id === nextProfile)
    if (profileDef && profileDef.groups.length > 0) {
      setAllowedGroups([...profileDef.groups])
    }
  }

  function toggleGroup(group: string) {
    setAllowedGroups((prev) =>
      prev.includes(group) ? prev.filter((g) => g !== group) : [...prev, group],
    )
  }

  function handleProviderChange(nextProviderId: string) {
    setProviderId(nextProviderId)
    const found = availableProviders.find((p) => p.id === nextProviderId)
    if (found?.defaultModel) {
      setModel(found.defaultModel)
    }
  }

  async function handleFormSubmit() {
    if (name.trim().length < 2 || role.trim().length < 2) {
      setValidationError('Podaj nazwę oraz rolę agenta (min. 2 znaki).')
      return
    }
    setValidationError(null)
    const tags = tagsRaw
      .split(',')
      .map((t) => t.trim().toLowerCase())
      .filter(Boolean)
      .slice(0, 8)
    await onSubmit({
      name: name.trim(),
      role: role.trim(),
      specialization: specialization.trim() || role.trim(),
      systemPrompt: systemPrompt.trim(),
      mcpProfile,
      allowedGroups,
      providerId: providerId.trim() || null,
      model: model.trim() || 'gemini-2.5-flash',
      monthlyBudgetUsd: Math.max(1, Math.min(10_000, Number(monthlyBudgetUsd) || 15)),
      tags,
    })
  }

  const selectedProviderObj = availableProviders.find((p) => p.id === providerId)
  const suggestedModels = selectedProviderObj?.models?.length
    ? selectedProviderObj.models
    : ['gemini-2.5-flash', 'gemini-2.5-pro', 'gpt-4.1-mini', 'claude-sonnet-4-20250514']

  return (
    <div className="rounded-xl border border-indigo-500/35 bg-white dark:bg-zinc-900/90 p-5 space-y-4">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-sm font-semibold text-zinc-900 dark:text-zinc-100">
          <SlidersHorizontal className="h-4 w-4 text-indigo-500 shrink-0" />
          <span>
            {mode === 'create'
              ? 'Dodaj nowego agenta do floty MCP-AIO'
              : `Konfiguracja agenta: ${initialAgent?.name ?? ''}`}
          </span>
        </div>
        <button
          type="button"
          onClick={onCancel}
          className="rounded-lg p-1 text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-800 hover:text-zinc-900 dark:hover:text-zinc-100"
          aria-label="Zamknij formularz"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Quick Role Blueprints in Create Mode */}
      {mode === 'create' && (
        <div className="space-y-1.5">
          <div className="text-[11px] font-medium text-zinc-500">
            Gotowe szablony ról (wypełniają profil MCP, grupy narzędzi i instrukcję):
          </div>
          <div className="flex flex-wrap gap-1.5">
            {AGENT_BLUEPRINTS.map((bp) => (
              <button
                key={bp.id}
                type="button"
                onClick={() => applyBlueprint(bp)}
                className="rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-950 px-2.5 py-1 text-xs font-medium text-zinc-700 dark:text-zinc-200 hover:border-indigo-500/50 hover:text-indigo-600 dark:hover:text-indigo-400 transition-colors whitespace-nowrap shrink-0"
              >
                {bp.label}
              </button>
            ))}
          </div>
        </div>
      )}

      {validationError && (
        <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-700 dark:text-rose-300">
          {validationError}
        </div>
      )}

      {/* Identity */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <label className="space-y-1 text-xs">
          <span className="text-zinc-500 font-medium">Nazwa agenta</span>
          <input
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="np. DevOps Release Bot"
            className="w-full rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-950 px-3 py-2 text-xs text-zinc-900 dark:text-zinc-100"
          />
        </label>
        <label className="space-y-1 text-xs">
          <span className="text-zinc-500 font-medium">Rola operacyjna</span>
          <input
            type="text"
            value={role}
            onChange={(e) => setRole(e.target.value)}
            placeholder="np. Release & CI/CD Engineer"
            className="w-full rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-950 px-3 py-2 text-xs text-zinc-900 dark:text-zinc-100"
          />
        </label>
        <label className="space-y-1 text-xs">
          <span className="text-zinc-500 font-medium">Tagi (oddzielone przecinkiem)</span>
          <input
            type="text"
            value={tagsRaw}
            onChange={(e) => setTagsRaw(e.target.value)}
            placeholder="np. backend, security, ts"
            className="w-full rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-950 px-3 py-2 text-xs font-mono text-zinc-900 dark:text-zinc-100"
          />
        </label>
      </div>

      <label className="block space-y-1 text-xs">
        <span className="text-zinc-500 font-medium">Specjalizacja i zakres odpowiedzialności</span>
        <input
          type="text"
          value={specialization}
          onChange={(e) => setSpecialization(e.target.value)}
          placeholder="np. Architektura API, TypeScript, audyt bezpieczeństwa, weryfikacja regresji"
          className="w-full rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-950 px-3 py-2 text-xs text-zinc-900 dark:text-zinc-100"
        />
      </label>

      {/* Runtime, Provider, Model & Budget */}
      <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
        <label className="space-y-1 text-xs">
          <span className="text-zinc-500 font-medium">Profil MCP (Least-Privilege)</span>
          <select
            value={mcpProfile}
            onChange={(e) => handleProfileChange(e.target.value)}
            className="w-full rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-950 px-3 py-2 text-xs font-mono text-zinc-900 dark:text-zinc-100"
          >
            {availableProfiles.map((p) => (
              <option key={p.id} value={p.id}>
                {p.id} — {p.name}
              </option>
            ))}
          </select>
        </label>

        <label className="space-y-1 text-xs">
          <span className="text-zinc-500 font-medium">Dostawca AI</span>
          <select
            value={providerId}
            onChange={(e) => handleProviderChange(e.target.value)}
            className="w-full rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-950 px-3 py-2 text-xs text-zinc-900 dark:text-zinc-100"
          >
            <option value="">Domyślny router floty</option>
            {availableProviders.map((prov) => (
              <option key={prov.id} value={prov.id}>
                {prov.name} {prov.configured ? '(gotowy)' : '(brak klucza)'}
              </option>
            ))}
          </select>
        </label>

        <label className="space-y-1 text-xs">
          <span className="text-zinc-500 font-medium">Model AI</span>
          <input
            type="text"
            list="agent-editor-model-options"
            value={model}
            onChange={(e) => setModel(e.target.value)}
            placeholder="gemini-2.5-flash"
            className="w-full rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-950 px-3 py-2 text-xs font-mono text-zinc-900 dark:text-zinc-100"
          />
          <datalist id="agent-editor-model-options">
            {suggestedModels.map((m) => (
              <option key={m} value={m} />
            ))}
          </datalist>
        </label>

        <label className="space-y-1 text-xs">
          <span className="text-zinc-500 font-medium">Budżet mies. (USD)</span>
          <input
            type="number"
            min={1}
            max={10000}
            value={monthlyBudgetUsd}
            onChange={(e) => setMonthlyBudgetUsd(Number(e.target.value) || 1)}
            className="w-full rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-950 px-3 py-2 text-xs font-mono tabular-nums text-zinc-900 dark:text-zinc-100"
          />
        </label>
      </div>

      {/* Fine-Grained Allowed MCP Tool Groups */}
      <div className="space-y-2 border-t border-zinc-200 dark:border-zinc-800 pt-3">
        <div className="flex items-center justify-between gap-2 text-xs">
          <span className="inline-flex items-center gap-1.5 font-medium text-zinc-700 dark:text-zinc-300">
            <Layers className="h-3.5 w-3.5 text-indigo-500" />
            Dozwolone grupy narzędzi MCP ({allowedGroups.length} wybranych)
          </span>
          <button
            type="button"
            onClick={() => {
              const def = availableProfiles.find((p) => p.id === mcpProfile)
              if (def) setAllowedGroups([...def.groups])
            }}
            className="text-[11px] text-indigo-600 dark:text-indigo-400 hover:underline whitespace-nowrap shrink-0"
          >
            Przywróć domyślne dla profilu {mcpProfile}
          </button>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {availableGroups.map((g) => {
            const active = allowedGroups.includes(g.group)
            return (
              <button
                key={g.group}
                type="button"
                onClick={() => toggleGroup(g.group)}
                className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-mono transition-colors whitespace-nowrap shrink-0 ${
                  active
                    ? 'border-indigo-500 bg-indigo-500/10 text-indigo-700 dark:text-indigo-300'
                    : 'border-zinc-200 dark:border-zinc-800 text-zinc-500 hover:border-zinc-300 dark:hover:border-zinc-700'
                }`}
              >
                {active && <Check className="h-3 w-3 shrink-0" />}
                {g.title}
              </button>
            )
          })}
        </div>
      </div>

      {/* System Prompt */}
      <label className="block space-y-1 text-xs">
        <span className="text-zinc-500 font-medium">Instrukcja systemowa agenta</span>
        <textarea
          rows={3}
          value={systemPrompt}
          onChange={(e) => setSystemPrompt(e.target.value)}
          placeholder="Określ styl pracy, reguły bezpieczeństwa i kryteria weryfikacji dla tego agenta..."
          className="w-full rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-950 px-3 py-2 text-xs text-zinc-900 dark:text-zinc-100"
        />
      </label>

      <div className="flex items-center justify-end gap-2 pt-1">
        <button
          type="button"
          onClick={onCancel}
          className="rounded-lg border border-zinc-300 dark:border-zinc-700 px-4 py-2 text-xs font-medium text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800 whitespace-nowrap shrink-0"
        >
          Anuluj
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => void handleFormSubmit()}
          className="rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-500 disabled:opacity-50 whitespace-nowrap shrink-0"
        >
          {busy ? 'Zapisywanie...' : mode === 'create' ? 'Utwórz Agenta' : 'Zapisz zmiany'}
        </button>
      </div>
    </div>
  )
}
