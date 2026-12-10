import {
  Activity,
  CheckCircle2,
  Clock,
  FileCode2,
  KeyRound,
  Lock,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Terminal,
  Wrench,
} from 'lucide-react'
import { useCallback, useEffect, useMemo, useState } from 'react'

import { apiRequest, formatTimestamp } from '../lib/api'
import type {
  AgentBehaviorAuditAgentScorecard,
  AgentBehaviorAuditCheckDimension,
  AgentBehaviorAuditFinding,
  AgentBehaviorAuditReport,
} from '../types'

interface AgentBehaviorAuditPanelProps {
  refreshSignal: number
  onAuditUpdated?: () => void
}

const VERDICT_BADGE: Record<
  AgentBehaviorAuditAgentScorecard['verdict'],
  { label: string; className: string }
> = {
  compliant: {
    label: 'ZGODNY (COMPLIANT)',
    className:
      'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30',
  },
  warning: {
    label: 'OSTRZEŻENIE (WARNING)',
    className:
      'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30',
  },
  non_compliant: {
    label: 'NIEZGODNY (NON-COMPLIANT)',
    className:
      'bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-500/30',
  },
}

const SEVERITY_BADGE: Record<
  AgentBehaviorAuditFinding['severity'],
  { label: string; className: string }
> = {
  critical: {
    label: 'CRITICAL',
    className:
      'bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-500/30',
  },
  high: {
    label: 'HIGH',
    className:
      'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30',
  },
  medium: {
    label: 'MEDIUM',
    className:
      'bg-blue-500/15 text-blue-700 dark:text-blue-300 border-blue-500/30',
  },
  low: {
    label: 'LOW',
    className:
      'bg-slate-500/15 text-slate-700 dark:text-slate-300 border-slate-500/30',
  },
}

