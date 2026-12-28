import { __t } from '../lib/i18n'
import { ListState, safeErrorMessage } from '../components/ListState'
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
import { type FormEvent, lazy, Suspense, useCallback, useEffect, useMemo, useState } from 'react'

import { AgentBehaviorAuditPanel } from '../components/AgentBehaviorAuditPanel'

const ConfigAuditPanel = lazy(() => import('../components/ConfigAuditPanel'))
const HeaderMismatchSettingsPanel = lazy(() => import('../components/HeaderMismatchSettingsPanel'))
const ConfigAuditSigningPanel = lazy(() => import('../components/ConfigAuditSigningPanel'))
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
    label: __t('uruchomienie-skryptu-powloki-w-piaskownicy-8kiywl'),
    tool: 'sandbox_exec',
    argsJson: __t('command-npm-test-workdir-sandbox-fsv8li'),
  },
  {
    id: 'sc_http_post',
    label: __t('zewnetrzne-zadanie-mutujace-http-post-nz9yp5'),
    tool: 'http_request',
    argsJson: '{"method":"POST","url":"https://api.example.com/v1/webhooks"}',
  },
  {
    id: 'sc_http_get',
    label: __t('odczyt-zewnetrznego-api-http-get-cx9yzs'),
    tool: 'http_request',
    argsJson: '{"method":"GET","url":"https://api.example.com/v1/status"}',
  },
  {
    id: 'sc_fs_write',
    label: __t('zapis-pliku-w-przestrzeni-roboczej-pzu21i'),
    tool: 'workspace_write',
    argsJson: '{"path":"src/config.ts","content":"export const ENABLED = true\\n"}',
  },
  {
    id: 'sc_git_commit',
    label: __t('utworzenie-commita-w-repozytorium-git-ja09gh'),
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
        throw new Error(__t('otrzymano-niepelna-odpowiedz-z-endpointu-7syv6l'))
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
      setError(err instanceof Error ? err.message : __t('nie-udalo-sie-pobrac-polityk-v0ikwm'))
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
      setFeedback(
        decision === 'approved'
          ? __t('zatwierdzono-wniosek-0-nc8y3r', { 0: id })
          : __t('odrzucono-wniosek-0-p4wq7m', { 0: id }),
      )
    } catch (err) {
      setError(err instanceof Error ? err.message : __t('nie-udalo-sie-zapisac-decyzji-co8htg'))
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
      setFeedback(__t('zaktualizowano-regule-0-na-tryb-rb9nz7', { 0: rule.id, 1: nextAction }))
    } catch (err) {
      setError(err instanceof Error ? err.message : __t('blad-zapisu-reguly-polityki-7sj1rf'))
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
      setError(__t('podaj-wzorzec-narzedzia-np-browser-ju5g2w'))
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
    setFeedback(__t('przywrocono-roboczy-zestaw-regul-symulatora-rb02be'))
  }

  function handleAddScenario(e: FormEvent) {
    e.preventDefault()
    setError(null)
    const tool = newScenarioTool.trim()
    if (!tool) {
      setError(__t('podaj-nazwe-testowanego-narzedzia-mcp-lqm7u2'))
      return
    }
    try {
      const parsed = JSON.parse(newScenarioArgs || '{}') as unknown
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        setError(__t('argumenty-scenariusza-musza-byc-poprawnym-4u9806'))
        return
      }
    } catch {
      setError(__t('niepoprawny-json-w-argumentach-scenariusza-r93ut0'))
      return
    }
    setScenarios((prev) => [
      ...prev,
      {
        id: `sc_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
        label: newScenarioLabel.trim() || __t('wywolanie-0-svojx4', { 0: tool }),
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
      setError(__t('dodaj-co-najmniej-jeden-scenariusz-3rp39h'))
      return
    }

    const parsedScenarios: Array<{ label: string; tool: string; args: Record<string, unknown> }> = []
    for (const sc of scenarios) {
      try {
        const raw = JSON.parse(sc.argsJson || '{}') as unknown
        if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
          setError(__t('scenariusz-0-wymaga-obiektu-json-6nodl9', { 0: sc.label }))
          return
        }
        parsedScenarios.push({
          label: sc.label,
          tool: sc.tool.trim(),
          args: raw as Record<string, unknown>,
        })
      } catch {
        setError(__t('blad-skladni-json-w-scenariuszu-5nlcax', { 0: sc.label }))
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
      setError(err instanceof Error ? err.message : __t('nie-udalo-sie-uruchomic-symulacji-9v712x'))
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
      setFeedback(__t('wdrozono-0-zmienionych-regul-bezpieczenstwa-cl6tfq', { 0: modifiedDraftRules.length }))
    } catch (err) {
      setError(err instanceof Error ? err.message : __t('nie-udalo-sie-wdrozyc-regul-9kyc1d'))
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
        __t('zakonczono-skanowanie-auto-compliance-auditor-d9dml7', { 0: report.scannedConfigsCount, 1: report.totalOpenCount, 2: report.complianceScorePct }),
      )
    } catch (err) {
      setError(err instanceof Error ? err.message : __t('nie-udalo-sie-uruchomic-skanu-hbkpbt'))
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
        __t('naprawiono-naruszenie-0-1-aktualny-bcva5s', { 0: finding.title, 1: res.updatedPolicyRuleId ? __t('zabezpieczono-regule-0-7x2kq', { 0: res.updatedPolicyRuleId }) : '', 2: res.report.complianceScorePct }),
      )
    } catch (err) {
      setError(err instanceof Error ? err.message : __t('nie-udalo-sie-wykonac-auto-8swnx6'))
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
          ? __t('wlaczono-cykliczny-proces-tla-auto-knwlhz')
          : __t('wstrzymano-automatyczne-skanowanie-w-tle-wrte0m'),
      )
    } catch (err) {
      setError(err instanceof Error ? err.message : __t('nie-udalo-sie-zmienic-konfiguracji-mxxpjk'))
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
            {__t('kolejka-zgod-i-reguly-aktywne-aehu16')}{pendingCount})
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
            {__t('r130.compliancePrefix')}{openComplianceCount})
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
            {__t('symulator-regul-what-if-q1d7o5')}{' '}</button>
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
            {__t('agent-behavior-audit-prompty-i-uprawnienia-2jz9ck')}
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
              {__t('resetuj-draft-8xot38')}{' '}</button>
            <button
              type="button"
              disabled={simRunning}
              onClick={() => void handleRunSimulation()}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-md bg-accent hover:bg-accent text-on-accent disabled:grayscale disabled:cursor-not-allowed whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Play className="w-3.5 h-3.5" />
              {simRunning ? __t('symulacja-2k1jwm') : __t('uruchom-symulacje-what-if-ockhb3')}
            </button>
            {modifiedDraftRules.length > 0 && (
              <button
                type="button"
                disabled={promotingDraft}
                onClick={() => void handlePromoteDraftRules()}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-md bg-ok hover:bg-ok text-on-accent disabled:grayscale disabled:cursor-not-allowed whitespace-nowrap shrink-0 cursor-pointer"
              >
                <UploadCloud className="w-3.5 h-3.5" />
                {promotingDraft ? __t('wdrazanie-rpz4di') : __t('wdroz-zmiany-na-zywo-0-svvwts', { 0: modifiedDraftRules.length })}
              </button>
            )}
          </div>
        )}
      </div>

      {error && (
        <ListState
          kind="error"
          message={safeErrorMessage(error, __t('r352.error.none'))}
          onAction={() => void loadData()}
        />
      )}

      {feedback && (
        <div className="p-3.5 rounded-lg bg-ok-soft border border-ok-soft text-xs text-ink flex items-center justify-between gap-3">
          <span>{feedback}</span>
          <button type="button" onClick={() => setFeedback(null)} className="underline shrink-0 cursor-pointer">
            {__t('ukryj-c7lkb2')}</button>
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
                {__t('piaskownica-symulacyjna-polityk-bezpieczenstwa-t-hk4r7s')}</p>
              <p className="text-ink">
                {__t('edytuj-hipotetyczne-reguly-ponizej-przetestuj-13j498')}</p>
            </div>
            <span className="font-mono tabular-nums text-muted-ink">
              {__t('reguly-w-drafcie-vay2le')}{' '}{draftRules.length} {__t('zmodyfikowane-zeaz2p')}{' '}{modifiedDraftRules.length} {__t('scenariusze-fppmdw')}{' '}{scenarios.length}
            </span>
          </div>

          {/* Two-Column Workbench: Draft Rules (Left) & Scenarios Builder (Right) */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* Hypothetical Rules Editor */}
            <section className="lg:col-span-7 bg-surface border border-line rounded-lg overflow-hidden">
              <div className="px-5 py-4 border-b border-line">
                <h2 className="text-sm font-semibold">{__t('1-hipotetyczny-zestaw-regul-draft-n10h6b')}</h2>
                <p className="text-xs text-muted-ink mt-0.5">
                  {__t('zmien-tryb-egzekwowania-istniejacych-regul-1wacr3')}{' '}<code className="font-mono">db_*</code>)
                </p>
              </div>

              <form onSubmit={handleAddDraftRule} className="p-4 border-b border-line bg-raised/70 space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label htmlFor="sim-pattern" className="block text-xs font-medium text-ink mb-1">
                      {__t('wzorzec-narzedzia-glob-febpsy')}</label>
                    <input aria-label={__t('uruchomienie-skryptu-powloki-w-piaskownicy-8kiywl')}
                      id="sim-pattern"
                      type="text"
                      value={newRulePattern}
                      onChange={(e) => setNewRulePattern(e.target.value)}
                      placeholder={__t('np-db-execute-lub-browser-k1no9d')}
                      className="w-full px-2.5 py-1.5 text-xs font-mono rounded-md bg-surface border border-line"
                    />
                  </div>
                  <div>
                    <label htmlFor="sim-condition" className="block text-xs font-medium text-ink mb-1">
                      {__t('warunek-dopasowania-37noii')}</label>
                    <select aria-label={__t('warunek-dopasowania-37noii')}
                      id="sim-condition"
                      value={newRuleCondition}
                      onChange={(e) => setNewRuleCondition(e.target.value as typeof newRuleCondition)}
                      className="w-full px-2.5 py-1.5 text-xs font-mono rounded-md bg-surface border border-line"
                    >
                      <option value="always">{__t('r130.condition.always')}</option>
                      <option value="http_mutating">{__t('r130.condition.http_mutating')}</option>
                      <option value="workspace_write">{__t('r130.condition.workspace_write')}</option>
                      <option value="git_mutating">{__t('r130.condition.git_mutating')}</option>
                    </select>
                  </div>
                  <div>
                    <label htmlFor="sim-action" className="block text-xs font-medium text-ink mb-1">
                      {__t('hipotetyczna-akcja-i-ryzyko-0bbeem')}</label>
                    <div className="flex gap-1.5">
                      <select aria-label={__t('hipotetyczna-akcja-i-ryzyko-0bbeem')}
                        id="sim-action"
                        value={newRuleAction}
                        onChange={(e) => setNewRuleAction(e.target.value as PolicyAction)}
                        className="flex-1 px-2 py-1.5 text-xs font-mono rounded-md bg-surface border border-line"
                      >
                        <option value="allow">{__t('r130.action.allow')}</option>
                        <option value="require_approval">{__t('r130.action.requireApproval')}</option>
                        <option value="deny">{__t('r130.action.deny')}</option>
                      </select>
                      <select
                        aria-label={__t('poziom-ryzyka-nowej-reguly-qige60')}
                        value={newRuleRisk}
                        onChange={(e) => setNewRuleRisk(e.target.value as RiskLevel)}
                        className="w-24 px-2 py-1.5 text-xs font-mono rounded-md bg-surface border border-line"
                      >
                        <option value="low">{__t('r130.risk.low')}</option>
                        <option value="medium">{__t('r130.risk.medium')}</option>
                        <option value="high">{__t('r130.risk.high')}</option>
                      </select>
                    </div>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    type="text"
                    aria-label={__t('opis-hipotetycznej-reguly-3w3mpi')}
                    value={newRuleDescription}
                    onChange={(e) => setNewRuleDescription(e.target.value)}
                    placeholder={__t('krotki-opis-uzasadnienia-reguly-bezpieczenstwa-qgxbrw')}
                    className="flex-1 min-w-[200px] px-2.5 py-1.5 text-xs rounded-md bg-surface border border-line"
                  />
                  <button
                    type="submit"
                    className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium rounded-md border border-line bg-surface hover:bg-raised whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" /> {__t('dodaj-regule-do-draftu-r3ex1g')}{' '}</button>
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
                            {__t('r130.conditionPrefix')} {__t(`r130.condition.${dr.matchCondition ?? 'always'}`)}
                          </span>
                          {isNew && (
                            <>
                              <span className="text-muted-ink">·</span>
                              <span className="font-medium text-accent">{__t('nowa-w-drafcie-xc8ssz')}</span>
                            </>
                          )}
                          {isChanged && (
                            <>
                              <span className="text-muted-ink">·</span>
                              <span className="font-medium text-warn">
                                {__t('zmieniono-z-f39t6t')}{' '}{liveMatch?.action === 'allow' ? __t('r130.action.allow') : liveMatch?.action === 'deny' ? __t('r130.action.deny') : __t('r130.action.requireApproval')}
                              </span>
                            </>
                          )}
                        </div>
                        <p className="text-ink truncate">{dr.description}</p>
                      </div>

                      <div className="flex min-w-0 flex-wrap items-center gap-2">
                        <select
                          aria-label={__t('poziom-ryzyka-w-drafcie-dla-0-b5hv8s', { 0: dr.id })}
                          value={dr.riskLevel}
                          onChange={(e) => updateDraftRule(dr.id, { riskLevel: e.target.value as RiskLevel })}
                          className="px-2 py-1 text-xs font-mono rounded bg-raised border border-line"
                        >
                          <option value="low">{__t('r130.risk.low')}</option>
                          <option value="medium">{__t('r130.risk.medium')}</option>
                          <option value="high">{__t('r130.risk.high')}</option>
                        </select>
                        <select
                          aria-label={__t('akcja-w-drafcie-dla-0-40l2p7', { 0: dr.id })}
                          value={dr.action}
                          onChange={(e) => updateDraftRule(dr.id, { action: e.target.value as PolicyAction })}
                          className="px-2.5 py-1 text-xs font-mono rounded bg-raised border border-line"
                        >
                          <option value="allow">{__t('r130.action.allow')}</option>
                          <option value="require_approval">{__t('r130.action.requireApproval')}</option>
                          <option value="deny">{__t('r130.action.deny')}</option>
                        </select>
                        {isNew && (
                          <button
                            type="button"
                            onClick={() => handleRemoveDraftRule(dr.id)}
                            aria-label={__t('usun-regule-0-qla1n2', { 0: dr.id })}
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
                <h2 className="text-sm font-semibold">{__t('2-scenariusze-wywolan-narzedzi-mse86p')}{scenarios.length})</h2>
                <p className="text-xs text-muted-ink mt-0.5">
                  {__t('zestaw-wywolan-sprawdzanych-rownolegle-wzgledem-i380u2')}</p>
              </div>

              <form onSubmit={handleAddScenario} className="p-4 border-b border-line bg-raised/70 space-y-2.5">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <input
                    type="text"
                    aria-label={__t('etykieta-scenariusza-u50ugp')}
                    value={newScenarioLabel}
                    onChange={(e) => setNewScenarioLabel(e.target.value)}
                    placeholder={__t('nazwa-scenariusza-opcjonalnie-9bl1kb')}
                    className="px-2.5 py-1.5 text-xs rounded-md bg-surface border border-line"
                  />
                  <input
                    type="text"
                    aria-label={__t('nazwa-narzedzia-mcp-voeumm')}
                    value={newScenarioTool}
                    onChange={(e) => setNewScenarioTool(e.target.value)}
                    placeholder={__t('narzedzie-np-db-execute-426gkl')}
                    className="px-2.5 py-1.5 text-xs font-mono rounded-md bg-surface border border-line"
                  />
                </div>
                <textarea
                  rows={2}
                  aria-label={__t('argumenty-json-scenariusza-69bp8x')}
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
                    {__t('przywroc-domyslne-scenariusze-5bhtrm')}</button>
                  <button
                    type="submit"
                    className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium rounded-md border border-line bg-surface hover:bg-raised cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" /> {__t('dodaj-scenariusz-zet604')}{' '}</button>
                </div>
              </form>

              <div className="divide-y divide-line max-h-[340px] overflow-y-auto">
                {scenarios.map((sc) => (
                  <div key={sc.id} className="px-4 py-3 flex items-start justify-between gap-2 text-xs">
                    <div className="min-w-0 space-y-1">
                      <p className="font-medium text-ink">{sc.label}</p>
                      <p className="font-mono text-xs text-muted-ink break-all">
                        {sc.tool}({sc.argsJson})
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setScenarios((prev) => prev.filter((x) => x.id !== sc.id))}
                      aria-label={__t('usun-scenariusz-0-09zxbf', { 0: sc.label })}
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
                    <h3 className="text-sm font-semibold">{__t('porownanie-decyzji-polityka-na-zywo-rao2hi')}</h3>
                    <p className="text-xs text-muted-ink font-mono tabular-nums mt-0.5">
                      {__t('wykonano-3kwiw5')}{' '}{formatTimestamp(simResult.simulatedAt)} {__t('zmienione-werdykty-scenariuszy-ydr2k9')}{' '}
                      {simResult.scenarioOutcomes.filter((o) => o.changed).length}/{simResult.scenarioOutcomes.length}
                    </p>
                  </div>
                </div>

                <div tabIndex={0} className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-line text-muted-ink">
                        <th className="py-3 px-5 font-medium">{__t('scenariusz-i-narzedzie-ffa3dn')}</th>
                        <th className="py-3 px-4 font-medium">{__t('cel-i-skrot-parametrow-pcu3zd')}</th>
                        <th className="py-3 px-4 font-medium">{__t('aktualnie-live-o6s0am')}</th>
                        <th className="py-3 px-4 font-medium">{__t('po-zmianie-what-if-m749fk')}</th>
                        <th className="py-3 px-5 font-medium text-right">{__t('status-zmiany-ecb05v')}</th>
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
                            <p className="font-mono text-xs text-muted-ink">{out.tool}</p>
                          </td>
                          <td className="py-3 px-4 font-mono text-xs text-ink max-w-xs break-all">
                            {out.target} · sha256:{out.paramsHash.slice(0, 10)}
                          </td>
                          <td className="py-3 px-4 font-mono">
                            <span className="font-semibold">{out.live.action}</span>
                            <span className="block text-xs text-muted-ink">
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
                            <span className="block text-xs text-muted-ink">
                              {out.hypothetical.ruleId} ({out.hypothetical.riskLevel})
                            </span>
                          </td>
                          <td className="py-3 px-5 text-right font-mono">
                            {out.changed ? (
                              <span className="font-semibold text-warn">
                                {__t('zmiana-koojmj')}{' '}{out.live.action} → {out.hypothetical.action}
                              </span>
                            ) : (
                              <span className="text-muted-ink">{__t('bez-zmian-yhygy5')}</span>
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
                    <h3 className="text-sm font-semibold">{__t('backtest-na-historycznych-sladach-wykonania-m9xu6b')}</h3>
                    <p className="text-xs text-muted-ink">
                      {__t('sprawdza-jak-proponowane-reguly-wplynelyby-ohv05x')}</p>
                  </div>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 text-xs font-mono tabular-nums">
                  <div className="p-3 rounded-md bg-raised border border-line">
                    <p className="text-muted-ink">{__t('ocenione-slady-b3ttog')}</p>
                    <p className="text-lg font-semibold mt-1">{simResult.historicalBacktest.evaluatedCalls}</p>
                  </div>
                  <div className="p-3 rounded-md bg-raised border border-line">
                    <p className="text-muted-ink">{__t('zmienione-decyzje-ouycv3')}</p>
                    <p className="text-lg font-semibold mt-1 text-warn">
                      {simResult.historicalBacktest.changedCallsCount}
                    </p>
                  </div>
                  <div className="p-3 rounded-md bg-raised border border-line">
                    <p className="text-muted-ink">{__t('nowo-zablokowane-9v8qlr')}</p>
                    <p className="text-lg font-semibold mt-1 text-danger">
                      {simResult.historicalBacktest.newlyBlockedCount}
                    </p>
                  </div>
                  <div className="p-3 rounded-md bg-raised border border-line">
                    <p className="text-muted-ink">{__t('nowe-bramki-zgod-ryw6t0')}</p>
                    <p className="text-lg font-semibold mt-1 text-accent">
                      {simResult.historicalBacktest.newlyRequiringApprovalCount}
                    </p>
                  </div>
                  <div className="p-3 rounded-md bg-raised border border-line">
                    <p className="text-muted-ink">{__t('nowo-odblokowane-m12af5')}</p>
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
                          <th className="py-2 pr-4">{__t('slad-sesja-wpnvhn')}</th>
                          <th className="py-2 px-4">{__t('narzedzie-i-cel-pz1tdw')}</th>
                          <th className="py-2 px-4">{__t('zmiana-werdyktu-akrgsk')}</th>
                          <th className="py-2 pl-4 text-right">{__t('dopasowana-regula-oqs5x4')}</th>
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
                    {__t('dojo-auto-compliance-auditor-proces-hximkj')}</h2>
                </div>
                <p className="text-xs text-muted-ink">
                  {__t('ciagle-skanowanie-aktywnych-profili-agentow-pv8914')}{' '}<code className="font-mono">GoogleGenerativeAI</code> / <code className="font-mono">gemini-pro</code>).
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => void handleToggleComplianceDaemon(!(complianceReport?.config.enabled ?? true))}
                  className="px-3 py-1.5 text-xs font-medium rounded-md border border-line hover:bg-raised cursor-pointer"
                >
                  {__t('daemon-tla-me08ja')}{' '}{complianceReport?.config.enabled ? __t('aktywny-co-0-s-b88m2y', { 0: complianceReport.config.intervalSeconds }) : __t('wstrzymany-hrmd53')}
                </button>
                <button
                  type="button"
                  disabled={scanningCompliance}
                  onClick={() => void handleRunComplianceScan()}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-md bg-accent hover:bg-accent text-on-accent disabled:grayscale disabled:cursor-not-allowed cursor-pointer"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${scanningCompliance ? 'animate-spin' : ''}`} />
                  {scanningCompliance ? __t('skanowanie-dojo-2ti5f7') : __t('wymus-skan-konfiguracji-teraz-m48xxr')}
                </button>
              </div>
            </div>

            {complianceReport && (
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 text-xs font-mono tabular-nums">
                <div className="p-3 rounded-md bg-raised border border-line">
                  <p className="text-muted-ink">{__t('wynik-zgodnosci-dojo-cq8glt')}</p>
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
                  <p className="text-muted-ink">{__t('bledy-bezpieczenstwa-t9ougz')}</p>
                  <p className="text-lg font-semibold mt-1 text-danger">
                    {complianceReport.securityMisconfigCount}
                  </p>
                </div>
                <div className="p-3 rounded-md bg-raised border border-line">
                  <p className="text-muted-ink">{__t('przestarzale-wzorce-api-yx3vqm')}</p>
                  <p className="text-lg font-semibold mt-1 text-warn">
                    {complianceReport.outdatedApiCount}
                  </p>
                </div>
                <div className="p-3 rounded-md bg-raised border border-line">
                  <p className="text-muted-ink">{__t('zremediowane-automatycznie-9e13va')}</p>
                  <p className="text-lg font-semibold mt-1 text-ok">
                    {complianceReport.remediatedCount}
                  </p>
                </div>
                <div className="p-3 rounded-md bg-raised border border-line">
                  <p className="text-muted-ink">{__t('przeskanowane-obiekty-m7j8aq')}</p>
                  <p className="text-lg font-semibold mt-1 text-ink">
                    {complianceReport.scannedConfigsCount} {__t('cykli-5r0cji')}{' '}{complianceReport.config.scansCompletedCount}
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
                  <h3 className="text-sm font-semibold">{__t('wykryte-niezgodnosci-konfiguracji-i-przestarzale-83jzdr')}</h3>
                  <p className="text-xs text-muted-ink">
                    {__t('wybierz-pozycje-aby-zobaczyc-slad-n1ziwm')}</p>
                </div>
                <div className="flex flex-wrap gap-1">
                  {(
                    [
                      ['all', __t('wszystkie-h9h1as')],
                      ['security_misconfiguration', __t('bezpieczenstwo-kxxumh')],
                      ['outdated_api_pattern', __t('przestarzale-api-3wdr5i')],
                      ['remediated', __t('naprawione-5p2y9j')],
                    ] as const
                  ).map(([key, label]) => (
                    <button
                      key={key}
                      type="button"
                      onClick={() => setComplianceCategoryFilter(key)}
                      className={`px-2.5 py-1 text-xs rounded-md cursor-pointer ${
                        complianceCategoryFilter === key
                          ? 'bg-raised text-ink font-medium'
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
                  {__t('brak-wpisow-audytu-zgodnosci-dla-hhzfbd')}{complianceCategoryFilter}).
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
                            className={`font-mono text-xs font-semibold uppercase ${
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
                          <span className="text-xs font-mono text-muted-ink">
                            {finding.category === 'security_misconfiguration' ? __t('security-misconfig-iz9gje') : __t('outdated-api-pattern-vc5z3r')}
                          </span>
                        </div>
                        {finding.relatedPolicyRuleId && (
                          <span className="text-xs font-mono text-accent">
                            {__t('regula-rihij1')}{' '}{finding.relatedPolicyRuleId}
                          </span>
                        )}
                      </div>
                      <p className="text-xs font-medium text-ink mt-1">{finding.title}</p>
                      <p className="text-xs text-muted-ink truncate mt-0.5">
                        {__t('zrodlo-28ytmk')}{' '}{finding.sourceLabel}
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
                  {__t('wybierz-znalezisko-z-listy-po-omsl8a')}</p>
              ) : (
                <>
                  <div className="pb-3 border-b border-line space-y-1">
                    <div className="flex items-center justify-between gap-2 text-xs font-mono">
                      <span className="font-semibold text-warn">{selectedFinding.code}</span>
                      <span className="text-muted-ink">
                        {__t('stan-dquocd')}{' '}<strong>{selectedFinding.status}</strong> {__t('waga-ufnkp4')}{' '}<strong>{selectedFinding.severity}</strong>
                      </span>
                    </div>
                    <h3 className="text-sm font-semibold text-ink">{selectedFinding.title}</h3>
                  </div>

                  <div className="space-y-2 text-xs">
                    <p className="text-ink leading-relaxed">{selectedFinding.summary}</p>
                    <p className="text-muted-ink">
                      {__t('zrodlo-konfiguracji-085fts')}{' '}<strong className="text-ink">{selectedFinding.sourceLabel}</strong>
                    </p>
                    {selectedFinding.relatedPolicyRuleId && (
                      <p className="text-muted-ink">
                        {__t('podswietlona-regula-w-tabeli-polityk-8nin6e')}{' '}
                        <code className="font-mono text-accent">{selectedFinding.relatedPolicyRuleId}</code>
                      </p>
                    )}
                  </div>

                  <div>
                    <p className="text-xs font-medium text-ink mb-1">
                      {__t('dowod-z-konfiguracji-wzorzec-kodu-5wd6f3')}</p>
                    <pre tabIndex={0} className="p-3 rounded-md bg-raised text-ink text-xs font-mono overflow-x-auto whitespace-pre-wrap break-all">
                      {selectedFinding.evidenceSnippet}
                    </pre>
                  </div>

                  <div className="p-3 rounded-md bg-raised border border-line text-xs space-y-2">
                    <p className="font-medium text-ink">
                      {__t('zalecana-akcja-naprawcza-otzf2j')}</p>
                    <p className="text-ink">{selectedFinding.remediationActionLabel}</p>
                    {selectedFinding.remediationNote && (
                      <p className="text-ok font-mono text-xs">
                        {__t('potwierdzenie-remediacji-srfp89')}{' '}{selectedFinding.remediationNote}
                      </p>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-line">
                    {selectedFinding.status === 'open' ? (
                      <button
                        type="button"
                        disabled={remediatingId === selectedFinding.id}
                        onClick={() => void handleRemediateFinding(selectedFinding)}
                        className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-md bg-ok hover:bg-ok text-on-accent disabled:grayscale disabled:cursor-not-allowed cursor-pointer"
                      >
                        <Wrench className="w-3.5 h-3.5" />
                        {remediatingId === selectedFinding.id
                          ? __t('stosowanie-remediacji-fzhn0q')
                          : __t('napraw-automatycznie-i-utwardz-polityke-ce5tfg')}
                      </button>
                    ) : (
                      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-ok">
                        <CheckCircle2 className="w-4 h-4" />
                        {__t('r130.remediated', { time: selectedFinding.remediatedAt ? formatTimestamp(selectedFinding.remediatedAt) : 'ok' })}
                      </span>
                    )}

                    {selectedFinding.relatedPolicyRuleId && (
                      <button
                        type="button"
                        onClick={() => setViewMode('live')}
                        className="px-3 py-1.5 text-xs font-medium rounded-md border border-line hover:bg-raised cursor-pointer"
                      >
                        {__t('pokaz-w-tabeli-regul-ynlyzb')}</button>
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
                      {__t('dojo-auto-compliance-auditor-proces-knfznl')}{' '}{complianceReport.config.enabled ? __t('aktywny-0j96de') : __t('wstrzymany-hrmd53')})
                    </span>
                    <span className="text-muted-ink">·</span>
                    <span className="font-mono tabular-nums text-ink">
                      {__t('wynik-zgodnosci-w4a849')}{' '}<strong>{complianceReport.complianceScorePct}%</strong>
                    </span>
                    <span className="text-muted-ink">·</span>
                    <span className="font-mono tabular-nums text-danger">
                      {__t('bledy-bezpieczenstwa-1x3c6z')}{' '}{complianceReport.securityMisconfigCount}
                    </span>
                    <span className="text-muted-ink">·</span>
                    <span className="font-mono tabular-nums text-warn">
                      {__t('przestarzale-wzorce-api-di7wvw')}{' '}{complianceReport.outdatedApiCount}
                    </span>
                  </div>
                  <p className="text-ink">
                    {complianceReport.totalOpenCount > 0
                      ? __t('wykryto-0-aktywnych-niezgodnosci-w-9uutqk', { 0: complianceReport.totalOpenCount, 1: complianceReport.highlightedRuleIds.join(', ') || __t('polityki-62cqlk') })
                      : __t('wszystkie-aktywne-konfiguracje-agentow-reguly-56ow0m')}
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
                  {__t('skanuj-teraz-5vers3')}{' '}</button>
                <button
                  type="button"
                  onClick={() => setViewMode('compliance')}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-md bg-warn hover:bg-warn text-on-accent cursor-pointer"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  {__t('inspektor-zgodnosci-u83aum')}{complianceReport.totalOpenCount})
                </button>
              </div>
            </section>
          )}

          {/* Master-Detail Approvals Queue */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            <section className="lg:col-span-6 bg-surface border border-line rounded-lg overflow-hidden">
              <div className="px-5 py-4 border-b border-line flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-sm font-semibold">{__t('kolejka-wnioskow-o-zatwierdzenie-tiqkq9')}</h2>
                  <p className="text-xs text-muted-ink">
                    {__t('zgoda-wiaze-skrot-sha-256-phhsij')}</p>
                </div>
                <div className="flex gap-1">
                  {(['all', 'pending', 'approved', 'rejected', 'expired'] as const).map((st) => (
                    <button
                      key={st}
                      type="button"
                      onClick={() => setStatusFilter(st)}
                      className={`px-2 py-1 text-xs rounded-md cursor-pointer ${
                        statusFilter === st
                          ? 'bg-raised text-ink font-medium'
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
                <div className="p-4">
                  <ListState
                    kind="empty"
                    message={__t('r352.empty.none')}
                    actionLabel={__t('r352.action.refresh')}
                    onAction={() => void loadData()}
                  />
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
                          {__t('stan-dquocd')}{' '}{item.status} {__t('ryzyko-nxynsu')}{' '}{item.riskLevel}
                        </span>
                      </div>
                      <p className="text-xs text-ink truncate mt-1">{__t('cel-4sqann')}{' '}{item.target}</p>
                      <p className="text-xs font-mono tabular-nums text-muted-ink mt-0.5">
                        {item.id} · {__t('r130.hashLabel')} {item.paramsHash.slice(0, 12)} · {__t('r130.agentLabel')} {item.agent}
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
                  {__t('wybierz-wniosek-z-listy-aby-ewht7o')}</p>
              ) : (
                <div className="space-y-4">
                  <div className="pb-3 border-b border-line">
                    <h3 className="text-sm font-semibold font-mono">{selectedApproval.tool}</h3>
                    <p className="text-xs text-muted-ink mt-1">
                      ID: <span className="font-mono">{selectedApproval.id}</span> {__t('sesja-wee73w')}{' '}<span className="font-mono">{selectedApproval.sessionId}</span> {__t('stan-2um64k')}{' '}<strong>{selectedApproval.status}</strong>
                    </p>
                  </div>

                  <div className="space-y-2 text-xs">
                    <p>
                      <span className="text-muted-ink">{__t('powod-zatrzymania-e3fqag')}</span>
                      <span>{selectedApproval.reason}</span>
                    </p>
                    <p>
                      <span className="text-muted-ink">{__t('skrot-parametrow-sha-256-k9o2ex')}</span>
                      <span className="font-mono break-all">{selectedApproval.paramsHash}</span>
                    </p>
                    <p className="font-mono tabular-nums text-muted-ink">
                      {__t('utworzono-0eqqum')}{' '}{formatTimestamp(selectedApproval.createdAt)} · {__t('consents.item.expires', { time: formatTimestamp(selectedApproval.expiresAt) })}
                    </p>
                  </div>

                  <div>
                    <p className="text-xs font-medium text-ink mb-1">
                      {__t('dokladne-argumenty-wywolania-zmiana-ktoregokolwi-cc1ox4')}</p>
                    <pre tabIndex={0} className="p-3 rounded-md bg-raised text-ink text-xs font-mono overflow-x-auto whitespace-pre-wrap break-all">
                      {selectedApproval.argsSummary}
                    </pre>
                  </div>

                  {selectedApproval.status === 'pending' ? (
                    <div className="space-y-3 pt-2 border-t border-line">
                      <div>
                        <label htmlFor="approval-note" className="block text-xs font-medium text-ink mb-1">
                          {__t('notatka-operatora-opcjonalnie-przekazywana-do-st0niw')}</label>
                        <input aria-label={__t('argumenty-json-scenariusza-69bp8x')}
                          id="approval-note"
                          type="text"
                          value={decisionNote}
                          onChange={(e) => setDecisionNote(e.target.value)}
                          placeholder={__t('np-zawez-polecenie-do-katalogu-9stvgo')}
                          className="w-full px-3 py-2 text-xs rounded-md bg-raised border border-line"
                        />
                      </div>
                      <div className="flex items-center gap-3">
                        <button
                          type="button"
                          disabled={busyId === selectedApproval.id}
                          onClick={() => handleDecide(selectedApproval.id, 'approved')}
                          className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-md bg-ok hover:bg-ok text-on-accent disabled:grayscale disabled:cursor-not-allowed cursor-pointer"
                        >
                          <CheckCircle2 className="w-4 h-4" /> {__t('zatwierdz-jednorazowo-1xaxf1')}{' '}</button>
                        <button
                          type="button"
                          disabled={busyId === selectedApproval.id}
                          onClick={() => handleDecide(selectedApproval.id, 'rejected')}
                          className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-md bg-danger hover:bg-danger text-on-accent disabled:grayscale disabled:cursor-not-allowed cursor-pointer"
                        >
                          <XCircle className="w-4 h-4" /> {__t('odrzuc-operacje-lemkxn')}{' '}</button>
                      </div>
                    </div>
                  ) : (
                    <div className="pt-2 border-t border-line text-xs text-muted-ink">
                      {__t('decyzja-6rwe2x')}{' '}<strong>{selectedApproval.status}</strong>
                      {selectedApproval.decidedBy ? __t('przez-0-3hls3g', { 0: selectedApproval.decidedBy }) : ''}
                      {selectedApproval.decidedAt ? ` (${formatTimestamp(selectedApproval.decidedAt)})` : ''}
                      {selectedApproval.consumedAt ? ` · Skonsumowano: ${formatTimestamp(selectedApproval.consumedAt)}` : ''}
                      {selectedApproval.decisionNote ? __t('notatka-0-suk5cw', { 0: selectedApproval.decisionNote }) : ''}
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
                  <h2 className="text-sm font-semibold">{__t('aktywne-reguly-polityki-wykonywania-narzedzi-auip1f')}</h2>
                  <p className="text-xs text-muted-ink">
                    {__t('niezalezny-straznik-wykonawczy-egzekwuje-ponizsz-dmq697')}</p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setViewMode('compliance')}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-warn text-ink hover:bg-warn-soft whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <ShieldAlert className="w-3.5 h-3.5" />
                  {__t('raport-auto-compliance-v4fdt2')}{openComplianceCount})
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode('simulator')}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-line hover:bg-raised whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <FlaskConical className="w-3.5 h-3.5 text-accent" />
                  {__t('przetestuj-zmiany-w-symulatorze-what-jf2rd9')}{' '}</button>
              </div>
            </div>

            <div tabIndex={0} className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-line text-muted-ink">
                    <th className="py-3 px-5 font-medium">{__t('wzorzec-narzedzi-xu460y')}</th>
                    <th className="py-3 px-4 font-medium">{__t('poziom-ryzyka-rhvztb')}</th>
                    <th className="py-3 px-4 font-medium">{__t('opis-reguly-i-alerty-auto-d74sjf')}</th>
                    <th className="py-3 px-5 font-medium text-right">{__t('tryb-egzekwowania-u2kono')}</th>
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
                          <div className="text-xs text-muted-ink mt-0.5">{rule.id}</div>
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
                                <div className="flex items-center gap-1.5 text-xs font-mono font-semibold text-warn">
                                  <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                                  <span>
                                    [{finding.code}] {finding.title}
                                  </span>
                                </div>
                                <p className="text-xs text-ink">
                                  {finding.summary} ({finding.sourceLabel})
                                </p>
                              </div>
                              <button
                                type="button"
                                disabled={remediatingId === finding.id}
                                onClick={() => void handleRemediateFinding(finding)}
                                className="inline-flex min-h-8 items-center gap-1 px-2.5 py-1 text-xs font-medium rounded bg-ok hover:bg-ok text-on-accent disabled:grayscale disabled:cursor-not-allowed shrink-0 cursor-pointer"
                              >
                                <Wrench className="w-3 h-3" />
                                {remediatingId === finding.id ? __t('ui.remediating') : __t('ui.autoRemediation')}
                              </button>
                            </div>
                          ))}
                        </td>
                        <td className="py-3 px-5 text-right align-top">
                          <select
                            aria-label={__t('tryb-egzekwowania-dla-0-ieky7d', { 0: rule.id })}
                            value={rule.action}
                            disabled={busyId === rule.id}
                            onChange={(e) => handleRuleActionChange(rule, e.target.value as PolicyAction)}
                            className="min-h-8 px-2.5 py-1.5 text-xs font-mono rounded-md bg-raised border border-line"
                          >
                            <option value="allow">{__t('allow-bezposrednio-uvdmuf')}</option>
                            <option value="require_approval">{__t('require-approval-bramka-zgody-3my0hy')}</option>
                            <option value="deny">{__t('deny-zablokuj-qwyrc8')}</option>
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

      <Suspense fallback={null}>
        <ConfigAuditPanel refreshSignal={refreshSignal} />
      </Suspense>
      <Suspense fallback={null}>
        <HeaderMismatchSettingsPanel refreshSignal={refreshSignal} />
      </Suspense>
      <Suspense fallback={null}>
        <ConfigAuditSigningPanel refreshSignal={refreshSignal} />
      </Suspense>
    </div>
  )
}


