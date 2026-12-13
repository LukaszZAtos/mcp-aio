import {
  AlertTriangle,
  CheckCircle2,
  FlaskConical,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  Shield,
  ShieldAlert,
  Sparkles,
  Trash2,
  UploadCloud,
  Wrench,
  XCircle,
} from 'lucide-react'
import { type FormEvent, useCallback, useEffect, useMemo, useState } from 'react'

import { AgentBehaviorAuditPanel } from '../components/AgentBehaviorAuditPanel'
import { apiRequest, formatTimestamp } from '../lib/api'
import type {
  ApprovalRequestRecord,
  ComplianceAuditorReport,
  ComplianceFinding,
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
  const [viewMode, setViewMode] = useState<'live' | 'simulator' | 'compliance' | 'behavior_audit'>('live')
  const [rules, setRules] = useState<ToolPolicyRule[]>([])
  const [approvals, setApprovals] = useState<ApprovalRequestRecord[]>([])
  const [complianceReport, setComplianceReport] = useState<ComplianceAuditorReport | null>(null)
  const [complianceCategoryFilter, setComplianceCategoryFilter] = useState<
    'all' | 'security_misconfiguration' | 'outdated_api_pattern' | 'remediated'
  >('all')
  const [selectedFindingId, setSelectedFindingId] = useState<string | null>(null)
  const [scanningCompliance, setScanningCompliance] = useState(false)
  const [remediatingId, setRemediatingId] = useState<string | null>(null)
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
      const [res, compRes] = await Promise.all([
        apiRequest<{ rules?: ToolPolicyRule[]; approvals?: ApprovalRequestRecord[] } | null>('/api/policies'),
        apiRequest<ComplianceAuditorReport | null>('/api/dojo/compliance-auditor').catch(() => null),
      ])
      if (!res || typeof res !== 'object' || !Array.isArray(res.rules) || !Array.isArray(res.approvals)) {
        throw new Error('Otrzymano niepełną odpowiedź z endpointu polityk bezpieczeństwa.')
      }
      setRules(res.rules)
      setApprovals(res.approvals)
      if (compRes && Array.isArray(compRes.findings)) {
        setComplianceReport(compRes)
        setSelectedFindingId((prev) => prev ?? compRes.findings.find((f) => f.status === 'open')?.id ?? compRes.findings[0]?.id ?? null)
      }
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

  async function handleRunComplianceScan() {
    setScanningCompliance(true)
    setError(null)
    setFeedback(null)
    try {
      const report = await apiRequest<ComplianceAuditorReport>('/api/dojo/compliance-auditor/scan', {
        method: 'POST',
        body: { trigger: 'manual_scan' },
      })
      setComplianceReport(report)
      await loadData()
      setFeedback(
        `Zakończono skanowanie Auto-Compliance Auditor w Dojo: przeanalizowano ${report.scannedConfigsCount} konfiguracji, wykryto ${report.totalOpenCount} aktywnych naruszeń (wynik zgodności: ${report.complianceScorePct}%).`,
      )
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Nie udało się uruchomić skanu Auto-Compliance Auditor.')
    } finally {
      setScanningCompliance(false)
    }
  }

  async function handleRemediateFinding(finding: ComplianceFinding) {
    setRemediatingId(finding.id)
    setError(null)
    setFeedback(null)
    try {
      const res = await apiRequest<{
        remediatedFinding: ComplianceFinding
        updatedPolicyRuleId: string | null
        report: ComplianceAuditorReport
      }>(`/api/dojo/compliance-auditor/findings/${encodeURIComponent(finding.id)}/remediate`, {
        method: 'POST',
        body: {},
      })
      setComplianceReport(res.report)
      await loadData()
      setFeedback(
        `Naprawiono naruszenie "${finding.title}"${
          res.updatedPolicyRuleId ? ` (zabezpieczono regułę ${res.updatedPolicyRuleId})` : ''
        }. Aktualny wynik zgodności Dojo: ${res.report.complianceScorePct}%.`,
      )
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Nie udało się wykonać auto-remediacji.')
    } finally {
      setRemediatingId(null)
    }
  }

  async function handleToggleComplianceDaemon(enabled: boolean) {
    try {
      const report = await apiRequest<ComplianceAuditorReport>('/api/dojo/compliance-auditor/config', {
        method: 'PATCH',
        body: { enabled },
      })
      setComplianceReport(report)
      setFeedback(
        enabled
          ? 'Włączono cykliczny proces tła Auto-Compliance Auditor w środowisku Dojo.'
          : 'Wstrzymano automatyczne skanowanie w tle Auto-Compliance Auditor.',
      )
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Nie udało się zmienić konfiguracji procesu tła.')
    }
  }

  const openFindingsByRuleId = useMemo(() => {
    const map = new Map<string, ComplianceFinding[]>()
    for (const f of complianceReport?.findings ?? []) {
      if (f.status !== 'open' || !f.relatedPolicyRuleId) continue
      const list = map.get(f.relatedPolicyRuleId) ?? []
      list.push(f)
      map.set(f.relatedPolicyRuleId, list)
    }
    return map
  }, [complianceReport])

  const filteredComplianceFindings = useMemo(() => {
    const all = complianceReport?.findings ?? []
    return all.filter((f) => {
      if (complianceCategoryFilter === 'remediated') return f.status === 'remediated'
      if (complianceCategoryFilter === 'security_misconfiguration') {
        return f.status === 'open' && f.category === 'security_misconfiguration'
      }
      if (complianceCategoryFilter === 'outdated_api_pattern') {
        return f.status === 'open' && f.category === 'outdated_api_pattern'
      }
      return true
    })
  }, [complianceReport, complianceCategoryFilter])

  const selectedFinding = useMemo(() => {
    return (
      filteredComplianceFindings.find((f) => f.id === selectedFindingId) ??
      filteredComplianceFindings[0] ??
      null
    )
  }, [filteredComplianceFindings, selectedFindingId])

  const pendingCount = approvals.filter((a) => a.status === 'pending').length
  const openComplianceCount = complianceReport?.totalOpenCount ?? 0

  return (
    <div className="space-y-6">
      {/* Mode Switch Bar */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="inline-flex flex-wrap p-1 rounded-lg bg-raised/70 border border-line">
          <button
            type="button"
            onClick={() => setViewMode('live')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              viewMode === 'live'
                ? 'bg-surface text-ink shadow-xs'
                : 'text-ink hover:text-ink'
            }`}
          >
            <Shield className="w-3.5 h-3.5" />
            Kolejka Zgód i Reguły Aktywne ({pendingCount})
          </button>
          <button
            type="button"
            onClick={() => setViewMode('compliance')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              viewMode === 'compliance'
                ? 'bg-surface text-ink shadow-xs'
                : 'text-ink hover:text-ink'
            }`}
          >
            <ShieldAlert className={`w-3.5 h-3.5 ${openComplianceCount > 0 ? 'text-warn' : 'text-ok'}`} />
            Auto-Compliance Auditor Dojo ({openComplianceCount})
          </button>
          <button
            type="button"
            onClick={() => setViewMode('simulator')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              viewMode === 'simulator'
                ? 'bg-surface text-ink shadow-xs'
                : 'text-ink hover:text-ink'
            }`}
          >
            <FlaskConical className="w-3.5 h-3.5" />
            Symulator Reguł (What-If)
          </button>
          <button
            type="button"
            onClick={() => setViewMode('behavior_audit')}
            data-testid="tab-behavior-audit"
            className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              viewMode === 'behavior_audit'
                ? 'bg-surface text-ink shadow-xs'
                : 'text-ink hover:text-ink'
            }`}
          >
            <Sparkles className="w-3.5 h-3.5 text-accent" />
            Agent Behavior Audit (Prompty i Uprawnienia)
          </button>
        </div>

        {viewMode === 'simulator' && (
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleResetDraft}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-line hover:bg-raised whitespace-nowrap shrink-0 cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Resetuj draft
            </button>
            <button
              type="button"
              disabled={simRunning}
              onClick={() => void handleRunSimulation()}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-md bg-accent hover:bg-accent text-on-accent disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Play className="w-3.5 h-3.5" />
              {simRunning ? 'Symulacja…' : 'Uruchom symulację What-If'}
            </button>
            {modifiedDraftRules.length > 0 && (
              <button
                type="button"
                disabled={promotingDraft}
                onClick={() => void handlePromoteDraftRules()}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-md bg-ok hover:bg-ok text-on-accent disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <UploadCloud className="w-3.5 h-3.5" />
                {promotingDraft ? 'Wdrażanie…' : `Wdróż zmiany na żywo (${modifiedDraftRules.length})`}
              </button>
            )}
          </div>
        )}
      </div>

      {error && (
        <div role="alert" className="p-3.5 rounded-lg bg-danger-soft border border-danger-soft text-xs text-danger flex items-center justify-between gap-3">
          <span>{error}</span>
          <button
            type="button"
            onClick={() => {
              setError(null)
              setLoading(true)
              void loadData()
            }}
            className="px-2.5 py-1 rounded border border-danger hover:bg-danger-soft whitespace-nowrap shrink-0 cursor-pointer"
          >
            Ponów
          </button>
        </div>
      )}

      {feedback && (
        <div className="p-3.5 rounded-lg bg-ok-soft border border-ok-soft text-xs text-ok flex items-center justify-between gap-3">
          <span>{feedback}</span>
          <button type="button" onClick={() => setFeedback(null)} className="underline shrink-0 cursor-pointer">
            Ukryj
          </button>
        </div>
      )}

      {viewMode === 'behavior_audit' ? (
        <AgentBehaviorAuditPanel
          refreshSignal={refreshSignal}
          onAuditUpdated={() => void loadData()}
        />
      ) : viewMode === 'simulator' ? (
        <div className="space-y-6">
          {/* Sandbox Notice Banner */}
          <div className="bg-surface border border-line rounded-lg p-4 flex flex-wrap items-center justify-between gap-3 text-xs">
            <div className="space-y-0.5">
              <p className="font-semibold text-ink">
                Piaskownica symulacyjna polityk bezpieczeństwa (tryb bez skutków ubocznych)
              </p>
              <p className="text-ink">
                Edytuj hipotetyczne reguły poniżej, przetestuj wywołania narzędzi oraz wykonaj backtest na historycznych śladach MCP przed publikacją dla aktywnych agentów.
              </p>
            </div>
            <span className="font-mono tabular-nums text-muted-ink">
              Reguły w drafcie: {draftRules.length} · Zmodyfikowane: {modifiedDraftRules.length} · Scenariusze: {scenarios.length}
            </span>
          </div>

          {/* Two-Column Workbench: Draft Rules (Left) & Scenarios Builder (Right) */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* Hypothetical Rules Editor */}
            <section className="lg:col-span-7 bg-surface border border-line rounded-lg overflow-hidden">
              <div className="px-5 py-4 border-b border-line">
                <h2 className="text-sm font-semibold">1. Hipotetyczny zestaw reguł (Draft What-If)</h2>
                <p className="text-xs text-muted-ink mt-0.5">
                  Zmień tryb egzekwowania istniejących reguł lub dodaj nową regułę testową (np. blokadę wzorca <code className="font-mono">db_*</code>)
                </p>
              </div>

              <form onSubmit={handleAddDraftRule} className="p-4 border-b border-line bg-raised/70 space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label htmlFor="sim-pattern" className="block text-[11px] font-medium text-ink mb-1">
                      Wzorzec narzędzia (glob)
                    </label>
                    <input
                      id="sim-pattern"
                      type="text"
                      value={newRulePattern}
                      onChange={(e) => setNewRulePattern(e.target.value)}
                      placeholder="np. db_execute lub browser_*"
                      className="w-full px-2.5 py-1.5 text-xs font-mono rounded-md bg-surface border border-line"
                    />
                  </div>
                  <div>
                    <label htmlFor="sim-condition" className="block text-[11px] font-medium text-ink mb-1">
                      Warunek dopasowania
                    </label>
                    <select
                      id="sim-condition"
                      value={newRuleCondition}
                      onChange={(e) => setNewRuleCondition(e.target.value as typeof newRuleCondition)}
                      className="w-full px-2.5 py-1.5 text-xs font-mono rounded-md bg-surface border border-line"
                    >
                      <option value="always">always</option>
                      <option value="http_mutating">http_mutating</option>
                      <option value="workspace_write">workspace_write</option>
                      <option value="git_mutating">git_mutating</option>
                    </select>
                  </div>
                  <div>
                    <label htmlFor="sim-action" className="block text-[11px] font-medium text-ink mb-1">
                      Hipotetyczna akcja i ryzyko
                    </label>
                    <div className="flex gap-1.5">
                      <select
                        id="sim-action"
                        value={newRuleAction}
                        onChange={(e) => setNewRuleAction(e.target.value as PolicyAction)}
                        className="flex-1 px-2 py-1.5 text-xs font-mono rounded-md bg-surface border border-line"
                      >
                        <option value="allow">allow</option>
                        <option value="require_approval">require_approval</option>
                        <option value="deny">deny</option>
                      </select>
                      <select
                        aria-label="Poziom ryzyka nowej reguły"
                        value={newRuleRisk}
                        onChange={(e) => setNewRuleRisk(e.target.value as RiskLevel)}
                        className="w-24 px-2 py-1.5 text-xs font-mono rounded-md bg-surface border border-line"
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
                    className="flex-1 min-w-[200px] px-2.5 py-1.5 text-xs rounded-md bg-surface border border-line"
                  />
                  <button
                    type="submit"
                    className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium rounded-md border border-line bg-surface hover:bg-raised whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" /> Dodaj regułę do draftu
                  </button>
                </div>
              </form>

              <div className="divide-y divide-line max-h-[420px] overflow-y-auto">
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
                          <span className="font-mono font-semibold text-ink">{dr.toolPattern}</span>
                          <span className="text-muted-ink">·</span>
                          <span className="font-mono text-muted-ink">
                            warunek: {dr.matchCondition ?? 'always'}
                          </span>
                          {isNew && (
                            <>
                              <span className="text-muted-ink">·</span>
                              <span className="font-medium text-accent">nowa w drafcie</span>
                            </>
                          )}
                          {isChanged && (
                            <>
                              <span className="text-muted-ink">·</span>
                              <span className="font-medium text-warn">
                                zmieniono z {liveMatch?.action}
                              </span>
                            </>
                          )}
                        </div>
                        <p className="text-ink truncate">{dr.description}</p>
                      </div>

                      <div className="flex min-w-0 flex-wrap items-center gap-2">
                        <select
                          aria-label={`Poziom ryzyka w drafcie dla ${dr.id}`}
                          value={dr.riskLevel}
                          onChange={(e) => updateDraftRule(dr.id, { riskLevel: e.target.value as RiskLevel })}
                          className="px-2 py-1 text-xs font-mono rounded bg-raised border border-line"
                        >
                          <option value="low">low</option>
                          <option value="medium">medium</option>
                          <option value="high">high</option>
                        </select>
                        <select
                          aria-label={`Akcja w drafcie dla ${dr.id}`}
                          value={dr.action}
                          onChange={(e) => updateDraftRule(dr.id, { action: e.target.value as PolicyAction })}
                          className="px-2.5 py-1 text-xs font-mono rounded bg-raised border border-line"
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
                            className="p-1 text-muted-ink hover:text-danger cursor-pointer"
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
            <section className="lg:col-span-5 bg-surface border border-line rounded-lg overflow-hidden">
              <div className="px-5 py-4 border-b border-line">
                <h2 className="text-sm font-semibold">2. Scenariusze wywołań narzędzi ({scenarios.length})</h2>
                <p className="text-xs text-muted-ink mt-0.5">
                  Zestaw wywołań sprawdzanych równolegle względem polityki na żywo oraz draftu
                </p>
              </div>

              <form onSubmit={handleAddScenario} className="p-4 border-b border-line bg-raised/70 space-y-2.5">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <input
                    type="text"
                    aria-label="Etykieta scenariusza"
                    value={newScenarioLabel}
                    onChange={(e) => setNewScenarioLabel(e.target.value)}
                    placeholder="Nazwa scenariusza (opcjonalnie)"
                    className="px-2.5 py-1.5 text-xs rounded-md bg-surface border border-line"
                  />
                  <input
                    type="text"
                    aria-label="Nazwa narzędzia MCP"
                    value={newScenarioTool}
                    onChange={(e) => setNewScenarioTool(e.target.value)}
                    placeholder="Narzędzie, np. db_execute"
                    className="px-2.5 py-1.5 text-xs font-mono rounded-md bg-surface border border-line"
                  />
                </div>
                <textarea
                  rows={2}
                  aria-label="Argumenty JSON scenariusza"
                  value={newScenarioArgs}
                  onChange={(e) => setNewScenarioArgs(e.target.value)}
                  className="w-full px-2.5 py-1.5 text-xs font-mono rounded-md bg-surface border border-line"
                />
                <div className="flex justify-between items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setScenarios(DEFAULT_SCENARIOS)}
                    className="text-xs text-muted-ink hover:text-ink underline cursor-pointer"
                  >
                    Przywróć domyślne scenariusze
                  </button>
                  <button
                    type="submit"
                    className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium rounded-md border border-line bg-surface hover:bg-raised cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" /> Dodaj scenariusz
                  </button>
                </div>
              </form>

              <div className="divide-y divide-line max-h-[340px] overflow-y-auto">
                {scenarios.map((sc) => (
                  <div key={sc.id} className="px-4 py-3 flex items-start justify-between gap-2 text-xs">
                    <div className="min-w-0 space-y-1">
                      <p className="font-medium text-ink">{sc.label}</p>
                      <p className="font-mono text-[11px] text-muted-ink break-all">
                        {sc.tool}({sc.argsJson})
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setScenarios((prev) => prev.filter((x) => x.id !== sc.id))}
                      aria-label={`Usuń scenariusz ${sc.label}`}
                      className="p-1 text-muted-ink hover:text-danger shrink-0 cursor-pointer"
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
              <section className="bg-surface border border-line rounded-lg overflow-hidden">
                <div className="px-5 py-4 border-b border-line flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-semibold">Porównanie decyzji: Polityka na żywo vs Symulacja What-If</h3>
                    <p className="text-xs text-muted-ink font-mono tabular-nums mt-0.5">
                      Wykonano: {formatTimestamp(simResult.simulatedAt)} · Zmienione werdykty scenariuszy:{' '}
                      {simResult.scenarioOutcomes.filter((o) => o.changed).length}/{simResult.scenarioOutcomes.length}
                    </p>
                  </div>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-line text-muted-ink">
                        <th className="py-3 px-5 font-medium">Scenariusz i narzędzie</th>
                        <th className="py-3 px-4 font-medium">Cel i skrót parametrów</th>
                        <th className="py-3 px-4 font-medium">Aktualnie (Live)</th>
                        <th className="py-3 px-4 font-medium">Po zmianie (What-If)</th>
                        <th className="py-3 px-5 font-medium text-right">Status zmiany</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-line">
                      {simResult.scenarioOutcomes.map((out) => (
                        <tr
                          key={out.index}
                          className={
                            out.changed
                              ? 'bg-warn-soft/50'
                              : 'hover:bg-raised'
                          }
                        >
                          <td className="py-3 px-5">
                            <p className="font-medium text-ink">{out.label}</p>
                            <p className="font-mono text-[11px] text-muted-ink">{out.tool}</p>
                          </td>
                          <td className="py-3 px-4 font-mono text-[11px] text-ink max-w-xs break-all">
                            {out.target} · sha256:{out.paramsHash.slice(0, 10)}
                          </td>
                          <td className="py-3 px-4 font-mono">
                            <span className="font-semibold">{out.live.action}</span>
                            <span className="block text-[11px] text-muted-ink">
                              {out.live.ruleId} ({out.live.riskLevel})
                            </span>
                          </td>
                          <td className="py-3 px-4 font-mono">
                            <span
                              className={`font-semibold ${
                                out.hypothetical.action === 'deny'
                                  ? 'text-danger'
                                  : out.hypothetical.action === 'require_approval'
                                    ? 'text-warn'
                                    : 'text-ok'
                              }`}
                            >
                              {out.hypothetical.action}
                            </span>
                            <span className="block text-[11px] text-muted-ink">
                              {out.hypothetical.ruleId} ({out.hypothetical.riskLevel})
                            </span>
                          </td>
                          <td className="py-3 px-5 text-right font-mono">
                            {out.changed ? (
                              <span className="font-semibold text-warn">
                                ZMIANA: {out.live.action} → {out.hypothetical.action}
                              </span>
                            ) : (
                              <span className="text-muted-ink">bez zmian</span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>

              {/* Historical Trace Backtest */}
              <section className="bg-surface border border-line rounded-lg p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-semibold">Backtest na historycznych śladach wykonania MCP</h3>
                    <p className="text-xs text-muted-ink">
                      Sprawdza, jak proponowane reguły wpłynęłyby na rzeczywiste wywołania narzędzi zarejestrowane wcześniej w środowisku Dojo
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 text-xs font-mono tabular-nums">
                  <div className="p-3 rounded-md bg-raised border border-line">
                    <p className="text-muted-ink">Ocenione ślady</p>
                    <p className="text-lg font-semibold mt-1">{simResult.historicalBacktest.evaluatedCalls}</p>
                  </div>
                  <div className="p-3 rounded-md bg-raised border border-line">
                    <p className="text-muted-ink">Zmienione decyzje</p>
                    <p className="text-lg font-semibold mt-1 text-warn">
                      {simResult.historicalBacktest.changedCallsCount}
                    </p>
                  </div>
                  <div className="p-3 rounded-md bg-raised border border-line">
                    <p className="text-muted-ink">Nowo zablokowane</p>
                    <p className="text-lg font-semibold mt-1 text-danger">
                      {simResult.historicalBacktest.newlyBlockedCount}
                    </p>
                  </div>
                  <div className="p-3 rounded-md bg-raised border border-line">
                    <p className="text-muted-ink">Nowe bramki zgód</p>
                    <p className="text-lg font-semibold mt-1 text-accent">
                      {simResult.historicalBacktest.newlyRequiringApprovalCount}
                    </p>
                  </div>
                  <div className="p-3 rounded-md bg-raised border border-line">
                    <p className="text-muted-ink">Nowo odblokowane</p>
                    <p className="text-lg font-semibold mt-1 text-ok">
                      {simResult.historicalBacktest.newlyAllowedCount}
                    </p>
                  </div>
                </div>

                {simResult.historicalBacktest.sampleChanges.length > 0 && (
                  <div className="overflow-x-auto pt-2">
                    <table className="w-full text-left border-collapse text-xs font-mono tabular-nums">
                      <thead>
                        <tr className="border-b border-line text-muted-ink">
                          <th className="py-2 pr-4">Ślad / Sesja</th>
                          <th className="py-2 px-4">Narzędzie i cel</th>
                          <th className="py-2 px-4">Zmiana werdyktu</th>
                          <th className="py-2 pl-4 text-right">Dopasowana reguła</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-line">
                        {simResult.historicalBacktest.sampleChanges.map((ch) => (
                          <tr key={ch.traceId}>
                            <td className="py-2 pr-4 text-muted-ink">
                              {ch.traceId} · {ch.sessionId}
                            </td>
                            <td className="py-2 px-4 break-all max-w-xs">
                              {ch.tool} ({ch.target})
                            </td>
                            <td className="py-2 px-4 text-warn">
                              {ch.liveAction} → {ch.hypotheticalAction}
                            </td>
                            <td className="py-2 pl-4 text-right text-muted-ink">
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
      ) : viewMode === 'compliance' ? (
        <div className="space-y-6">
          {/* Background Daemon Status & Score Header */}
          <section className="bg-surface border border-line rounded-lg p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <ShieldAlert className="w-4 h-4 text-warn" />
                  <h2 className="text-sm font-semibold text-ink">
                    Dojo Auto-Compliance Auditor — Proces Tła Audytu Konfiguracji Agentów i API
                  </h2>
                </div>
                <p className="text-xs text-muted-ink">
                  Ciągłe skanowanie aktywnych profili agentów, reguł polityk, strumieni Orkiestratora oraz szablonów Dojo pod kątem błędów bezpieczeństwa (np. Lethal Trifecta, brak blokad ścieżek) i przestarzałych wzorców API (np. <code className="font-mono">GoogleGenerativeAI</code> / <code className="font-mono">gemini-pro</code>).
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => void handleToggleComplianceDaemon(!(complianceReport?.config.enabled ?? true))}
                  className="px-3 py-1.5 text-xs font-medium rounded-md border border-line hover:bg-raised cursor-pointer"
                >
                  Daemon tła: {complianceReport?.config.enabled ? `AKTYWNY (co ${complianceReport.config.intervalSeconds}s)` : 'WSTRZYMANY'}
                </button>
                <button
                  type="button"
                  disabled={scanningCompliance}
                  onClick={() => void handleRunComplianceScan()}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-md bg-accent hover:bg-accent text-on-accent disabled:opacity-50 cursor-pointer"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${scanningCompliance ? 'animate-spin' : ''}`} />
                  {scanningCompliance ? 'Skanowanie Dojo…' : 'Wymuś skan konfiguracji teraz'}
                </button>
              </div>
            </div>

            {complianceReport && (
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 text-xs font-mono tabular-nums">
                <div className="p-3 rounded-md bg-raised border border-line">
                  <p className="text-muted-ink">Wynik zgodności Dojo</p>
                  <p
                    className={`text-lg font-semibold mt-1 ${
                      complianceReport.complianceScorePct >= 85
                        ? 'text-ok'
                        : complianceReport.complianceScorePct >= 65
                          ? 'text-warn'
                          : 'text-danger'
                    }`}
                  >
                    {complianceReport.complianceScorePct}%
                  </p>
                </div>
                <div className="p-3 rounded-md bg-raised border border-line">
                  <p className="text-muted-ink">Błędy bezpieczeństwa</p>
                  <p className="text-lg font-semibold mt-1 text-danger">
                    {complianceReport.securityMisconfigCount}
                  </p>
                </div>
                <div className="p-3 rounded-md bg-raised border border-line">
                  <p className="text-muted-ink">Przestarzałe wzorce API</p>
                  <p className="text-lg font-semibold mt-1 text-warn">
                    {complianceReport.outdatedApiCount}
                  </p>
                </div>
                <div className="p-3 rounded-md bg-raised border border-line">
                  <p className="text-muted-ink">Zremediowane automatycznie</p>
                  <p className="text-lg font-semibold mt-1 text-ok">
                    {complianceReport.remediatedCount}
                  </p>
                </div>
                <div className="p-3 rounded-md bg-raised border border-line">
                  <p className="text-muted-ink">Przeskanowane obiekty</p>
                  <p className="text-lg font-semibold mt-1 text-ink">
                    {complianceReport.scannedConfigsCount} · cykli: {complianceReport.config.scansCompletedCount}
                  </p>
                </div>
              </div>
            )}
          </section>

          {/* Master-Detail Compliance Findings */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            <section className="lg:col-span-7 bg-surface border border-line rounded-lg overflow-hidden">
              <div className="px-5 py-4 border-b border-line flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="text-sm font-semibold">Wykryte niezgodności konfiguracji i przestarzałe wywołania API</h3>
                  <p className="text-xs text-muted-ink">
                    Wybierz pozycję, aby zobaczyć ślad dowodowy, powiązaną regułę polityki oraz wykonać 1-klikową auto-remediację
                  </p>
                </div>
                <div className="flex flex-wrap gap-1">
                  {(
                    [
                      ['all', 'Wszystkie'],
                      ['security_misconfiguration', 'Bezpieczeństwo'],
                      ['outdated_api_pattern', 'Przestarzałe API'],
                      ['remediated', 'Naprawione'],
                    ] as const
                  ).map(([key, label]) => (
                    <button
                      key={key}
                      type="button"
                      onClick={() => setComplianceCategoryFilter(key)}
                      className={`px-2.5 py-1 text-xs rounded-md cursor-pointer ${
                        complianceCategoryFilter === key
                          ? 'bg-raised text-on-accent font-medium'
                          : 'text-ink hover:bg-raised'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              {filteredComplianceFindings.length === 0 ? (
                <div className="p-6 text-xs text-muted-ink">
                  Brak wpisów audytu zgodności dla wybranego filtra ({complianceCategoryFilter}).
                </div>
              ) : (
                <div className="divide-y divide-line max-h-[480px] overflow-y-auto">
                  {filteredComplianceFindings.map((finding) => (
                    <button
                      key={finding.id}
                      type="button"
                      onClick={() => setSelectedFindingId(finding.id)}
                      className={`w-full px-5 py-3.5 text-left transition-colors cursor-pointer ${
                        selectedFinding?.id === finding.id
                          ? 'bg-warn-soft/70'
                          : 'hover:bg-raised'
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <span
                            className={`font-mono text-[11px] font-semibold uppercase ${
                              finding.status === 'remediated'
                                ? 'text-ok'
                                : finding.severity === 'critical' || finding.severity === 'high'
                                  ? 'text-danger'
                                  : 'text-warn'
                            }`}
                          >
                            [{finding.status === 'remediated' ? 'REMEDIATED' : finding.severity}] {finding.code}
                          </span>
                          <span className="text-muted-ink">·</span>
                          <span className="text-[11px] font-mono text-muted-ink">
                            {finding.category === 'security_misconfiguration' ? 'Security Misconfig' : 'Outdated API Pattern'}
                          </span>
                        </div>
                        {finding.relatedPolicyRuleId && (
                          <span className="text-[11px] font-mono text-accent">
                            reguła: {finding.relatedPolicyRuleId}
                          </span>
                        )}
                      </div>
                      <p className="text-xs font-medium text-ink mt-1">{finding.title}</p>
                      <p className="text-[11px] text-muted-ink truncate mt-0.5">
                        Źródło: {finding.sourceLabel}
                        {finding.agentId ? ` · agent: ${finding.agentId}` : ''}
                      </p>
                    </button>
                  ))}
                </div>
              )}
            </section>

            {/* Finding Inspector & 1-Click Auto-Remediation */}
            <section className="lg:col-span-5 bg-surface border border-line rounded-lg p-5 space-y-4">
              {!selectedFinding ? (
                <p className="text-xs text-muted-ink">
                  Wybierz znalezisko z listy po lewej stronie, aby przejrzeć dowód konfiguracji i uruchomić automatyczną naprawę.
                </p>
              ) : (
                <>
                  <div className="pb-3 border-b border-line space-y-1">
                    <div className="flex items-center justify-between gap-2 text-xs font-mono">
                      <span className="font-semibold text-warn">{selectedFinding.code}</span>
                      <span className="text-muted-ink">
                        stan: <strong>{selectedFinding.status}</strong> · waga: <strong>{selectedFinding.severity}</strong>
                      </span>
                    </div>
                    <h3 className="text-sm font-semibold text-ink">{selectedFinding.title}</h3>
                  </div>

                  <div className="space-y-2 text-xs">
                    <p className="text-ink leading-relaxed">{selectedFinding.summary}</p>
                    <p className="text-muted-ink">
                      Źródło konfiguracji: <strong className="text-ink">{selectedFinding.sourceLabel}</strong>
                    </p>
                    {selectedFinding.relatedPolicyRuleId && (
                      <p className="text-muted-ink">
                        Podświetlona reguła w tabeli polityk:{' '}
                        <code className="font-mono text-accent">{selectedFinding.relatedPolicyRuleId}</code>
                      </p>
                    )}
                  </div>

                  <div>
                    <p className="text-xs font-medium text-ink mb-1">
                      Dowód z konfiguracji / wzorzec kodu (Evidence Snippet):
                    </p>
                    <pre tabIndex={0} className="p-3 rounded-md bg-raised text-ink text-xs font-mono overflow-x-auto whitespace-pre-wrap break-all">
                      {selectedFinding.evidenceSnippet}
                    </pre>
                  </div>

                  <div className="p-3 rounded-md bg-raised border border-line text-xs space-y-2">
                    <p className="font-medium text-ink">
                      Zalecana akcja naprawcza:
                    </p>
                    <p className="text-ink">{selectedFinding.remediationActionLabel}</p>
                    {selectedFinding.remediationNote && (
                      <p className="text-ok font-mono text-[11px]">
                        Potwierdzenie remediacji: {selectedFinding.remediationNote}
                      </p>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-line">
                    {selectedFinding.status === 'open' ? (
                      <button
                        type="button"
                        disabled={remediatingId === selectedFinding.id}
                        onClick={() => void handleRemediateFinding(selectedFinding)}
                        className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-md bg-ok hover:bg-ok text-on-accent disabled:opacity-50 cursor-pointer"
                      >
                        <Wrench className="w-3.5 h-3.5" />
                        {remediatingId === selectedFinding.id
                          ? 'Stosowanie remediacji…'
                          : 'Napraw automatycznie i utwardź politykę'}
                      </button>
                    ) : (
                      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-ok">
                        <CheckCircle2 className="w-4 h-4" />
                        Zremediowano ({selectedFinding.remediatedAt ? formatTimestamp(selectedFinding.remediatedAt) : 'ok'})
                      </span>
                    )}

                    {selectedFinding.relatedPolicyRuleId && (
                      <button
                        type="button"
                        onClick={() => setViewMode('live')}
                        className="px-3 py-1.5 text-xs font-medium rounded-md border border-line hover:bg-raised cursor-pointer"
                      >
                        Pokaż w tabeli reguł
                      </button>
                    )}
                  </div>
                </>
              )}
            </section>
          </div>
        </div>
      ) : (
        <>
          {/* Dojo Auto-Compliance Background Auditor Highlight Strip in Live Mode */}
          {complianceReport && (
            <section
              className={`rounded-lg border p-4 flex flex-wrap items-center justify-between gap-4 text-xs ${
                complianceReport.totalOpenCount > 0
                  ? 'bg-warn-soft/70 border-warn'
                  : 'bg-ok-soft/60 border-ok'
              }`}
            >
              <div className="flex items-start gap-3 min-w-0 flex-1">
                <ShieldAlert
                  className={`w-5 h-5 shrink-0 mt-0.5 ${
                    complianceReport.totalOpenCount > 0
                      ? 'text-warn'
                      : 'text-ok'
                  }`}
                />
                <div className="space-y-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold text-ink">
                      Dojo Auto-Compliance Auditor (Proces Tła: {complianceReport.config.enabled ? 'AKTYWNY' : 'WSTRZYMANY'})
                    </span>
                    <span className="text-muted-ink">·</span>
                    <span className="font-mono tabular-nums text-ink">
                      Wynik zgodności: <strong>{complianceReport.complianceScorePct}%</strong>
                    </span>
                    <span className="text-muted-ink">·</span>
                    <span className="font-mono tabular-nums text-danger">
                      Błędy bezpieczeństwa: {complianceReport.securityMisconfigCount}
                    </span>
                    <span className="text-muted-ink">·</span>
                    <span className="font-mono tabular-nums text-warn">
                      Przestarzałe wzorce API: {complianceReport.outdatedApiCount}
                    </span>
                  </div>
                  <p className="text-ink">
                    {complianceReport.totalOpenCount > 0
                      ? `Wykryto ${complianceReport.totalOpenCount} aktywnych niezgodności w konfiguracjach agentów i wzorcach API. Powiązane reguły (${complianceReport.highlightedRuleIds.join(', ') || 'polityki'}) zostały podświetlone poniżej w tabeli reguł.`
                      : 'Wszystkie aktywne konfiguracje agentów, reguły polityk i wzorce wywołań API są zgodne z aktualnym standardem bezpieczeństwa.'}
                  </p>
                </div>
              </div>

              <div className="flex min-w-0 flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={scanningCompliance}
                  onClick={() => void handleRunComplianceScan()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-line bg-surface hover:bg-raised cursor-pointer"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${scanningCompliance ? 'animate-spin' : ''}`} />
                  Skanuj teraz
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode('compliance')}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-md bg-warn hover:bg-warn text-on-accent cursor-pointer"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  Inspektor Zgodności ({complianceReport.totalOpenCount})
                </button>
              </div>
            </section>
          )}

          {/* Master-Detail Approvals Queue */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            <section className="lg:col-span-6 bg-surface border border-line rounded-lg overflow-hidden">
              <div className="px-5 py-4 border-b border-line flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-sm font-semibold">Kolejka wniosków o zatwierdzenie</h2>
                  <p className="text-xs text-muted-ink">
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
                          ? 'bg-raised text-on-accent font-medium'
                          : 'text-ink hover:bg-raised'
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
                    <div key={n} className="h-14 rounded bg-raised animate-pulse" />
                  ))}
                </div>
              ) : filteredApprovals.length === 0 ? (
                <div className="p-6 text-xs text-muted-ink">
                  Brak wniosków o zatwierdzenie dla wybranego filtra ({statusFilter}). Gdy agent spróbuje wywołać operację objętą regułą <code className="font-mono">require_approval</code>, wniosek pojawi się w tym miejscu.
                </div>
              ) : (
                <div className="divide-y divide-line max-h-[420px] overflow-y-auto">
                  {filteredApprovals.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setSelectedId(item.id)}
                      className={`w-full px-5 py-3.5 text-left transition-colors cursor-pointer ${
                        selectedId === item.id ? 'bg-accent-soft/70' : 'hover:bg-raised'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold font-mono">{item.tool}</span>
                        <span className="text-xs font-mono tabular-nums text-muted-ink">
                          stan: {item.status} · ryzyko: {item.riskLevel}
                        </span>
                      </div>
                      <p className="text-xs text-ink truncate mt-1">Cel: {item.target}</p>
                      <p className="text-[11px] font-mono tabular-nums text-muted-ink mt-0.5">
                        {item.id} · hash: {item.paramsHash.slice(0, 12)} · agent: {item.agent}
                      </p>
                    </button>
                  ))}
                </div>
              )}
            </section>

            {/* Selected Approval Inspector */}
            <section className="lg:col-span-6 bg-surface border border-line rounded-lg p-5">
              {!selectedApproval ? (
                <p className="text-sm text-muted-ink">
                  Wybierz wniosek z listy, aby sprawdzić dokładne parametry wywołania, skrót kryptograficzny i podjąć decyzję.
                </p>
              ) : (
                <div className="space-y-4">
                  <div className="pb-3 border-b border-line">
                    <h3 className="text-sm font-semibold font-mono">{selectedApproval.tool}</h3>
                    <p className="text-xs text-muted-ink mt-1">
                      ID: <span className="font-mono">{selectedApproval.id}</span> · Sesja: <span className="font-mono">{selectedApproval.sessionId}</span> · Stan: <strong>{selectedApproval.status}</strong>
                    </p>
                  </div>

                  <div className="space-y-2 text-xs">
                    <p>
                      <span className="text-muted-ink">Powód zatrzymania: </span>
                      <span>{selectedApproval.reason}</span>
                    </p>
                    <p>
                      <span className="text-muted-ink">Skrót parametrów (SHA-256): </span>
                      <span className="font-mono break-all">{selectedApproval.paramsHash}</span>
                    </p>
                    <p className="font-mono tabular-nums text-muted-ink">
                      Utworzono: {formatTimestamp(selectedApproval.createdAt)} · Wygasa: {formatTimestamp(selectedApproval.expiresAt)}
                    </p>
                  </div>

                  <div>
                    <p className="text-xs font-medium text-ink mb-1">
                      Dokładne argumenty wywołania (zmiana któregokolwiek unieważnia zgodę):
                    </p>
                    <pre tabIndex={0} className="p-3 rounded-md bg-raised text-ink text-xs font-mono overflow-x-auto whitespace-pre-wrap break-all">
                      {selectedApproval.argsSummary}
                    </pre>
                  </div>

                  {selectedApproval.status === 'pending' ? (
                    <div className="space-y-3 pt-2 border-t border-line">
                      <div>
                        <label htmlFor="approval-note" className="block text-xs font-medium text-ink mb-1">
                          Notatka operatora (opcjonalnie przekazywana do agenta przy odrzuceniu)
                        </label>
                        <input
                          id="approval-note"
                          type="text"
                          value={decisionNote}
                          onChange={(e) => setDecisionNote(e.target.value)}
                          placeholder="Np. zawęź polecenie do katalogu testowego…"
                          className="w-full px-3 py-2 text-xs rounded-md bg-raised border border-line"
                        />
                      </div>
                      <div className="flex items-center gap-3">
                        <button
                          type="button"
                          disabled={busyId === selectedApproval.id}
                          onClick={() => handleDecide(selectedApproval.id, 'approved')}
                          className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-md bg-ok hover:bg-ok text-on-accent disabled:opacity-50 cursor-pointer"
                        >
                          <CheckCircle2 className="w-4 h-4" /> Zatwierdź jednorazowo
                        </button>
                        <button
                          type="button"
                          disabled={busyId === selectedApproval.id}
                          onClick={() => handleDecide(selectedApproval.id, 'rejected')}
                          className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-md bg-danger hover:bg-danger text-on-accent disabled:opacity-50 cursor-pointer"
                        >
                          <XCircle className="w-4 h-4" /> Odrzuć operację
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="pt-2 border-t border-line text-xs text-muted-ink">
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

          {/* Security Policies Table with Auto-Compliance Highlighting */}
          <section className="bg-surface border border-line rounded-lg overflow-hidden">
            <div className="px-5 py-4 border-b border-line flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Shield className="w-4 h-4 text-accent" />
                <div>
                  <h2 className="text-sm font-semibold">Aktywne reguły polityki wykonywania narzędzi</h2>
                  <p className="text-xs text-muted-ink">
                    Niezależny strażnik wykonawczy egzekwuje poniższe reguły; wiersze podświetlone przez Auto-Compliance Auditor wskazują wykryte ryzyka konfiguracji lub przestarzałe wzorce API
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setViewMode('compliance')}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-warn text-warn hover:bg-warn-soft whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <ShieldAlert className="w-3.5 h-3.5" />
                  Raport Auto-Compliance ({openComplianceCount})
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode('simulator')}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-line hover:bg-raised whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <FlaskConical className="w-3.5 h-3.5 text-accent" />
                  Przetestuj zmiany w symulatorze What-If
                </button>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-line text-muted-ink">
                    <th className="py-3 px-5 font-medium">Wzorzec narzędzi</th>
                    <th className="py-3 px-4 font-medium">Poziom ryzyka</th>
                    <th className="py-3 px-4 font-medium">Opis reguły i alerty Auto-Compliance</th>
                    <th className="py-3 px-5 font-medium text-right">Tryb egzekwowania</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {rules.map((rule) => {
                    const ruleFindings = openFindingsByRuleId.get(rule.id) ?? []
                    const isHighlighted = ruleFindings.length > 0

                    return (
                      <tr
                        key={rule.id}
                        className={
                          isHighlighted
                            ? 'bg-warn-soft/60 border-l-4 border-l-amber-500'
                            : 'hover:bg-raised'
                        }
                      >
                        <td className="py-3 px-5 font-mono break-all max-w-xs align-top">
                          <div className="font-semibold text-ink">{rule.toolPattern}</div>
                          <div className="text-[11px] text-muted-ink mt-0.5">{rule.id}</div>
                        </td>
                        <td className="py-3 px-4 font-mono align-top">{rule.riskLevel}</td>
                        <td className="py-3 px-4 text-ink align-top space-y-2">
                          <p>{rule.description}</p>
                          {ruleFindings.map((finding) => (
                            <div
                              key={finding.id}
                              className="p-2.5 rounded-md bg-surface/90 border border-warn flex flex-wrap items-center justify-between gap-2"
                            >
                              <div className="space-y-0.5 min-w-0 flex-1">
                                <div className="flex items-center gap-1.5 text-[11px] font-mono font-semibold text-warn">
                                  <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                                  <span>
                                    [{finding.code}] {finding.title}
                                  </span>
                                </div>
                                <p className="text-[11px] text-ink">
                                  {finding.summary} ({finding.sourceLabel})
                                </p>
                              </div>
                              <button
                                type="button"
                                disabled={remediatingId === finding.id}
                                onClick={() => void handleRemediateFinding(finding)}
                                className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium rounded bg-ok hover:bg-ok text-on-accent disabled:opacity-50 shrink-0 cursor-pointer"
                              >
                                <Wrench className="w-3 h-3" />
                                {remediatingId === finding.id ? 'Naprawianie…' : 'Auto-remediacja'}
                              </button>
                            </div>
                          ))}
                        </td>
                        <td className="py-3 px-5 text-right align-top">
                          <select
                            aria-label={`Tryb egzekwowania dla ${rule.id}`}
                            value={rule.action}
                            disabled={busyId === rule.id}
                            onChange={(e) => handleRuleActionChange(rule, e.target.value as PolicyAction)}
                            className="px-2.5 py-1.5 text-xs font-mono rounded-md bg-raised border border-line"
                          >
                            <option value="allow">allow (bezpośrednio)</option>
                            <option value="require_approval">require_approval (bramka zgody)</option>
                            <option value="deny">deny (zablokuj)</option>
                          </select>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          </section>
        </>
      )}
    </div>
  )
}