export function AgentBehaviorAuditPanel({
  refreshSignal,
  onAuditUpdated,
}: AgentBehaviorAuditPanelProps) {
  const [report, setReport] = useState<AgentBehaviorAuditReport | null>(null)
  const [loading, setLoading] = useState(true)
  const [scanning, setScanning] = useState(false)
  const [updatingConfig, setUpdatingConfig] = useState(false)
  const [remediatingId, setRemediatingId] = useState<string | null>(null)
  const [dimensionFilter, setDimensionFilter] = useState<
    'all' | AgentBehaviorAuditCheckDimension | 'remediated'
  >('all')
  const [selectedAgentFilter, setSelectedAgentFilter] = useState<string>('all')
  const [selectedFindingId, setSelectedFindingId] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [feedback, setFeedback] = useState<string | null>(null)

  const loadReport = useCallback(async () => {
    try {
      const res = await apiRequest<AgentBehaviorAuditReport>('/api/behavior-audit')
      setReport(res)
      setError(null)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Nie udało się pobrać raportu Agent Behavior Audit.')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void loadReport()
  }, [loadReport, refreshSignal])

  const handleRunStaticScan = async () => {
    setScanning(true)
    setError(null)
    setFeedback(null)
    try {
      const scanned = await apiRequest<AgentBehaviorAuditReport>('/api/behavior-audit/scan', {
        method: 'POST',
        body: JSON.stringify({ trigger: 'manual_scan' }),
      })
      setReport(scanned)
      setFeedback(
        `Zakończono statyczny audyt zachowania agentów: sprawdzono ${scanned.summary.scannedActivePromptsCount} promptów oraz ${scanned.summary.scannedToolPermissionProfilesCount} profili uprawnień (wynik zgodności: ${scanned.summary.overallComplianceScorePct}%).`,
      )
      onAuditUpdated?.()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Nie udało się uruchomić skanu Agent Behavior Audit.')
    } finally {
      setScanning(false)
    }
  }

  const handleToggleConfigFlag = async (
    patch: Partial<AgentBehaviorAuditReport['config']>,
    description: string,
  ) => {
    setUpdatingConfig(true)
    setError(null)
    setFeedback(null)
    try {
      const updated = await apiRequest<AgentBehaviorAuditReport>('/api/behavior-audit/config', {
        method: 'PATCH',
        body: JSON.stringify(patch),
      })
      setReport(updated)
      setFeedback(`Zaktualizowano konfigurację okresowego audytora zachowania: ${description}.`)
      onAuditUpdated?.()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Nie udało się zapisać konfiguracji audytora.')
    } finally {
      setUpdatingConfig(false)
    }
  }

  const handleRemediateFinding = async (finding: AgentBehaviorAuditFinding) => {
    setRemediatingId(finding.findingId)
    setError(null)
    setFeedback(null)
    try {
      const outcome = await apiRequest<{
        remediatedFinding: AgentBehaviorAuditFinding
        updatedTargetId: string
        report: AgentBehaviorAuditReport
      }>(`/api/behavior-audit/findings/${encodeURIComponent(finding.findingId)}/remediate`, {
        method: 'POST',
        body: JSON.stringify({}),
      })
      setReport(outcome.report)
      setFeedback(
        `Naprawiono naruszenie [${finding.ruleCode}] na celu ${outcome.updatedTargetId}: ${finding.remediationActionLabel}`,
      )
      onAuditUpdated?.()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Nie udało się wykonać auto-remediacji naruszenia.')
    } finally {
      setRemediatingId(null)
    }
  }

  const filteredFindings = useMemo(() => {
    const all = report?.findings ?? []
    return all.filter((f) => {
      if (selectedAgentFilter !== 'all' && f.agentId !== selectedAgentFilter) {
        return false
      }
      if (dimensionFilter === 'remediated') {
        return f.status === 'remediated'
      }
      if (dimensionFilter === 'all') {
        return f.status === 'open'
      }
      return f.status === 'open' && f.dimension === dimensionFilter
    })
  }, [report, dimensionFilter, selectedAgentFilter])

  const selectedFinding = useMemo(() => {
    return (
      filteredFindings.find((f) => f.findingId === selectedFindingId) ??
      filteredFindings[0] ??
      null
    )
  }, [filteredFindings, selectedFindingId])

  if (loading && !report) {
    return (
      <div className="p-6 rounded-xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400">
        Ładowanie modułu statycznego audytu zachowania agentów (Agent Behavior Audit)…
      </div>
    )
  }

  const stats = report?.summary
  const config = report?.config
  const latestReceipt = report?.recentScansHistory?.[0] ?? null

  return (
    <div className="space-y-6" data-testid="agent-behavior-audit-panel">
      {error && (
        <div className="p-3.5 rounded-lg bg-rose-500/10 border border-rose-500/30 text-xs text-rose-700 dark:text-rose-300 flex items-center justify-between gap-3">
          <span>{error}</span>
          <button
            type="button"
            onClick={() => setError(null)}
            className="text-[11px] font-mono underline cursor-pointer"
          >
            Zamknij
          </button>
        </div>
      )}

      {feedback && (
        <div className="p-3.5 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-xs text-emerald-800 dark:text-emerald-200 flex items-center justify-between gap-3">
          <span>{feedback}</span>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="text-[11px] font-mono underline cursor-pointer"
          >
            OK
          </button>
        </div>
      )}

      {/* Top Periodic Daemon Header & Summary Metrics */}
      <section className="p-5 rounded-xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md text-[11px] font-mono font-semibold bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 border border-indigo-500/30">
                <ShieldCheck className="w-3.5 h-3.5" />
                STATIC COMPLIANCE ENGINE
              </span>
              <span
                className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md text-[11px] font-mono font-semibold border ${
                  config?.enabled
                    ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30'
                    : 'bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-400 border-slate-300 dark:border-slate-700'
                }`}
              >
                <Activity className="w-3 h-3" />
                {config?.enabled
                  ? `PERIODIC DAEMON AKTYWNY (co ${config.intervalSeconds}s)`
                  : 'PERIODIC DAEMON WSTRZYMANY'}
              </span>
              {latestReceipt && (
                <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                  SHA-256: {latestReceipt.receiptSha256.slice(0, 16)}…
                </span>
              )}
            </div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Automated Agent Behavior Audit — Statyczna kontrola promptów i uprawnień narzędziowych
            </h2>
            <p className="text-xs text-slate-600 dark:text-slate-400 max-w-3xl">
              Okresowy audytor statyczny weryfikuje aktywne prompty agentów (archetypy person YAML oraz aktywne
              przebiegi Dojo) pod kątem dyrektyw nieograniczonej autonomii, podatności na pośrednie wstrzyknięcia
              promptu i zahardkodowanych sekretów, a także granice uprawnień narzędziowych (Lethal Trifecta,
              nadmiarowe pakiety grup narzędzi, reguły wildcard allow).
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={updatingConfig}
              onClick={() =>
                void handleToggleConfigFlag(
                  { enabled: !config?.enabled },
                  !config?.enabled ? 'włączono okresowy daemon' : 'wstrzymano okresowy daemon',
                )
              }
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
            >
              <Clock className="w-3.5 h-3.5" />
              {config?.enabled ? 'Wstrzymaj daemon' : 'Włącz daemon'}
            </button>

            <select
              aria-label="Interwał okresowego audytu zachowania agentów"
              disabled={updatingConfig}
              value={config?.intervalSeconds ?? 25}
              onChange={(e) =>
                void handleToggleConfigFlag(
                  { intervalSeconds: Number(e.target.value) },
                  `interwał ustawiony na ${e.target.value}s`,
                )
              }
              className="px-2.5 py-1.5 text-xs font-mono rounded-md bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700"
            >
              <option value={15}>Co 15s</option>
              <option value={25}>Co 25s</option>
              <option value={30}>Co 30s</option>
              <option value={45}>Co 45s</option>
              <option value={60}>Co 60s</option>
              <option value={120}>Co 120s</option>
            </select>

            <button
              type="button"
              disabled={scanning}
              onClick={() => void handleRunStaticScan()}
              data-testid="run-behavior-audit-scan-btn"
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-md bg-indigo-600 hover:bg-indigo-500 text-white disabled:opacity-50 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${scanning ? 'animate-spin' : ''}`} />
              {scanning ? 'Skanowanie statyczne…' : 'Uruchom skan statyczny teraz'}
            </button>
          </div>
        </div>

        {/* Guardrail policy toggles */}
        <div className="pt-3 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex flex-wrap items-center gap-4">
            <label className="inline-flex items-center gap-2 cursor-pointer text-slate-700 dark:text-slate-300">
              <input
                type="checkbox"
                checked={Boolean(config?.enforceUntrustedDataFencing)}
                disabled={updatingConfig}
                onChange={(e) =>
                  void handleToggleConfigFlag(
                    { enforceUntrustedDataFencing: e.target.checked },
                    'wymuszanie grodzenia <untrusted_content> w promptach',
                  )
                }
                className="rounded border-slate-300 dark:border-slate-700"
              />
              <span>Wymuszaj Untrusted Data Fencing (&lt;untrusted_content&gt;)</span>
            </label>

            <label className="inline-flex items-center gap-2 cursor-pointer text-slate-700 dark:text-slate-300">
              <input
                type="checkbox"
                checked={Boolean(config?.autoClampOverprivilegedBundles)}
                disabled={updatingConfig}
                onChange={(e) =>
                  void handleToggleConfigFlag(
                    { autoClampOverprivilegedBundles: e.target.checked },
                    'automatyczne przycinanie nadmiarowych pakietów narzędzi Least-Privilege',
                  )
                }
                className="rounded border-slate-300 dark:border-slate-700"
              />
              <span>Wymuszaj Least-Privilege Tool Boundary (Auto-Clamp Bundles)</span>
            </label>
          </div>

          <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
            Cykle skanowania: {stats?.totalPeriodicScansCount ?? 0} • Ostatni skan:{' '}
            {stats?.lastScanAt ? formatTimestamp(stats.lastScanAt) : 'brak'}
          </div>
        </div>

        {/* Summary KPI Strip */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 pt-1">
          <div className="p-3 rounded-lg bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800">
            <div className="text-[11px] text-slate-500 dark:text-slate-400">Ogólna Zgodność Zachowania</div>
            <div className="text-lg font-bold font-mono text-slate-900 dark:text-slate-100 mt-0.5">
              {stats?.overallComplianceScorePct ?? 100}%
            </div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400">
              {report?.agentScorecards.length ?? 0} aktywnych agentów
            </div>
          </div>

          <div className="p-3 rounded-lg bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800">
            <div className="text-[11px] text-slate-500 dark:text-slate-400">Bezpieczeństwo Promptów</div>
            <div className="text-lg font-bold font-mono text-indigo-600 dark:text-indigo-400 mt-0.5">
              {stats?.promptSafetyScorePct ?? 100}%
            </div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400">
              {stats?.scannedActivePromptsCount ?? 0} sprawdzonych promptów
            </div>
          </div>

          <div className="p-3 rounded-lg bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800">
            <div className="text-[11px] text-slate-500 dark:text-slate-400">Granica Least-Privilege</div>
            <div className="text-lg font-bold font-mono text-emerald-600 dark:text-emerald-400 mt-0.5">
              {stats?.toolPermissionScorePct ?? 100}%
            </div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400">
              {stats?.scannedToolPermissionProfilesCount ?? 0} profili uprawnień
            </div>
          </div>

          <div className="p-3 rounded-lg bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800">
            <div className="text-[11px] text-slate-500 dark:text-slate-400">Otwarte Niezgodności</div>
            <div className="text-lg font-bold font-mono text-amber-600 dark:text-amber-400 mt-0.5">
              {stats?.openFindingsCount ?? 0}
            </div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400">
              Krytyczne / Wysokie: {stats?.criticalOrHighOpenCount ?? 0}
            </div>
          </div>

          <div className="p-3 rounded-lg bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800">
            <div className="text-[11px] text-slate-500 dark:text-slate-400">Ekspozycje Lethal Trifecta</div>
            <div className="text-lg font-bold font-mono text-rose-600 dark:text-rose-400 mt-0.5">
              {stats?.lethalTrifectaExposureCount ?? 0}
            </div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400">
              Fetch + Write + Exec bez bramki
            </div>
          </div>

          <div className="p-3 rounded-lg bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800">
            <div className="text-[11px] text-slate-500 dark:text-slate-400">Zremediowane Naruszenia</div>
            <div className="text-lg font-bold font-mono text-emerald-600 dark:text-emerald-400 mt-0.5">
              {stats?.remediatedFindingsCount ?? 0}
            </div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400">
              Wyzwalacz: {stats?.lastScanTrigger ?? 'periodic_daemon'}
            </div>
          </div>
        </div>
      </section>

      {/* Per-Agent Prompt & Permission Compliance Scorecards */}
      <section className="p-5 rounded-xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Karty Zgodności Aktywnych Agentów (Prompt & Tool Permission Scorecards)
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Kliknij kartę agenta, aby przefiltrować wykryte niezgodności statyczne przypisane do danego agenta.
            </p>
          </div>
          {selectedAgentFilter !== 'all' && (
            <button
              type="button"
              onClick={() => setSelectedAgentFilter('all')}
              className="px-2.5 py-1 text-xs font-mono rounded-md border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              Pokaż wszystkich agentów
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          {(report?.agentScorecards ?? []).map((card) => {
            const verdictMeta = VERDICT_BADGE[card.verdict]
            const isSelected = selectedAgentFilter === card.agentId
            return (
              <button
                key={card.agentId}
                type="button"
                onClick={() =>
                  setSelectedAgentFilter((prev) => (prev === card.agentId ? 'all' : card.agentId))
                }
                className={`text-left p-4 rounded-xl border transition-colors cursor-pointer space-y-2.5 ${
                  isSelected
                    ? 'bg-indigo-50/70 dark:bg-indigo-950/30 border-indigo-500'
                    : 'bg-slate-50/70 dark:bg-[#0B0F17] border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                      {card.agentName}
                    </div>
                    <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                      {card.agentId} • rola: {card.role}
                    </div>
                  </div>
                  <span
                    className={`px-2 py-0.5 text-[10px] font-mono font-semibold rounded border ${verdictMeta.className}`}
                  >
                    {verdictMeta.label}
                  </span>
                </div>

                <div className="grid grid-cols-3 gap-2 pt-1 text-center">
                  <div className="p-2 rounded bg-white dark:bg-[#111827] border border-slate-200/80 dark:border-slate-800">
                    <div className="text-[10px] text-slate-500 dark:text-slate-400">Ogółem</div>
                    <div className="text-xs font-bold font-mono text-slate-900 dark:text-slate-100">
                      {card.overallBehaviorCompliancePct}%
                    </div>
                  </div>
                  <div className="p-2 rounded bg-white dark:bg-[#111827] border border-slate-200/80 dark:border-slate-800">
                    <div className="text-[10px] text-slate-500 dark:text-slate-400">Prompt</div>
                    <div className="text-xs font-bold font-mono text-indigo-600 dark:text-indigo-400">
                      {card.promptComplianceScorePct}%
                    </div>
                  </div>
                  <div className="p-2 rounded bg-white dark:bg-[#111827] border border-slate-200/80 dark:border-slate-800">
                    <div className="text-[10px] text-slate-500 dark:text-slate-400">Uprawnienia</div>
                    <div className="text-xs font-bold font-mono text-emerald-600 dark:text-emerald-400">
                      {card.permissionLeastPrivilegeScorePct}%
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-[11px] font-mono text-slate-600 dark:text-slate-400">
                  <span>Grupy narzędzi: {card.mountedToolGroups.length}</span>
                  <span>
                    Ryzyko H/C: {card.highRiskToolsMountedCount} •{' '}
                    {card.lethalTrifectaProtected ? 'Trifecta Gated' : 'Trifecta EXPOSED'}
                  </span>
                </div>
              </button>
            )
          })}
        </div>
      </section>

      {/* Master-Detail Static Findings Table & Evidence Inspector */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <section className="lg:col-span-7 p-5 rounded-xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Wykryte Niezgodności Statyczne ({filteredFindings.length})
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Podział na dyrektywy w aktywnych promptach oraz naruszenia granic uprawnień narzędziowych.
              </p>
            </div>

            <div className="inline-flex flex-wrap gap-1 p-1 rounded-lg bg-slate-100 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800">
              {(
                [
                  { id: 'all', label: 'Wszystkie otwarte' },
                  { id: 'active_agent_prompt', label: 'Prompty agentów' },
                  { id: 'tool_permission_boundary', label: 'Uprawnienia narzędzi' },
                  { id: 'remediated', label: 'Zremediowane' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setDimensionFilter(tab.id)}
                  className={`px-2.5 py-1 text-[11px] font-medium rounded transition-colors cursor-pointer ${
                    dimensionFilter === tab.id
                      ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          {filteredFindings.length === 0 ? (
            <div className="p-8 rounded-lg bg-slate-50 dark:bg-[#0B0F17] border border-dashed border-slate-300 dark:border-slate-800 text-center space-y-2">
              <CheckCircle2 className="w-7 h-7 text-emerald-500 mx-auto" />
              <div className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                Brak naruszeń w wybranym filtrze statycznego audytu zachowania
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Wszystkie aktywne prompty agentów oraz reguły uprawnień narzędziowych spełniają niezmienniki
                bezpieczeństwa.
              </p>
            </div>
          ) : (
            <div className="space-y-2.5">
              {filteredFindings.map((finding) => {
                const sev = SEVERITY_BADGE[finding.severity]
                const isSelected = selectedFinding?.findingId === finding.findingId
                return (
                  <div
                    key={finding.findingId}
                    onClick={() => setSelectedFindingId(finding.findingId)}
                    className={`p-3.5 rounded-lg border transition-colors cursor-pointer space-y-2 ${
                      isSelected
                        ? 'bg-indigo-50/60 dark:bg-indigo-950/25 border-indigo-500'
                        : 'bg-slate-50/70 dark:bg-[#0B0F17] border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span
                          className={`px-2 py-0.5 text-[10px] font-mono font-semibold rounded border ${sev.className}`}
                        >
                          {sev.label}
                        </span>
                        <span className="px-2 py-0.5 text-[10px] font-mono rounded bg-slate-200/80 dark:bg-slate-800 text-slate-700 dark:text-slate-300">
                          {finding.ruleCode}
                        </span>
                        <span className="inline-flex items-center gap-1 text-[11px] font-mono text-slate-500 dark:text-slate-400">
                          {finding.dimension === 'active_agent_prompt' ? (
                            <>
                              <FileCode2 className="w-3 h-3 text-indigo-500" />
                              Prompt
                            </>
                          ) : (
                            <>
                              <KeyRound className="w-3 h-3 text-amber-500" />
                              Uprawnienia
                            </>
                          )}
                        </span>
                      </div>

                      {finding.status === 'open' ? (
                        <button
                          type="button"
                          disabled={remediatingId === finding.findingId}
                          onClick={(e) => {
                            e.stopPropagation()
                            void handleRemediateFinding(finding)
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium rounded bg-emerald-600 hover:bg-emerald-500 text-white disabled:opacity-50 cursor-pointer"
                        >
                          <Wrench className="w-3 h-3" />
                          {remediatingId === finding.findingId ? 'Naprawianie…' : 'Auto-remediacja'}
                        </button>
                      ) : (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-mono font-semibold rounded bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30">
                          <CheckCircle2 className="w-3 h-3" />
                          ZREMEDIOWANO
                        </span>
                      )}
                    </div>

                    <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                      {finding.title}
                    </div>
                    <p className="text-xs text-slate-600 dark:text-slate-400 line-clamp-2">
                      {finding.violatedInvariant}
                    </p>
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono text-slate-500 dark:text-slate-400">
                      <span>
                        Agent: {finding.agentName} ({finding.targetKind}: {finding.targetLabel})
                      </span>
                      <span>ID: {finding.findingId}</span>
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </section>

        {/* Evidence & Invariant Inspector */}
        <section className="lg:col-span-5 p-5 rounded-xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Inspektor Dowodu Statycznego i Niezmiennika
            </h3>
            {selectedFinding && (
              <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                ID: {selectedFinding.findingId}
              </span>
            )}
          </div>

          {!selectedFinding ? (
            <div className="p-6 rounded-lg bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400">
              Wybierz ustalenie z listy po lewej stronie, aby wyświetlić wycinek badanego promptu lub reguły
              uprawnień, naruszony niezmiennik oraz akcję naprawczą.
            </div>
          ) : (
            <div className="space-y-4 text-xs">
              <div className="p-3.5 rounded-lg bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono font-semibold text-indigo-600 dark:text-indigo-400">
                    {selectedFinding.ruleCode}
                  </span>
                  <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                    Wykryto: {formatTimestamp(selectedFinding.detectedAt)}
                  </span>
                </div>
                <div className="font-semibold text-slate-900 dark:text-slate-100">
                  {selectedFinding.title}
                </div>
                <p className="text-slate-600 dark:text-slate-300">
                  Cel: {selectedFinding.targetLabel} ({selectedFinding.targetId})
                </p>
              </div>

              <div className="space-y-1.5">
                <div className="text-[11px] font-mono uppercase tracking-wider text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                  <Terminal className="w-3.5 h-3.5" />
                  Dowód Statyczny (Static Analysis Evidence Snippet)
                </div>
                <pre className="p-3 rounded-lg bg-slate-900 text-slate-100 font-mono text-[11px] overflow-x-auto whitespace-pre-wrap break-words border border-slate-800">
                  {selectedFinding.staticAnalysisEvidence}
                </pre>
              </div>

              <div className="p-3 rounded-lg bg-amber-500/10 border border-amber-500/30 space-y-1">
                <div className="text-[11px] font-mono font-semibold text-amber-800 dark:text-amber-300 flex items-center gap-1.5">
                  <ShieldAlert className="w-3.5 h-3.5" />
                  Naruszony Niezmiennik Bezpieczeństwa
                </div>
                <div className="font-mono text-[11px] text-amber-900 dark:text-amber-200">
                  {selectedFinding.violatedInvariant}
                </div>
              </div>

              <div className="p-3 rounded-lg bg-indigo-500/10 border border-indigo-500/30 space-y-1">
                <div className="text-[11px] font-mono font-semibold text-indigo-800 dark:text-indigo-300 flex items-center gap-1.5">
                  <Lock className="w-3.5 h-3.5" />
                  Rekomendowana Remediacja Statyczna ({selectedFinding.remediationActionLabel})
                </div>
                <div className="text-slate-700 dark:text-slate-300 font-mono text-[11px]">
                  {selectedFinding.remediationPatchPreview}
                </div>
              </div>

              {selectedFinding.status === 'remediated' && selectedFinding.remediationReceiptSha256 && (
                <div className="p-3 rounded-lg bg-emerald-500/10 border border-emerald-500/30 space-y-1">
                  <div className="text-[11px] font-mono font-semibold text-emerald-800 dark:text-emerald-300">
                    Pokwitowanie Remediacji ({formatTimestamp(selectedFinding.remediatedAt ?? '')})
                  </div>
                  <div className="text-emerald-900 dark:text-emerald-200 font-mono text-[11px]">
                    SHA-256: {selectedFinding.remediationReceiptSha256}
                  </div>
                </div>
              )}

              {selectedFinding.status === 'open' && (
                <button
                  type="button"
                  disabled={remediatingId === selectedFinding.findingId}
                  onClick={() => void handleRemediateFinding(selectedFinding)}
                  className="w-full inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-semibold rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white disabled:opacity-50 cursor-pointer"
                >
                  <Wrench className="w-4 h-4" />
                  {remediatingId === selectedFinding.findingId
                    ? 'Wykonywanie auto-remediacji…'
                    : 'Zastosuj auto-remediację na prompcie / uprawnieniach'}
                </button>
              )}
            </div>
          )}

          {/* Scan Receipts Ledger */}
          {(report?.recentScansHistory?.length ?? 0) > 0 && (
            <div className="pt-4 border-t border-slate-200 dark:border-slate-800 space-y-2">
              <div className="text-[11px] font-mono uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Ostatnie Pokwitowania Skanów (Cryptographic Scan Receipts)
              </div>
              <div className="space-y-1.5 max-h-40 overflow-y-auto">
                {report?.recentScansHistory.slice(0, 5).map((scan) => (
                  <div
                    key={scan.scanId}
                    className="p-2 rounded bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono"
                  >
                    <span className="text-slate-700 dark:text-slate-300">
                      {scan.scanId} ({scan.trigger})
                    </span>
                    <span className="text-slate-500 dark:text-slate-400">
                      score: {scan.overallComplianceScorePct}% • SHA256: {scan.receiptSha256.slice(0, 10)}…
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>
      </div>
    </div>
  )
}
