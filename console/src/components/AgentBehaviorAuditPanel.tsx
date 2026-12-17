import { __t } from '../lib/i18n'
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
    label: __t('zgodny-compliant-hsijg8'),
    className:
      'bg-ok/15 text-ok border-ok/30',
  },
  warning: {
    label: __t('ostrzezenie-warning-16kl17'),
    className:
      'bg-warn/15 text-warn border-warn/30',
  },
  non_compliant: {
    label: __t('niezgodny-non-compliant-lfznjk'),
    className:
      'bg-danger/15 text-danger border-danger/30',
  },
}

const SEVERITY_BADGE: Record<
  AgentBehaviorAuditFinding['severity'],
  { label: string; className: string }
> = {
  critical: {
    label: 'CRITICAL',
    className:
      'bg-danger/15 text-danger border-danger/30',
  },
  high: {
    label: 'HIGH',
    className:
      'bg-warn/15 text-warn border-warn/30',
  },
  medium: {
    label: 'MEDIUM',
    className:
      'bg-accent/15 text-accent border-accent/30',
  },
  low: {
    label: 'LOW',
    className:
      'bg-raised/15 text-ink border-line/30',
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
      setError(err instanceof Error ? err.message : __t('nie-udalo-sie-pobrac-raportu-r6jtnt'))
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
        __t('zakonczono-statyczny-audyt-zachowania-agentow-zqtinv', { 0: scanned.summary.scannedActivePromptsCount, 1: scanned.summary.scannedToolPermissionProfilesCount, 2: scanned.summary.overallComplianceScorePct }),
      )
      onAuditUpdated?.()
    } catch (err) {
      setError(err instanceof Error ? err.message : __t('nie-udalo-sie-uruchomic-skanu-qqekim'))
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
      setFeedback(__t('zaktualizowano-konfiguracje-okresowego-audytora--6ee1u9', { 0: description }))
      onAuditUpdated?.()
    } catch (err) {
      setError(err instanceof Error ? err.message : __t('nie-udalo-sie-zapisac-konfiguracji-fq5y7h'))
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
        __t('naprawiono-naruszenie-0-na-celu-l1dt52', { 0: finding.ruleCode, 1: outcome.updatedTargetId, 2: finding.remediationActionLabel }),
      )
      onAuditUpdated?.()
    } catch (err) {
      setError(err instanceof Error ? err.message : __t('nie-udalo-sie-wykonac-auto-lev95m'))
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
      <div className="p-6 rounded-xl bg-surface border border-line text-xs text-muted-ink">
        {__t('ladowanie-modulu-statycznego-audytu-zachowania-8351wq')}</div>
    )
  }

  const stats = report?.summary
  const config = report?.config
  const latestReceipt = report?.recentScansHistory?.[0] ?? null

  return (
    <div className="space-y-6" data-testid="agent-behavior-audit-panel">
      {error && (
        <div className="p-3.5 rounded-lg bg-danger/10 border border-danger/30 text-xs text-ink flex items-center justify-between gap-3">
          <span>{error}</span>
          <button
            type="button"
            onClick={() => setError(null)}
            className="text-xs font-mono underline cursor-pointer"
          >
            {__t('zamknij-0pdbt5')}</button>
        </div>
      )}

      {feedback && (
        <div className="p-3.5 rounded-lg bg-ok/10 border border-ok/30 text-xs text-ink flex items-center justify-between gap-3">
          <span>{feedback}</span>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="text-xs font-mono underline cursor-pointer"
          >
            OK
          </button>
        </div>
      )}

      {/* Top Periodic Daemon Header & Summary Metrics */}
      <section className="p-5 rounded-xl bg-surface border border-line space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md text-xs font-mono font-semibold bg-accent/15 text-ink border border-accent/30">
                <ShieldCheck className="w-3.5 h-3.5" />
                STATIC COMPLIANCE ENGINE
              </span>
              <span
                className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md text-xs font-mono font-semibold border ${
                  config?.enabled
                    ? 'bg-ok/15 text-ok border-ok/30'
                    : 'bg-raised text-ink border-line'
                }`}
              >
                <Activity className="w-3 h-3" />
                {config?.enabled
                  ? __t('periodic-daemon-aktywny-co-0-x2siht', { 0: config.intervalSeconds })
                  : __t('periodic-daemon-wstrzymany-j5v7ka')}
              </span>
              {latestReceipt && (
                <span className="text-xs font-mono text-muted-ink">
                  SHA-256: {latestReceipt.receiptSha256.slice(0, 16)}…
                </span>
              )}
            </div>
            <h2 className="text-base font-semibold text-ink">
              {__t('automated-agent-behavior-audit-statyczna-c0q29v')}</h2>
            <p className="text-xs text-ink max-w-3xl">
              {__t('okresowy-audytor-statyczny-weryfikuje-aktywne-0ue61n')}</p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={updatingConfig}
              onClick={() =>
                void handleToggleConfigFlag(
                  { enabled: !config?.enabled },
                  !config?.enabled ? __t('wlaczono-okresowy-daemon-6anb8b') : __t('wstrzymano-okresowy-daemon-4209l6'),
                )
              }
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-line hover:bg-raised disabled:grayscale disabled:cursor-not-allowed cursor-pointer"
            >
              <Clock className="w-3.5 h-3.5" />
              {config?.enabled ? __t('wstrzymaj-daemon-2xm6mc') : __t('wlacz-daemon-9qtudi')}
            </button>

            <select
              aria-label={__t('interwal-okresowego-audytu-zachowania-agentow-uzo4tc')}
              disabled={updatingConfig}
              value={config?.intervalSeconds ?? 25}
              onChange={(e) =>
                void handleToggleConfigFlag(
                  { intervalSeconds: Number(e.target.value) },
                  __t('interwal-ustawiony-na-0-s-dta1ec', { 0: e.target.value }),
                )
              }
              className="px-2.5 py-1.5 text-xs font-mono rounded-md bg-raised border border-line"
            >
              <option value={15}>{__t('co-15s-my8wbs')}</option>
              <option value={25}>{__t('co-25s-24ghnt')}</option>
              <option value={30}>{__t('co-30s-a86mn3')}</option>
              <option value={45}>{__t('co-45s-xusydf')}</option>
              <option value={60}>{__t('co-60s-ruxr4o')}</option>
              <option value={120}>{__t('co-120s-gc96lj')}</option>
            </select>

            <button
              type="button"
              disabled={scanning}
              onClick={() => void handleRunStaticScan()}
              data-testid="run-behavior-audit-scan-btn"
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-md bg-accent hover:bg-accent text-on-accent disabled:grayscale disabled:cursor-not-allowed cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${scanning ? 'animate-spin' : ''}`} />
              {scanning ? __t('skanowanie-statyczne-eiqep4') : __t('uruchom-skan-statyczny-teraz-6vonw6')}
            </button>
          </div>
        </div>

        {/* Guardrail policy toggles */}
        <div className="pt-3 border-t border-line flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex flex-wrap items-center gap-4">
            <label className="inline-flex items-center gap-2 cursor-pointer text-ink">
              <input aria-label={__t('interwal-okresowego-audytu-zachowania-agentow-uzo4tc')}
                type="checkbox"
                checked={Boolean(config?.enforceUntrustedDataFencing)}
                disabled={updatingConfig}
                onChange={(e) =>
                  void handleToggleConfigFlag(
                    { enforceUntrustedDataFencing: e.target.checked },
                    __t('wymuszanie-grodzenia-untrusted-content-w-hji2kn'),
                  )
                }
                className="rounded border-line"
              />
              <span>{__t('wymuszaj-untrusted-data-fencing-untrusted-fexhuq')}</span>
            </label>

            <label className="inline-flex items-center gap-2 cursor-pointer text-ink">
              <input
                type="checkbox"
                checked={Boolean(config?.autoClampOverprivilegedBundles)}
                disabled={updatingConfig}
                onChange={(e) =>
                  void handleToggleConfigFlag(
                    { autoClampOverprivilegedBundles: e.target.checked },
                    __t('automatyczne-przycinanie-nadmiarowych-pakietow-n-z9pw5x'),
                  )
                }
                className="rounded border-line"
              />
              <span>{__t('wymuszaj-least-privilege-tool-boundary-r3gj9h')}</span>
            </label>
          </div>

          <div className="text-xs font-mono text-muted-ink">
            {__t('cykle-skanowania-370yz5')}{' '}{stats?.totalPeriodicScansCount ?? 0} {__t('ostatni-skan-2bsnji')}{' '}
            {stats?.lastScanAt ? formatTimestamp(stats.lastScanAt) : __t('brak-vgti7p')}
          </div>
        </div>

        {/* Summary KPI Strip */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 pt-1">
          <div className="p-3 rounded-lg bg-raised border border-line">
            <div className="text-xs text-muted-ink">{__t('ogolna-zgodnosc-zachowania-dfj9rb')}</div>
            <div className="text-lg font-bold font-mono text-ink mt-0.5">
              {stats?.overallComplianceScorePct ?? 100}%
            </div>
            <div className="text-xs text-muted-ink">
              {report?.agentScorecards.length ?? 0} {__t('aktywnych-agentow-xm20yi')}{' '}</div>
          </div>

          <div className="p-3 rounded-lg bg-raised border border-line">
            <div className="text-xs text-muted-ink">{__t('bezpieczenstwo-promptow-oi0ryz')}</div>
            <div className="text-lg font-bold font-mono text-accent mt-0.5">
              {stats?.promptSafetyScorePct ?? 100}%
            </div>
            <div className="text-xs text-muted-ink">
              {stats?.scannedActivePromptsCount ?? 0} {__t('sprawdzonych-promptow-nlvru7')}{' '}</div>
          </div>

          <div className="p-3 rounded-lg bg-raised border border-line">
            <div className="text-xs text-muted-ink">{__t('granica-least-privilege-e0dlbt')}</div>
            <div className="text-lg font-bold font-mono text-ok mt-0.5">
              {stats?.toolPermissionScorePct ?? 100}%
            </div>
            <div className="text-xs text-muted-ink">
              {stats?.scannedToolPermissionProfilesCount ?? 0} {__t('profili-uprawnien-z04z83')}{' '}</div>
          </div>

          <div className="p-3 rounded-lg bg-raised border border-line">
            <div className="text-xs text-muted-ink">{__t('otwarte-niezgodnosci-anrs11')}</div>
            <div className="text-lg font-bold font-mono text-warn mt-0.5">
              {stats?.openFindingsCount ?? 0}
            </div>
            <div className="text-xs text-muted-ink">
              {__t('krytyczne-wysokie-9os4py')}{' '}{stats?.criticalOrHighOpenCount ?? 0}
            </div>
          </div>

          <div className="p-3 rounded-lg bg-raised border border-line">
            <div className="text-xs text-muted-ink">{__t('ekspozycje-lethal-trifecta-kysup6')}</div>
            <div className="text-lg font-bold font-mono text-danger mt-0.5">
              {stats?.lethalTrifectaExposureCount ?? 0}
            </div>
            <div className="text-xs text-muted-ink">
              {__t('fetch-write-exec-bez-bramki-3tb7o6')}</div>
          </div>

          <div className="p-3 rounded-lg bg-raised border border-line">
            <div className="text-xs text-muted-ink">{__t('zremediowane-naruszenia-2jeugx')}</div>
            <div className="text-lg font-bold font-mono text-ok mt-0.5">
              {stats?.remediatedFindingsCount ?? 0}
            </div>
            <div className="text-xs text-muted-ink">
              {__t('wyzwalacz-1z3pp3')}{' '}{stats?.lastScanTrigger ?? 'periodic_daemon'}
            </div>
          </div>
        </div>
      </section>

      {/* Per-Agent Prompt & Permission Compliance Scorecards */}
      <section className="p-5 rounded-xl bg-surface border border-line space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold text-ink">
              {__t('karty-zgodnosci-aktywnych-agentow-prompt-mgfdqa')}</h3>
            <p className="text-xs text-muted-ink">
              {__t('kliknij-karte-agenta-aby-przefiltrowac-3st2aq')}</p>
          </div>
          {selectedAgentFilter !== 'all' && (
            <button
              type="button"
              onClick={() => setSelectedAgentFilter('all')}
              className="px-2.5 py-1 text-xs font-mono rounded-md border border-line hover:bg-raised cursor-pointer"
            >
              {__t('pokaz-wszystkich-agentow-3k3ylo')}</button>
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
                    ? 'bg-accent-soft/70 border-accent'
                    : 'bg-raised/70 border-line hover:border-line'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="text-xs font-semibold text-ink">
                      {card.agentName}
                    </div>
                    <div className="text-xs font-mono text-muted-ink">
                      {card.agentId} {__t('rola-f4luxj')}{' '}{card.role}
                    </div>
                  </div>
                  <span
                    className={`px-2 py-0.5 text-micro font-mono font-semibold rounded border ${verdictMeta.className}`}
                  >
                    {verdictMeta.label}
                  </span>
                </div>

                <div className="grid grid-cols-3 gap-2 pt-1 text-center">
                  <div className="p-2 rounded bg-surface border border-line/80">
                    <div className="text-micro text-muted-ink">{__t('ogolem-jvrj10')}</div>
                    <div className="text-xs font-bold font-mono text-ink">
                      {card.overallBehaviorCompliancePct}%
                    </div>
                  </div>
                  <div className="p-2 rounded bg-surface border border-line/80">
                    <div className="text-micro text-muted-ink">{__t('prompt-lmzxp7')}</div>
                    <div className="text-xs font-bold font-mono text-accent">
                      {card.promptComplianceScorePct}%
                    </div>
                  </div>
                  <div className="p-2 rounded bg-surface border border-line/80">
                    <div className="text-micro text-muted-ink">{__t('uprawnienia-7pcr2q')}</div>
                    <div className="text-xs font-bold font-mono text-ok">
                      {card.permissionLeastPrivilegeScorePct}%
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-xs font-mono text-ink">
                  <span>{__t('grupy-narzedzi-suq5nd')}{' '}{card.mountedToolGroups.length}</span>
                  <span>
                    {__t('ryzyko-h-c-z0ocmd')}{' '}{card.highRiskToolsMountedCount} •{' '}
                    {card.lethalTrifectaProtected ? __t('trifecta-gated-g8s7ra') : __t('trifecta-exposed-925nwn')}
                  </span>
                </div>
              </button>
            )
          })}
        </div>
      </section>

      {/* Master-Detail Static Findings Table & Evidence Inspector */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <section className="lg:col-span-7 p-5 rounded-xl bg-surface border border-line space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-semibold text-ink">
                {__t('wykryte-niezgodnosci-statyczne-d711ht')}{filteredFindings.length})
              </h3>
              <p className="text-xs text-muted-ink">
                {__t('podzial-na-dyrektywy-w-aktywnych-bwgul4')}</p>
            </div>

            <div className="inline-flex flex-wrap gap-1 p-1 rounded-lg bg-raised border border-line">
              {(
                [
                  { id: 'all', label: __t('wszystkie-otwarte-zwy47k') },
                  { id: 'active_agent_prompt', label: __t('prompty-agentow-lga0fl') },
                  { id: 'tool_permission_boundary', label: __t('uprawnienia-narzedzi-if33m7') },
                  { id: 'remediated', label: __t('zremediowane-cf85in') },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setDimensionFilter(tab.id)}
                  className={`px-2.5 py-1 text-xs font-medium rounded transition-colors cursor-pointer ${
                    dimensionFilter === tab.id
                      ? 'bg-surface text-ink shadow-xs'
                      : 'text-ink hover:text-ink'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          {filteredFindings.length === 0 ? (
            <div className="p-8 rounded-lg bg-raised border border-dashed border-line text-center space-y-2">
              <CheckCircle2 className="w-7 h-7 text-ok mx-auto" />
              <div className="text-xs font-semibold text-ink">
                {__t('brak-naruszen-w-wybranym-filtrze-q62un7')}</div>
              <p className="text-xs text-muted-ink">
                {__t('wszystkie-aktywne-prompty-agentow-oraz-hjmnia')}</p>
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
                        ? 'bg-accent-soft/60 border-accent'
                        : 'bg-raised/70 border-line hover:border-line'
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span
                          className={`px-2 py-0.5 text-micro font-mono font-semibold rounded border ${sev.className}`}
                        >
                          {sev.label}
                        </span>
                        <span className="px-2 py-0.5 text-micro font-mono rounded bg-raised/80 text-ink">
                          {finding.ruleCode}
                        </span>
                        <span className="inline-flex items-center gap-1 text-xs font-mono text-muted-ink">
                          {finding.dimension === 'active_agent_prompt' ? (
                            <>
                              <FileCode2 className="w-3 h-3 text-accent" />
                              {__t('prompt-lmzxp7')}{' '}</>
                          ) : (
                            <>
                              <KeyRound className="w-3 h-3 text-warn" />
                              {__t('uprawnienia-7pcr2q')}{' '}</>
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
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded bg-ok hover:bg-ok text-on-accent disabled:grayscale disabled:cursor-not-allowed cursor-pointer"
                        >
                          <Wrench className="w-3 h-3" />
                          {remediatingId === finding.findingId ? __t('ui.remediating') : __t('ui.autoRemediation')}
                        </button>
                      ) : (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 text-micro font-mono font-semibold rounded bg-ok/15 text-ink border border-ok/30">
                          <CheckCircle2 className="w-3 h-3" />
                          ZREMEDIOWANO
                        </span>
                      )}
                    </div>

                    <div className="text-xs font-semibold text-ink">
                      {finding.title}
                    </div>
                    <p className="text-xs text-ink line-clamp-2">
                      {finding.violatedInvariant}
                    </p>
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-mono text-muted-ink">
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
        <section className="lg:col-span-5 p-5 rounded-xl bg-surface border border-line space-y-4">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-ink">
              {__t('inspektor-dowodu-statycznego-i-niezmiennika-rlka7s')}</h3>
            {selectedFinding && (
              <span className="text-xs font-mono text-muted-ink">
                ID: {selectedFinding.findingId}
              </span>
            )}
          </div>

          {!selectedFinding ? (
            <div className="p-6 rounded-lg bg-raised border border-line text-xs text-muted-ink">
              {__t('wybierz-ustalenie-z-listy-po-w9zfhj')}</div>
          ) : (
            <div className="space-y-4 text-xs">
              <div className="p-3.5 rounded-lg bg-raised border border-line space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono font-semibold text-accent">
                    {selectedFinding.ruleCode}
                  </span>
                  <span className="font-mono text-xs text-muted-ink">
                    {__t('wykryto-3cp778')}{' '}{formatTimestamp(selectedFinding.detectedAt)}
                  </span>
                </div>
                <div className="font-semibold text-ink">
                  {selectedFinding.title}
                </div>
                <p className="text-ink">
                  {__t('cel-4sqann')}{' '}{selectedFinding.targetLabel} ({selectedFinding.targetId})
                </p>
              </div>

              <div className="space-y-1.5">
                <div className="text-xs font-mono uppercase tracking-wider text-muted-ink flex items-center gap-1.5">
                  <Terminal className="w-3.5 h-3.5" />
                  {__t('dowod-statyczny-static-analysis-evidence-2m9x9e')}{' '}</div>
                <pre tabIndex={0} className="p-3 rounded-lg bg-raised text-ink font-mono text-xs overflow-x-auto whitespace-pre-wrap break-words border border-line-strong">
                  {selectedFinding.staticAnalysisEvidence}
                </pre>
              </div>

              <div className="p-3 rounded-lg bg-warn/10 border border-warn/30 space-y-1">
                <div className="text-xs font-mono font-semibold text-warn flex items-center gap-1.5">
                  <ShieldAlert className="w-3.5 h-3.5" />
                  {__t('naruszony-niezmiennik-bezpieczenstwa-gjgkxf')}{' '}</div>
                <div className="font-mono text-xs text-warn">
                  {selectedFinding.violatedInvariant}
                </div>
              </div>

              <div className="p-3 rounded-lg bg-accent/10 border border-accent/30 space-y-1">
                <div className="text-xs font-mono font-semibold text-accent flex items-center gap-1.5">
                  <Lock className="w-3.5 h-3.5" />
                  {__t('rekomendowana-remediacja-statyczna-bxb63a')}{selectedFinding.remediationActionLabel})
                </div>
                <div className="text-ink font-mono text-xs">
                  {selectedFinding.remediationPatchPreview}
                </div>
              </div>

              {selectedFinding.status === 'remediated' && selectedFinding.remediationReceiptSha256 && (
                <div className="p-3 rounded-lg bg-ok/10 border border-ok/30 space-y-1">
                  <div className="text-xs font-mono font-semibold text-ok">
                    {__t('pokwitowanie-remediacji-5q2y1l')}{formatTimestamp(selectedFinding.remediatedAt ?? '')})
                  </div>
                  <div className="text-ok font-mono text-xs">
                    SHA-256: {selectedFinding.remediationReceiptSha256}
                  </div>
                </div>
              )}

              {selectedFinding.status === 'open' && (
                <button
                  type="button"
                  disabled={remediatingId === selectedFinding.findingId}
                  onClick={() => void handleRemediateFinding(selectedFinding)}
                  className="w-full inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-semibold rounded-lg bg-ok hover:bg-ok text-on-accent disabled:grayscale disabled:cursor-not-allowed cursor-pointer"
                >
                  <Wrench className="w-4 h-4" />
                  {remediatingId === selectedFinding.findingId
                    ? __t('wykonywanie-auto-remediacji-ncj80x')
                    : __t('zastosuj-auto-remediacje-na-prompcie-gmj5pg')}
                </button>
              )}
            </div>
          )}

          {/* Scan Receipts Ledger */}
          {(report?.recentScansHistory?.length ?? 0) > 0 && (
            <div className="pt-4 border-t border-line space-y-2">
              <div className="text-xs font-mono uppercase tracking-wider text-muted-ink">
                {__t('ostatnie-pokwitowania-skanow-cryptographic-scan-5hji28')}</div>
              <div className="space-y-1.5 max-h-40 overflow-y-auto">
                {report?.recentScansHistory.slice(0, 5).map((scan) => (
                  <div
                    key={scan.scanId}
                    className="p-2 rounded bg-raised border border-line flex flex-wrap items-center justify-between gap-2 text-xs font-mono"
                  >
                    <span className="text-ink">
                      {scan.scanId} ({scan.trigger})
                    </span>
                    <span className="text-muted-ink">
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
