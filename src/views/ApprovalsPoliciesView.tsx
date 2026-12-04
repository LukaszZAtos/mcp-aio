import { CheckCircle2, FlaskConical, Play, Plus, RotateCcw, Shield, Trash2, UploadCloud, XCircle } from 'lucide-react'
import { type FormEvent, useCallback, useEffect, useMemo, useState } from 'react'

import { apiRequest, formatTimestamp } from '../lib/api'
import type {
  ApprovalRequestRecord,
  PolicyAction,
  PolicySimulationResponse,
  RiskLevel,
  ToolPolicyRule,
} from '../types'

interface ApprovalsPoliciesViewProps {
  refreshSignal: number
}

interface DraftScenarioItem {
  id: string
  label: string
  tool: string
  argsJson: string
}

const DEFAULT_SCENARIOS: DraftScenarioItem[] = [
  {
    id: 'sc_sandbox',
    label: 'Uruchomienie skryptu powłoki w piaskownicy',
    tool: 'sandbox_exec',
    argsJson: '{"command":"npm test","workdir":"sandbox"}',
  },
  {
    id: 'sc_http_post',
    label: 'Zewnętrzne żądanie mutujące HTTP POST',
    tool: 'http_request',
    argsJson: '{"method":"POST","url":"https://api.example.com/v1/webhooks"}',
  },
  {
    id: 'sc_http_get',
    label: 'Odczyt zewnętrznego API HTTP GET',
    tool: 'http_request',
    argsJson: '{"method":"GET","url":"https://api.example.com/v1/status"}',
  },
  {
    id: 'sc_fs_write',
    label: 'Zapis pliku w przestrzeni roboczej projektu',
    tool: 'workspace_write',
    argsJson: '{"path":"src/config.ts","content":"export const ENABLED = true\\n"}',
  },
  {
    id: 'sc_git_commit',
    label: 'Utworzenie commita w repozytorium Git',
    tool: 'git_commit',
    argsJson: '{"message":"feat: update safety rules","stageAll":true}',
  },
]

export function ApprovalsPoliciesView({ refreshSignal }: ApprovalsPoliciesViewProps) {
  const [viewMode, setViewMode] = useState<'live' | 'simulator'>('live')
  const [rules, setRules] = useState<ToolPolicyRule[]>([])
  const [approvals, setApprovals] = useState<ApprovalRequestRecord[]>([])
  const [statusFilter, setStatusFilter] = useState<'all' | 'pending' | 'approved' | 'rejected' | 'expired'>('all')
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [decisionNote, setDecisionNote] = useState('')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [feedback, setFeedback] = useState<string | null>(null)
  const [busyId, setBusyId] = useState<string | null>(null)

  // What-If Simulator state (isolated from live rules until explicitly promoted)
  const [draftRules, setDraftRules] = useState<ToolPolicyRule[]>([])
  const [draftDirty, setDraftDirty] = useState(false)
  const [scenarios, setScenarios] = useState<DraftScenarioItem[]>(DEFAULT_SCENARIOS)
  const [newRulePattern, setNewRulePattern] = useState('')
  const [newRuleDescription, setNewRuleDescription] = useState('')
  const [newRuleRisk, setNewRuleRisk] = useState<RiskLevel>('medium')
  const [newRuleAction, setNewRuleAction] = useState<PolicyAction>('require_approval')
  const [newRuleCondition, setNewRuleCondition] = useState<'always' | 'http_mutating' | 'workspace_write' | 'git_mutating'>('always')

  const [newScenarioLabel, setNewScenarioLabel] = useState('')
  const [newScenarioTool, setNewScenarioTool] = useState('db_execute')
  const [newScenarioArgs, setNewScenarioArgs] = useState('{"database":"app","sql":"DELETE FROM sessions WHERE expired = 1"}')

  const [simRunning, setSimRunning] = useState(false)
  const [promotingDraft, setPromotingDraft] = useState(false)
  const [simResult, setSimResult] = useState<PolicySimulationResponse | null>(null)

  const loadData = useCallback(async () => {
    try {
      const res = await apiRequest<{ rules?: ToolPolicyRule[]; approvals?: ApprovalRequestRecord[] } | null>('/api/policies')
      if (!res || typeof res !== 'object' || !Array.isArray(res.rules) || !Array.isArray(res.approvals)) {
        throw new Error('Otrzymano niepełną odpowiedź z endpointu polityk bezpieczeństwa.')
      }
      setRules(res.rules)
      setApprovals(res.approvals)
      setDraftRules((prev) => (prev.length === 0 || !draftDirty ? res.rules! : prev))
      setError(null)
      setSelectedId((prev) => prev ?? res.approvals?.[0]?.id ?? null)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Nie udało się pobrać polityk bezpieczeństwa.')
    } finally {
      setLoading(false)
    }
  }, [draftDirty])

  useEffect(() => {
    void loadData()
  }, [loadData, refreshSignal])

  const filteredApprovals = approvals.filter((a) => (statusFilter === 'all' ? true : a.status === statusFilter))
  const selectedApproval = approvals.find((a) => a.id === selectedId) ?? null

  const modifiedDraftRules = useMemo(() => {
    const liveMap = new Map<string, ToolPolicyRule>(rules.map((r) => [r.id, r]))
    return draftRules.filter((dr) => {
      const live = liveMap.get(dr.id)
      if (!live) return true
      return (
        live.action !== dr.action ||
        live.riskLevel !== dr.riskLevel ||
        live.toolPattern !== dr.toolPattern ||
        (live.matchCondition ?? 'always') !== (dr.matchCondition ?? 'always') ||
        live.description !== dr.description
      )
    })
  }, [rules, draftRules])

  async function handleDecide(id: string, decision: 'approved' | 'rejected') {
    setBusyId(id)
    setFeedback(null)
    setError(null)
    try {
      await apiRequest(`/api/approvals/${encodeURIComponent(id)}/decide`, {
        method: 'POST',
        body: { decision, note: decisionNote.trim() || undefined },
      })
      setDecisionNote('')
      await loadData()
      setFeedback(decision === 'approved' ? `Zatwierdzono wniosek ${id}.` : `Odrzucono wniosek ${id}.`)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Nie udało się zapisać decyzji.')
    } finally {
      setBusyId(null)
    }
  }

  async function handleRuleActionChange(rule: ToolPolicyRule, nextAction: PolicyAction) {
    setBusyId(rule.id)
    setFeedback(null)
    setError(null)
    try {
      await apiRequest(`/api/policies/${encodeURIComponent(rule.id)}`, {
        method: 'PUT',
        body: {
          toolPattern: rule.toolPattern,
          riskLevel: rule.riskLevel,
          action: nextAction,
          description: rule.description,
          matchCondition: rule.matchCondition,
        },
      })
      await loadData()
      setFeedback(`Zaktualizowano regułę "${rule.id}" na tryb: ${nextAction}.`)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Błąd zapisu reguły polityki.')
    } finally {
      setBusyId(null)
    }
  }

  function updateDraftRule(id: string, patch: Partial<ToolPolicyRule>) {
    setDraftDirty(true)
    setDraftRules((prev) => prev.map((r) => (r.id === id ? { ...r, ...patch } : r)))
  }

  function handleAddDraftRule(e: FormEvent) {
    e.preventDefault()
    setError(null)
    const pattern = newRulePattern.trim()
    const desc = newRuleDescription.trim()
    if (!pattern || desc.length < 3) {
      setError('Podaj wzorzec narzędzia (np. browser_* lub db_execute) oraz opis reguły (min. 3 znaki).')
      return
    }
    const id = `sim_${pattern.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 32)}_${Date.now().toString(36).slice(-4)}`
    setDraftDirty(true)
    setDraftRules((prev) => [
      {
        id,
        toolPattern: pattern,
        riskLevel: newRuleRisk,
        action: newRuleAction,
        description: desc,
        matchCondition: newRuleCondition,
        updatedAt: new Date().toISOString(),
      },
      ...prev,
    ])
    setNewRulePattern('')
    setNewRuleDescription('')
  }

  function handleRemoveDraftRule(id: string) {
    setDraftDirty(true)
    setDraftRules((prev) => prev.filter((r) => r.id !== id))
  }

  function handleResetDraft() {
    setDraftRules(rules)
    setDraftDirty(false)
    setSimResult(null)
    setFeedback('Przywrócono roboczy zestaw reguł symulatora do aktualnej polityki produkcyjnej.')
  }

  function handleAddScenario(e: FormEvent) {
    e.preventDefault()
    setError(null)
    const tool = newScenarioTool.trim()
    if (!tool) {
      setError('Podaj nazwę testowanego narzędzia MCP.')
      return
    }
    try {
      const parsed = JSON.parse(newScenarioArgs || '{}') as unknown
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        setError('Argumenty scenariusza muszą być poprawnym obiektem JSON.')
        return
      }
    } catch {
      setError('Niepoprawny JSON w argumentach scenariusza testowego.')
      return
    }
    setScenarios((prev) => [
      ...prev,
      {
        id: `sc_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
        label: newScenarioLabel.trim() || `Wywołanie ${tool}`,
        tool,
        argsJson: newScenarioArgs.trim() || '{}',
      },
    ])
    setNewScenarioLabel('')
  }

  async function handleRunSimulation() {
    setError(null)
    setFeedback(null)
    if (scenarios.length === 0) {
      setError('Dodaj co najmniej jeden scenariusz wywołania narzędzia do symulacji.')
      return
    }

    const parsedScenarios: Array<{ label: string; tool: string; args: Record<string, unknown> }> = []
    for (const sc of scenarios) {
      try {
        const raw = JSON.parse(sc.argsJson || '{}') as unknown
        if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
          setError(`Scenariusz "${sc.label}" wymaga obiektu JSON w polu argumentów.`)
          return
        }
        parsedScenarios.push({
          label: sc.label,
          tool: sc.tool.trim(),
          args: raw as Record<string, unknown>,
        })
      } catch {
        setError(`Błąd składni JSON w scenariuszu "${sc.label}".`)
        return
      }
    }

    setSimRunning(true)
    try {
      const res = await apiRequest<PolicySimulationResponse>('/api/policies/simulate', {
        method: 'POST',
        body: {
          draftRules: draftRules.map((r) => ({
            id: r.id,
            toolPattern: r.toolPattern,
            riskLevel: r.riskLevel,
            action: r.action,
            description: r.description,
            matchCondition: r.matchCondition ?? 'always',
          })),
          scenarios: parsedScenarios,
        },
      })
      setSimResult(res)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Nie udało się uruchomić symulacji polityk What-If.')
    } finally {
      setSimRunning(false)
    }
  }

  async function handlePromoteDraftRules() {
    if (modifiedDraftRules.length === 0) return
    setPromotingDraft(true)
    setError(null)
    setFeedback(null)
    try {
      for (const rule of modifiedDraftRules) {
        await apiRequest(`/api/policies/${encodeURIComponent(rule.id)}`, {
          method: 'PUT',
          body: {
            toolPattern: rule.toolPattern,
            riskLevel: rule.riskLevel,
            action: rule.action,
            description: rule.description,
            matchCondition: rule.matchCondition ?? 'always',
          },
        })
      }
      setDraftDirty(false)
      await loadData()
      setFeedback(`Wdrożono ${modifiedDraftRules.length} zmienionych reguł bezpieczeństwa do aktywnego środowiska agentów.`)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Nie udało się wdrożyć reguł z symulatora.')
    } finally {
      setPromotingDraft(false)
    }
  }

  const pendingCount = approvals.filter((a) => a.status === 'pending').length

  return (
    <div className="space-y-6">
      {/* Mode Switch Bar */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="inline-flex p-1 rounded-lg bg-slate-200/70 dark:bg-[#111827] border border-slate-200 dark:border-slate-800">
          <button
            type="button"
            onClick={() => setViewMode('live')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              viewMode === 'live'
                ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
            }`}
          >
            <Shield className="w-3.5 h-3.5" />
            Kolejka Zgód i Reguły Aktywne ({pendingCount})
          </button>
          <button
            type="button"
            onClick={() => setViewMode('simulator')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              viewMode === 'simulator'
                ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
            }`}
          >
            <FlaskConical className="w-3.5 h-3.5" />
            Symulator Reguł (What-If)
          </button>
        </div>

        {viewMode === 'simulator' && (
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleResetDraft}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Resetuj draft
            </button>
            <button
              type="button"
              disabled={simRunning}
              onClick={() => void handleRunSimulation()}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-md bg-blue-600 hover:bg-blue-500 text-white disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Play className="w-3.5 h-3.5" />
              {simRunning ? 'Symulacja…' : 'Uruchom symulację What-If'}
            </button>
            {modifiedDraftRules.length > 0 && (
              <button
                type="button"
                disabled={promotingDraft}
                onClick={() => void handlePromoteDraftRules()}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-md bg-emerald-600 hover:bg-emerald-500 text-white disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <UploadCloud className="w-3.5 h-3.5" />
                {promotingDraft ? 'Wdrażanie…' : `Wdróż zmiany na żywo (${modifiedDraftRules.length})`}
              </button>
            )}
          </div>
        )}
      </div>

      {error && (
        <div role="alert" className="p-3.5 rounded-lg bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300 flex items-center justify-between gap-3">
          <span>{error}</span>
          <button
            type="button"
            onClick={() => {
              setError(null)
              setLoading(true)
              void loadData()
            }}
            className="px-2.5 py-1 rounded border border-red-300 dark:border-red-800 hover:bg-red-100 dark:hover:bg-red-900/40 whitespace-nowrap shrink-0 cursor-pointer"
          >
            Ponów
          </button>
        </div>
      )}

      {feedback && (
        <div className="p-3.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900 text-xs text-emerald-800 dark:text-emerald-300 flex items-center justify-between gap-3">
          <span>{feedback}</span>
          <button type="button" onClick={() => setFeedback(null)} className="underline shrink-0 cursor-pointer">
            Ukryj
          </button>
        </div>
      )}

      {viewMode === 'simulator' ? (
        <div className="space-y-6">
          {/* Sandbox Notice Banner */}
          <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg p-4 flex flex-wrap items-center justify-between gap-3 text-xs">
            <div className="space-y-0.5">
              <p className="font-semibold text-slate-900 dark:text-slate-100">
                Piaskownica symulacyjna polityk bezpieczeństwa (tryb bez skutków ubocznych)
              </p>
              <p className="text-slate-600 dark:text-slate-400">
                Edytuj hipotetyczne reguły poniżej, przetestuj wywołania narzędzi oraz wykonaj backtest na historycznych śladach MCP przed publikacją dla aktywnych agentów.
              </p>
            </div>
            <span className="font-mono tabular-nums text-slate-500 dark:text-slate-400">
              Reguły w drafcie: {draftRules.length} · Zmodyfikowane: {modifiedDraftRules.length} · Scenariusze: {scenarios.length}
            </span>
          </div>

          {/* Two-Column Workbench: Draft Rules (Left) & Scenarios Builder (Right) */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* Hypothetical Rules Editor */}
            <section className="lg:col-span-7 bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
              <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800">
                <h2 className="text-sm font-semibold">1. Hipotetyczny zestaw reguł (Draft What-If)</h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Zmień tryb egzekwowania istniejących reguł lub dodaj nową regułę testową (np. blokadę wzorca <code className="font-mono">db_*</code>)
                </p>
              </div>

              <form onSubmit={handleAddDraftRule} className="p-4 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#0B0F17]/60 space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label htmlFor="sim-pattern" className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                      Wzorzec narzędzia (glob)
                    </label>
                    <input
                      id="sim-pattern"
                      type="text"
                      value={newRulePattern}
                      onChange={(e) => setNewRulePattern(e.target.value)}
                      placeholder="np. db_execute lub browser_*"
                      className="w-full px-2.5 py-1.5 text-xs font-mono rounded-md bg-white dark:bg-[#111827] border border-slate-300 dark:border-slate-700"
                    />
                  </div>
                  <div>
                    <label htmlFor="sim-condition" className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                      Warunek dopasowania
                    </label>
                    <select
                      id="sim-condition"
                      value={newRuleCondition}
                      onChange={(e) => setNewRuleCondition(e.target.value as typeof newRuleCondition)}
                      className="w-full px-2.5 py-1.5 text-xs font-mono rounded-md bg-white dark:bg-[#111827] border border-slate-300 dark:border-slate-700"
                    >
                      <option value="always">always</option>
                      <option value="http_mutating">http_mutating</option>
                      <option value="workspace_write">workspace_write</option>
                      <option value="git_mutating">git_mutating</option>
                    </select>
                  </div>
                  <div>
                    <label htmlFor="sim-action" className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                      Hipotetyczna akcja i ryzyko
                    </label>
                    <div className="flex gap-1.5">
                      <select
                        id="sim-action"
                        value={newRuleAction}
                        onChange={(e) => setNewRuleAction(e.target.value as PolicyAction)}
                        className="flex-1 px-2 py-1.5 text-xs font-mono rounded-md bg-white dark:bg-[#111827] border border-slate-300 dark:border-slate-700"
                      >
                        <option value="allow">allow</option>
                        <option value="require_approval">require_approval</option>
                        <option value="deny">deny</option>
                      </select>
                      <select
                        aria-label="Poziom ryzyka nowej reguły"
                        value={newRuleRisk}
                        onChange={(e) => setNewRuleRisk(e.target.value as RiskLevel)}
                        className="w-24 px-2 py-1.5 text-xs font-mono rounded-md bg-white dark:bg-[#111827] border border-slate-300 dark:border-slate-700"
                      >
                        <option value="low">low</option>
                        <option value="medium">medium</option>
                        <option value="high">high</option>
                      </select>
                    </div>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    type="text"
                    aria-label="Opis hipotetycznej reguły"
                    value={newRuleDescription}
                    onChange={(e) => setNewRuleDescription(e.target.value)}
                    placeholder="Krótki opis uzasadnienia reguły bezpieczeństwa…"
                    className="flex-1 min-w-[200px] px-2.5 py-1.5 text-xs rounded-md bg-white dark:bg-[#111827] border border-slate-300 dark:border-slate-700"
                  />
                  <button
                    type="submit"
                    className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#111827] hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" /> Dodaj regułę do draftu
                  </button>
                </div>
              </form>

              <div className="divide-y divide-slate-200 dark:divide-slate-800 max-h-[420px] overflow-y-auto">
                {draftRules.map((dr) => {
                  const liveMatch = rules.find((r) => r.id === dr.id)
                  const isNew = !liveMatch
                  const isChanged =
                    Boolean(liveMatch) &&
                    (liveMatch!.action !== dr.action ||
                      liveMatch!.riskLevel !== dr.riskLevel ||
                      (liveMatch!.matchCondition ?? 'always') !== (dr.matchCondition ?? 'always'))

                  return (
                    <div key={dr.id} className="px-5 py-3 flex flex-wrap items-center justify-between gap-3 text-xs">
                      <div className="min-w-0 flex-1 space-y-0.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono font-semibold text-slate-900 dark:text-slate-100">{dr.toolPattern}</span>
                          <span className="text-slate-400">·</span>
                          <span className="font-mono text-slate-500 dark:text-slate-400">
                            warunek: {dr.matchCondition ?? 'always'}
                          </span>
                          {isNew && (
                            <>
                              <span className="text-slate-400">·</span>
                              <span className="font-medium text-blue-600 dark:text-blue-400">nowa w drafcie</span>
                            </>
                          )}
                          {isChanged && (
                            <>
                              <span className="text-slate-400">·</span>
                              <span className="font-medium text-amber-600 dark:text-amber-400">
                                zmieniono z {liveMatch?.action}
                              </span>
                            </>
                          )}
                        </div>
                        <p className="text-slate-600 dark:text-slate-400 truncate">{dr.description}</p>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <select
                          aria-label={`Poziom ryzyka w drafcie dla ${dr.id}`}
                          value={dr.riskLevel}
                          onChange={(e) => updateDraftRule(dr.id, { riskLevel: e.target.value as RiskLevel })}
                          className="px-2 py-1 text-xs font-mono rounded bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
                        >
                          <option value="low">low</option>
                          <option value="medium">medium</option>
                          <option value="high">high</option>
                        </select>
                        <select
                          aria-label={`Akcja w drafcie dla ${dr.id}`}
                          value={dr.action}
                          onChange={(e) => updateDraftRule(dr.id, { action: e.target.value as PolicyAction })}
                          className="px-2.5 py-1 text-xs font-mono rounded bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
                        >
                          <option value="allow">allow</option>
                          <option value="require_approval">require_approval</option>
                          <option value="deny">deny</option>
                        </select>
                        {isNew && (
                          <button
                            type="button"
                            onClick={() => handleRemoveDraftRule(dr.id)}
                            aria-label={`Usuń regułę ${dr.id}`}
                            className="p-1 text-slate-400 hover:text-red-600 dark:hover:text-red-400 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  )
                })}
              </div>
            </section>

            {/* Test Scenarios List & Builder */}
            <section className="lg:col-span-5 bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
              <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800">
                <h2 className="text-sm font-semibold">2. Scenariusze wywołań narzędzi ({scenarios.length})</h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Zestaw wywołań sprawdzanych równolegle względem polityki na żywo oraz draftu
                </p>
              </div>

              <form onSubmit={handleAddScenario} className="p-4 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#0B0F17]/60 space-y-2.5">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <input
                    type="text"
                    aria-label="Etykieta scenariusza"
                    value={newScenarioLabel}
                    onChange={(e) => setNewScenarioLabel(e.target.value)}
                    placeholder="Nazwa scenariusza (opcjonalnie)"
                    className="px-2.5 py-1.5 text-xs rounded-md bg-white dark:bg-[#111827] border border-slate-300 dark:border-slate-700"
                  />
                  <input
                    type="text"
                    aria-label="Nazwa narzędzia MCP"
                    value={newScenarioTool}
                    onChange={(e) => setNewScenarioTool(e.target.value)}
                    placeholder="Narzędzie, np. db_execute"
                    className="px-2.5 py-1.5 text-xs font-mono rounded-md bg-white dark:bg-[#111827] border border-slate-300 dark:border-slate-700"
                  />
                </div>
                <textarea
                  rows={2}
                  aria-label="Argumenty JSON scenariusza"
                  value={newScenarioArgs}
                  onChange={(e) => setNewScenarioArgs(e.target.value)}
                  className="w-full px-2.5 py-1.5 text-xs font-mono rounded-md bg-white dark:bg-[#111827] border border-slate-300 dark:border-slate-700"
                />
                <div className="flex justify-between items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setScenarios(DEFAULT_SCENARIOS)}
                    className="text-xs text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 underline cursor-pointer"
                  >
                    Przywróć domyślne scenariusze
                  </button>
                  <button
                    type="submit"
                    className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#111827] hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" /> Dodaj scenariusz
                  </button>
                </div>
              </form>

              <div className="divide-y divide-slate-200 dark:divide-slate-800 max-h-[340px] overflow-y-auto">
                {scenarios.map((sc) => (
                  <div key={sc.id} className="px-4 py-3 flex items-start justify-between gap-2 text-xs">
                    <div className="min-w-0 space-y-1">
                      <p className="font-medium text-slate-900 dark:text-slate-100">{sc.label}</p>
                      <p className="font-mono text-[11px] text-slate-500 dark:text-slate-400 break-all">
                        {sc.tool}({sc.argsJson})
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setScenarios((prev) => prev.filter((x) => x.id !== sc.id))}
                      aria-label={`Usuń scenariusz ${sc.label}`}
                      className="p-1 text-slate-400 hover:text-red-600 dark:hover:text-red-400 shrink-0 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            </section>
          </div>

          {/* Simulation Outcomes & Historical Backtest */}
          {simResult && (
            <div className="space-y-6">
              <section className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
                <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-semibold">Porównanie decyzji: Polityka na żywo vs Symulacja What-If</h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums mt-0.5">
                      Wykonano: {formatTimestamp(simResult.simulatedAt)} · Zmienione werdykty scenariuszy:{' '}
                      {simResult.scenarioOutcomes.filter((o) => o.changed).length}/{simResult.scenarioOutcomes.length}
                    </p>
                  </div>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                        <th className="py-3 px-5 font-medium">Scenariusz i narzędzie</th>
                        <th className="py-3 px-4 font-medium">Cel i skrót parametrów</th>
                        <th className="py-3 px-4 font-medium">Aktualnie (Live)</th>
                        <th className="py-3 px-4 font-medium">Po zmianie (What-If)</th>
                        <th className="py-3 px-5 font-medium text-right">Status zmiany</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                      {simResult.scenarioOutcomes.map((out) => (
                        <tr
                          key={out.index}
                          className={
                            out.changed
                              ? 'bg-amber-50/50 dark:bg-amber-950/20'
                              : 'hover:bg-slate-50 dark:hover:bg-slate-800/30'
                          }
                        >
                          <td className="py-3 px-5">
                            <p className="font-medium text-slate-900 dark:text-slate-100">{out.label}</p>
                            <p className="font-mono text-[11px] text-slate-500 dark:text-slate-400">{out.tool}</p>
                          </td>
                          <td className="py-3 px-4 font-mono text-[11px] text-slate-600 dark:text-slate-400 max-w-xs break-all">
                            {out.target} · sha256:{out.paramsHash.slice(0, 10)}
                          </td>
                          <td className="py-3 px-4 font-mono">
                            <span className="font-semibold">{out.live.action}</span>
                            <span className="block text-[11px] text-slate-500 dark:text-slate-400">
                              {out.live.ruleId} ({out.live.riskLevel})
                            </span>
                          </td>
                          <td className="py-3 px-4 font-mono">
                            <span
                              className={`font-semibold ${
                                out.hypothetical.action === 'deny'
                                  ? 'text-red-600 dark:text-red-400'
                                  : out.hypothetical.action === 'require_approval'
                                    ? 'text-amber-600 dark:text-amber-400'
                                    : 'text-emerald-600 dark:text-emerald-400'
                              }`}
                            >
                              {out.hypothetical.action}
                            </span>
                            <span className="block text-[11px] text-slate-500 dark:text-slate-400">
                              {out.hypothetical.ruleId} ({out.hypothetical.riskLevel})
                            </span>
                          </td>
                          <td className="py-3 px-5 text-right font-mono">
                            {out.changed ? (
                              <span className="font-semibold text-amber-600 dark:text-amber-400">
                                ZMIANA: {out.live.action} → {out.hypothetical.action}
                              </span>
                            ) : (
                              <span className="text-slate-500 dark:text-slate-400">bez zmian</span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>

              {/* Historical Trace Backtest */}
              <section className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-semibold">Backtest na historycznych śladach wykonania MCP</h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Sprawdza, jak proponowane reguły wpłynęłyby na rzeczywiste wywołania narzędzi zarejestrowane wcześniej w środowisku Dojo
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 text-xs font-mono tabular-nums">
                  <div className="p-3 rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800">
                    <p className="text-slate-500 dark:text-slate-400">Ocenione ślady</p>
                    <p className="text-lg font-semibold mt-1">{simResult.historicalBacktest.evaluatedCalls}</p>
                  </div>
                  <div className="p-3 rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800">
                    <p className="text-slate-500 dark:text-slate-400">Zmienione decyzje</p>
                    <p className="text-lg font-semibold mt-1 text-amber-600 dark:text-amber-400">
                      {simResult.historicalBacktest.changedCallsCount}
                    </p>
                  </div>
                  <div className="p-3 rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800">
                    <p className="text-slate-500 dark:text-slate-400">Nowo zablokowane</p>
                    <p className="text-lg font-semibold mt-1 text-red-600 dark:text-red-400">
                      {simResult.historicalBacktest.newlyBlockedCount}
                    </p>
                  </div>
                  <div className="p-3 rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800">
                    <p className="text-slate-500 dark:text-slate-400">Nowe bramki zgód</p>
                    <p className="text-lg font-semibold mt-1 text-blue-600 dark:text-blue-400">
                      {simResult.historicalBacktest.newlyRequiringApprovalCount}
                    </p>
                  </div>
                  <div className="p-3 rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800">
                    <p className="text-slate-500 dark:text-slate-400">Nowo odblokowane</p>
                    <p className="text-lg font-semibold mt-1 text-emerald-600 dark:text-emerald-400">
                      {simResult.historicalBacktest.newlyAllowedCount}
                    </p>
                  </div>
                </div>

                {simResult.historicalBacktest.sampleChanges.length > 0 && (
                  <div className="overflow-x-auto pt-2">
                    <table className="w-full text-left border-collapse text-xs font-mono tabular-nums">
                      <thead>
                        <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                          <th className="py-2 pr-4">Ślad / Sesja</th>
                          <th className="py-2 px-4">Narzędzie i cel</th>
                          <th className="py-2 px-4">Zmiana werdyktu</th>
                          <th className="py-2 pl-4 text-right">Dopasowana reguła</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                        {simResult.historicalBacktest.sampleChanges.map((ch) => (
                          <tr key={ch.traceId}>
                            <td className="py-2 pr-4 text-slate-500 dark:text-slate-400">
                              {ch.traceId} · {ch.sessionId}
                            </td>
                            <td className="py-2 px-4 break-all max-w-xs">
                              {ch.tool} ({ch.target})
                            </td>
                            <td className="py-2 px-4 text-amber-600 dark:text-amber-400">
                              {ch.liveAction} → {ch.hypotheticalAction}
                            </td>
                            <td className="py-2 pl-4 text-right text-slate-500 dark:text-slate-400">
                              {ch.matchedRuleId}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>
            </div>
          )}
        </div>
      ) : (
        <>
          {/* Master-Detail Approvals Queue */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            <section className="lg:col-span-6 bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
              <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-sm font-semibold">Kolejka wniosków o zatwierdzenie</h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Zgoda wiąże skrót SHA-256 argumentów, narzędzie, sesję oraz czas ważności
                  </p>
                </div>
                <div className="flex gap-1">
                  {(['all', 'pending', 'approved', 'rejected', 'expired'] as const).map((st) => (
                    <button
                      key={st}
                      type="button"
                      onClick={() => setStatusFilter(st)}
                      className={`px-2 py-1 text-xs rounded-md cursor-pointer ${
                        statusFilter === st
                          ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900 font-medium'
                          : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
                      }`}
                    >
                      {st}
                    </button>
                  ))}
                </div>
              </div>

              {loading ? (
                <div className="p-5 space-y-2">
                  {[1, 2].map((n) => (
                    <div key={n} className="h-14 rounded bg-slate-100 dark:bg-slate-800 animate-pulse" />
                  ))}
                </div>
              ) : filteredApprovals.length === 0 ? (
                <div className="p-6 text-xs text-slate-500 dark:text-slate-400">
                  Brak wniosków o zatwierdzenie dla wybranego filtra ({statusFilter}). Gdy agent spróbuje wywołać operację objętą regułą <code className="font-mono">require_approval</code>, wniosek pojawi się w tym miejscu.
                </div>
              ) : (
                <div className="divide-y divide-slate-200 dark:divide-slate-800 max-h-[420px] overflow-y-auto">
                  {filteredApprovals.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setSelectedId(item.id)}
                      className={`w-full px-5 py-3.5 text-left transition-colors cursor-pointer ${
                        selectedId === item.id ? 'bg-blue-50/70 dark:bg-blue-950/30' : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold font-mono">{item.tool}</span>
                        <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
                          stan: {item.status} · ryzyko: {item.riskLevel}
                        </span>
                      </div>
                      <p className="text-xs text-slate-600 dark:text-slate-300 truncate mt-1">Cel: {item.target}</p>
                      <p className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400 mt-0.5">
                        {item.id} · hash: {item.paramsHash.slice(0, 12)} · agent: {item.agent}
                      </p>
                    </button>
                  ))}
                </div>
              )}
            </section>

            {/* Selected Approval Inspector */}
            <section className="lg:col-span-6 bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg p-5">
              {!selectedApproval ? (
                <p className="text-sm text-slate-500 dark:text-slate-400">
                  Wybierz wniosek z listy, aby sprawdzić dokładne parametry wywołania, skrót kryptograficzny i podjąć decyzję.
                </p>
              ) : (
                <div className="space-y-4">
                  <div className="pb-3 border-b border-slate-200 dark:border-slate-800">
                    <h3 className="text-sm font-semibold font-mono">{selectedApproval.tool}</h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                      ID: <span className="font-mono">{selectedApproval.id}</span> · Sesja: <span className="font-mono">{selectedApproval.sessionId}</span> · Stan: <strong>{selectedApproval.status}</strong>
                    </p>
                  </div>

                  <div className="space-y-2 text-xs">
                    <p>
                      <span className="text-slate-500 dark:text-slate-400">Powód zatrzymania: </span>
                      <span>{selectedApproval.reason}</span>
                    </p>
                    <p>
                      <span className="text-slate-500 dark:text-slate-400">Skrót parametrów (SHA-256): </span>
                      <span className="font-mono break-all">{selectedApproval.paramsHash}</span>
                    </p>
                    <p className="font-mono tabular-nums text-slate-500 dark:text-slate-400">
                      Utworzono: {formatTimestamp(selectedApproval.createdAt)} · Wygasa: {formatTimestamp(selectedApproval.expiresAt)}
                    </p>
                  </div>

                  <div>
                    <p className="text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                      Dokładne argumenty wywołania (zmiana któregokolwiek unieważnia zgodę):
                    </p>
                    <pre className="p-3 rounded-md bg-slate-900 text-slate-100 text-xs font-mono overflow-x-auto whitespace-pre-wrap break-all">
                      {selectedApproval.argsSummary}
                    </pre>
                  </div>

                  {selectedApproval.status === 'pending' ? (
                    <div className="space-y-3 pt-2 border-t border-slate-200 dark:border-slate-800">
                      <div>
                        <label htmlFor="approval-note" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                          Notatka operatora (opcjonalnie przekazywana do agenta przy odrzuceniu)
                        </label>
                        <input
                          id="approval-note"
                          type="text"
                          value={decisionNote}
                          onChange={(e) => setDecisionNote(e.target.value)}
                          placeholder="Np. zawęź polecenie do katalogu testowego…"
                          className="w-full px-3 py-2 text-xs rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
                        />
                      </div>
                      <div className="flex items-center gap-3">
                        <button
                          type="button"
                          disabled={busyId === selectedApproval.id}
                          onClick={() => handleDecide(selectedApproval.id, 'approved')}
                          className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-md bg-emerald-600 hover:bg-emerald-500 text-white disabled:opacity-50 cursor-pointer"
                        >
                          <CheckCircle2 className="w-4 h-4" /> Zatwierdź jednorazowo
                        </button>
                        <button
                          type="button"
                          disabled={busyId === selectedApproval.id}
                          onClick={() => handleDecide(selectedApproval.id, 'rejected')}
                          className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-md bg-red-600 hover:bg-red-500 text-white disabled:opacity-50 cursor-pointer"
                        >
                          <XCircle className="w-4 h-4" /> Odrzuć operację
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="pt-2 border-t border-slate-200 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400">
                      Decyzja: <strong>{selectedApproval.status}</strong>
                      {selectedApproval.decidedBy ? ` przez ${selectedApproval.decidedBy}` : ''}
                      {selectedApproval.decidedAt ? ` (${formatTimestamp(selectedApproval.decidedAt)})` : ''}
                      {selectedApproval.consumedAt ? ` · Skonsumowano: ${formatTimestamp(selectedApproval.consumedAt)}` : ''}
                      {selectedApproval.decisionNote ? ` · Notatka: ${selectedApproval.decisionNote}` : ''}
                    </div>
                  )}
                </div>
              )}
            </section>
          </div>

          {/* Security Policies Table */}
          <section className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Shield className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                <div>
                  <h2 className="text-sm font-semibold">Aktywne reguły polityki wykonywania narzędzi</h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Niezależny strażnik wykonawczy egzekwuje poniższe reguły przed uruchomieniem każdego narzędzia przez model
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setViewMode('simulator')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <FlaskConical className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                Przetestuj zmiany w symulatorze What-If
              </button>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                    <th className="py-3 px-5 font-medium">Wzorzec narzędzi</th>
                    <th className="py-3 px-4 font-medium">Poziom ryzyka</th>
                    <th className="py-3 px-4 font-medium">Opis reguły</th>
                    <th className="py-3 px-5 font-medium text-right">Tryb egzekwowania</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                  {rules.map((rule) => (
                    <tr key={rule.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/30">
                      <td className="py-3 px-5 font-mono break-all max-w-xs">{rule.toolPattern}</td>
                      <td className="py-3 px-4 font-mono">{rule.riskLevel}</td>
                      <td className="py-3 px-4 text-slate-600 dark:text-slate-300">{rule.description}</td>
                      <td className="py-3 px-5 text-right">
                        <select
                          aria-label={`Tryb egzekwowania dla ${rule.id}`}
                          value={rule.action}
                          disabled={busyId === rule.id}
                          onChange={(e) => handleRuleActionChange(rule, e.target.value as PolicyAction)}
                          className="px-2.5 py-1.5 text-xs font-mono rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
                        >
                          <option value="allow">allow (bezpośrednio)</option>
                          <option value="require_approval">require_approval (bramka zgody)</option>
                          <option value="deny">deny (zablokuj)</option>
                        </select>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </>
      )}
    </div>
  )
}

