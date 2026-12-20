import { Check, Coins, Copy, Key, Lock, RefreshCw, Trash2, X } from 'lucide-react'
import { type FormEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react'

import { apiRequest, copyTextSafe, formatRelativeSeconds, formatTimestamp } from '../lib/api'
import { ListState, safeErrorMessage } from '../components/ListState'
import {
  HOST_CONFIGS,
  buildMcpEndpoint,
  hostConfigById,
  parseActiveTasks,
  parseAgentAccess,
  parseAgentBudgets,
  parseApprovals,
  parseCostRows,
  parseEvents,
  parseMcpSessions,
  parseTraceErrors,
  type AgentBudgetMode,
  type AgentBudgetPeriod,
  type AgentBudgetRow,
  type AgentBudgetState,
  type AgentCostRow,
  type AgentEvents,
  type AgentMcpSession,
  type AgentTask,
  type AgentToken,
  type AgentTraceError,
  type AgentAccess,
  type AgentApprovals,
  type AgentBudgets,
} from '../lib/agent-panel'
import { __t, formatNumber } from '../lib/i18n'
import type { NavSection } from '../types'

interface AgentPanelViewProps {
  refreshSignal: number
  isAdmin: boolean
  onNavigate?: (section: NavSection, entityId?: string) => void
}

interface AgentPanelData {
  access: AgentAccess
  budgets: AgentBudgets
  costs: AgentCostRow[]
  approvals: AgentApprovals
  tasks: AgentTask[]
  sessions: AgentMcpSession[]
  events: AgentEvents
  errors: AgentTraceError[]
}

const headerButton =
  'inline-flex min-h-[34px] items-center justify-center gap-1.5 rounded-md border border-line bg-surface px-3 py-1.5 text-xs font-semibold text-ink transition-colors hover:bg-raised focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent'
const primaryButton =
  'inline-flex min-h-[34px] items-center justify-center gap-1.5 rounded-md border border-accent bg-accent-soft px-3 py-1.5 text-xs font-semibold text-ink transition-colors hover:border-accent hover:bg-accent/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:cursor-not-allowed disabled:opacity-50'
const fieldClass =
  'mt-1 h-9 w-full min-w-0 rounded-md border border-line bg-void px-2.5 text-sm text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent'
const labelClass = 'block text-xs font-semibold uppercase tracking-wide text-muted-ink'
const sectionClass = 'min-w-0 space-y-3 rounded-lg border border-line bg-surface p-4'
const tableWrapClass = 'overflow-x-auto rounded-md border border-line focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent'

function formatUsd(value: number | null): string {
  if (value === null) return '—'
  const rounded = Math.abs(value) >= 1 ? value.toFixed(2) : value.toFixed(6).replace(/0+$/, '').replace(/\.$/, '')
  return `$${rounded}`
}

function ProgressBar({ pct, label, state }: { pct: number; label: string; state?: AgentBudgetState | null }) {
  const clamped = Math.max(0, Math.min(100, Number.isFinite(pct) ? pct : 0))
  const tone = state === 'stop' ? 'bg-danger' : state === 'warning' ? 'bg-warn' : 'bg-accent'
  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(clamped)}
      className="h-2 overflow-hidden rounded-full bg-raised"
    >
      <div className={`h-full rounded-full ${tone}`} style={{ width: `${clamped}%` }} />
    </div>
  )
}

function tokenStatusKey(token: AgentToken): string {
  if (token.revokedAt) return 'agentPanel.tokenRevoked'
  if (token.expired) return 'agentPanel.tokenExpired'
  if (token.active) return 'agentPanel.tokenActive'
  return 'agentPanel.tokenInactive'
}

function budgetStateKey(state: AgentBudgetState): string {
  if (state === 'ok') return 'costs.budget.stateOk'
  if (state === 'warning') return 'costs.budget.stateWarning'
  return 'costs.budget.stateStop'
}

function budgetStateBox(state: AgentBudgetState): string {
  if (state === 'ok') return 'border-ok/60 bg-ok/20 text-ink'
  if (state === 'warning') return 'border-warn/60 bg-warn/20 text-ink'
  return 'border-danger/70 bg-danger/20 text-ink'
}

function periodLabel(period: AgentBudgetPeriod): string {
  if (period === 'day') return __t('costs.tokenBudgets.period.day')
  if (period === 'week') return __t('costs.tokenBudgets.period.week')
  return __t('costs.tokenBudgets.period.month')
}

function modeLabel(mode: AgentBudgetMode): string {
  if (mode === 'report') return __t('costs.tokenBudgets.mode.report')
  return __t('costs.tokenBudgets.mode.enforce')
}

function taskStatusLabel(status: string): string {
  if (status === 'working') return __t('tasks.status.working')
  if (status === 'input_required') return __t('tasks.status.input_required')
  return status
}

function isRecentSession(lastSeenAt: string | null): boolean {
  if (!lastSeenAt) return false
  const ms = Date.parse(lastSeenAt)
  return Number.isFinite(ms) && Date.now() - ms <= 5 * 60 * 1000
}

function truncateRedisId(value: string): string {
  return value.length > 28 ? `${value.slice(0, 12)}…${value.slice(-10)}` : value
}

export function AgentPanelView({ refreshSignal, isAdmin, onNavigate }: AgentPanelViewProps) {
  const [data, setData] = useState<AgentPanelData | null>(null)
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)
  const [feedback, setFeedback] = useState<string | null>(null)
  const [busyAction, setBusyAction] = useState<string | null>(null)

  const [selectedTokenId, setSelectedTokenId] = useState('')
  const [selectedHostId, setSelectedHostId] = useState(HOST_CONFIGS[0]!.id)
  const [revokeConfirm, setRevokeConfirm] = useState(false)

  const [tokenLabel, setTokenLabel] = useState('')
  const [tokenRole, setTokenRole] = useState<'agent' | 'admin'>('agent')
  const [tokenProfile, setTokenProfile] = useState('')
  const [tokenScopes, setTokenScopes] = useState<string[]>(['mcp:call'])
  const [minted, setMinted] = useState<{ token: string; label: string } | null>(null)

  const loadedRef = useRef(false)

  const loadData = useCallback(async () => {
    if (!isAdmin) return
    if (!loadedRef.current) setLoading(true)
    setLoadError(null)
    try {
      const [accessRaw, budgetsRaw, costsRaw, oobRaw, tasksRaw, sessionsRaw, subsRaw, deliveriesRaw, tracesRaw] =
        await Promise.all([
          apiRequest<unknown>('/api/access'),
          apiRequest<unknown>('/api/token-budgets').catch(() => null),
          apiRequest<unknown>('/api/costs').catch(() => null),
          apiRequest<unknown>('/api/consents/oob?all=1').catch(() => null),
          apiRequest<unknown>('/api/tasks?jobFilter=active&jobLimit=20').catch(() => null),
          apiRequest<unknown>('/api/mcp/sessions').catch(() => null),
          apiRequest<unknown>('/api/events/subscriptions').catch(() => null),
          apiRequest<unknown>('/api/events/deliveries?limit=10').catch(() => null),
          apiRequest<unknown>('/api/traces?status=error&limit=100').catch(() => null),
        ])
      setData({
        access: parseAgentAccess(accessRaw),
        budgets: parseAgentBudgets(budgetsRaw),
        costs: parseCostRows(costsRaw),
        approvals: parseApprovals(oobRaw),
        tasks: parseActiveTasks(tasksRaw),
        sessions: parseMcpSessions(sessionsRaw),
        events: parseEvents(subsRaw, deliveriesRaw),
        errors: parseTraceErrors(tracesRaw),
      })
      loadedRef.current = true
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : __t('agentPanel.loadingError'))
    } finally {
      setLoading(false)
    }
  }, [isAdmin])

  useEffect(() => {
    if (!isAdmin) {
      setLoading(false)
      return
    }
    void loadData()
  }, [isAdmin, loadData, refreshSignal])

  useEffect(() => {
    if (!data) return
    if (!selectedTokenId || !data.access.tokens.some((token) => token.id === selectedTokenId)) {
      const firstActive = data.access.tokens.find((token) => token.active) ?? data.access.tokens[0]
      setSelectedTokenId(firstActive?.id ?? '')
    }
  }, [data, selectedTokenId])

  const selectedToken = useMemo(
    () => data?.access.tokens.find((token) => token.id === selectedTokenId) ?? null,
    [data, selectedTokenId],
  )
  const selectedBudget: AgentBudgetRow | null = useMemo(
    () => data?.budgets.items.find((row) => row.tokenId === selectedTokenId) ?? null,
    [data, selectedTokenId],
  )
  const selectedCost = useMemo(
    () => data?.costs.find((row) => row.tokenId === selectedTokenId && !row.unattributed) ?? null,
    [data, selectedTokenId],
  )
  const pendingApprovals = useMemo(
    () =>
      selectedToken
        ? (data?.approvals.items.filter(
            (item) => item.status === 'pending' && item.tokenId === selectedToken.id,
          ) ?? [])
        : [],
    [data, selectedToken],
  )
  const tokenSessions = useMemo(
    () => (selectedToken ? (data?.sessions.filter((session) => session.tokenId === selectedToken.id) ?? []) : []),
    [data, selectedToken],
  )
  const tokenErrors = useMemo(
    () => (selectedToken ? (data?.errors.filter((entry) => entry.tokenId === selectedToken.id) ?? []) : []),
    [data, selectedToken],
  )
  const hostConfig = useMemo(() => {
    const spec = hostConfigById(selectedHostId) ?? HOST_CONFIGS[0]!
    const baseUrl =
      data?.access.mcpHttpBaseUrl ||
      (typeof window !== 'undefined' ? `${window.location.origin}/mcp` : '/mcp')
    const profile = selectedToken?.mcpProfile || 'gateway'
    const endpoint = buildMcpEndpoint(baseUrl, profile)
    return { spec, endpoint, profile, config: spec.build(endpoint) }
  }, [data, selectedHostId, selectedToken])

  function toggleScope(scope: string) {
    setTokenScopes((prev) => (prev.includes(scope) ? prev.filter((item) => item !== scope) : [...prev, scope]))
  }

  async function handleRefresh() {
    setActionError(null)
    await loadData()
  }

  async function handleCopy(text: string, okKey: string) {
    const ok = await copyTextSafe(text)
    setFeedback(ok ? __t(okKey) : __t('agentPanel.copyFailed'))
  }

  async function handleCreateToken(e: FormEvent) {
    e.preventDefault()
    const label = tokenLabel.trim()
    if (!label) return
    setActionError(null)
    setFeedback(null)
    setBusyAction('create')
    try {
      const res = await apiRequest<{ record: { id: string; label: string }; token: string }>('/api/tokens', {
        method: 'POST',
        body: {
          label,
          role: tokenRole,
          scopes: tokenRole === 'admin' ? ['admin'] : tokenScopes,
          mcpProfile: tokenProfile || null,
        },
      })
      setTokenLabel('')
      setTokenProfile('')
      setTokenRole('agent')
      setTokenScopes(['mcp:call'])
      await loadData()
      setSelectedTokenId(res.record.id)
      setMinted({ token: res.token, label: res.record.label })
    } catch (err) {
      setActionError(err instanceof Error ? err.message : __t('agentPanel.create.failed'))
    } finally {
      setBusyAction(null)
    }
  }

  async function handleRevokeToken() {
    if (!selectedToken) return
    setActionError(null)
    setFeedback(null)
    setBusyAction('revoke')
    const label = selectedToken.label
    try {
      await apiRequest(`/api/tokens/${encodeURIComponent(selectedToken.id)}`, { method: 'DELETE' })
      setRevokeConfirm(false)
      setFeedback(__t('agentPanel.revoke.done', { label }))
      await loadData()
      setSelectedTokenId('')
    } catch (err) {
      setActionError(err instanceof Error ? err.message : __t('agentPanel.revoke.failed'))
    } finally {
      setBusyAction(null)
    }
  }

  async function handleDecideApproval(id: string, decision: 'approved' | 'rejected') {
    setActionError(null)
    setFeedback(null)
    setBusyAction(`oob:${id}:${decision}`)
    try {
      await apiRequest(`/api/consents/oob/${encodeURIComponent(id)}/decide`, {
        method: 'POST',
        body: { decision },
      })
      setFeedback(
        decision === 'approved' ? __t('agentPanel.oob.decidedApproved') : __t('agentPanel.oob.decidedRejected'),
      )
      await loadData()
    } catch (err) {
      setActionError(err instanceof Error ? err.message : __t('agentPanel.oob.decisionFailed'))
    } finally {
      setBusyAction(null)
    }
  }

  if (!isAdmin) {
    return (
      <div className="min-w-0 space-y-4">
        <h2 className="text-lead uppercase tracking-wide text-ink">{__t('agentPanel.title')}</h2>
        <section className="rounded-lg border border-line bg-surface p-4" aria-labelledby="agent-panel-admin-only">
          <h3 id="agent-panel-admin-only" className="flex items-center gap-2 text-sm font-semibold text-ink">
            <Lock className="h-4 w-4 text-accent" aria-hidden="true" />
            {__t('agentPanel.adminOnlyTitle')}
          </h3>
          <p className="mt-2 text-sm text-ink">{__t('agentPanel.adminOnlyBody')}</p>
        </section>
      </div>
    )
  }

  const tokens = data?.access.tokens ?? []
  const scopes = data?.access.scopes ?? []
  const profiles = data?.access.profiles ?? []
  const budgetSnapshot = selectedBudget?.snapshot ?? null
  const budgetConfigured = Boolean(selectedBudget?.configured && budgetSnapshot)
  const budgetWarningPct = budgetSnapshot?.warningPct ?? selectedBudget?.budget?.warningPct ?? null
  const taskList = data?.tasks ?? []
  const events = data?.events ?? null

  return (
    <div className="min-w-0 space-y-6">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-lead uppercase tracking-wide text-ink">{__t('agentPanel.title')}</h2>
          <p className="mt-1 max-w-3xl text-sm text-muted-ink">{__t('agentPanel.subtitle')}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" className={headerButton} onClick={() => void handleRefresh()} disabled={loading}>
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
            {__t('agentPanel.refresh')}
          </button>
          {onNavigate && (
            <>
              <button type="button" className={headerButton} onClick={() => onNavigate('costs')}>
                <Coins className="h-3.5 w-3.5" aria-hidden="true" />
                {__t('agentPanel.openCosts')}
              </button>
              <button type="button" className={headerButton} onClick={() => onNavigate('access')}>
                <Key className="h-3.5 w-3.5" aria-hidden="true" />
                {__t('agentPanel.openAccess')}
              </button>
            </>
          )}
        </div>
      </header>

      <div role="status" aria-live="polite" className={feedback ? 'rounded-md border border-ok/60 bg-ok/20 px-3 py-2 text-sm text-ink' : 'sr-only'}>
        {feedback ?? ''}
      </div>

      {loadError && (
        <ListState
          kind="error"
          message={safeErrorMessage(loadError, __t('r352.error.none'))}
          onAction={() => void handleRefresh()}
        />
      )}
      {actionError && (
        <ListState
          kind="error"
          message={safeErrorMessage(actionError, __t('r352.error.none'))}
          onAction={() => void handleRefresh()}
        />
      )}

      {loading && !data ? (
        <div className="space-y-3" aria-busy="true">
          <div className="h-24 animate-pulse rounded-lg border border-line bg-surface" />
          <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
            <div className="h-64 animate-pulse rounded-lg border border-line bg-surface" />
            <div className="h-64 animate-pulse rounded-lg border border-line bg-surface" />
          </div>
        </div>
      ) : (
        <>
          {minted && (
            <section
              role="status"
              aria-live="polite"
              className="min-w-0 space-y-2 rounded-lg border border-warn/60 bg-warn/20 p-4"
              aria-labelledby="agent-panel-minted"
            >
              <div className="flex flex-wrap items-start justify-between gap-2">
                <h3 id="agent-panel-minted" className="text-sm font-semibold text-ink">
                  {__t('agentPanel.create.created', { label: minted.label })}
                </h3>
                <button
                  type="button"
                  className={headerButton}
                  onClick={() => setMinted(null)}
                  aria-label={__t('agentPanel.create.dismiss')}
                >
                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                  {__t('agentPanel.create.dismiss')}
                </button>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <code className="min-w-0 flex-1 break-all rounded-md border border-line bg-void px-2 py-1.5 text-xs text-ink">
                  {minted.token}
                </code>
                <button
                  type="button"
                  className={primaryButton}
                  onClick={() => void handleCopy(minted.token, 'agentPanel.create.tokenCopied')}
                >
                  <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                  {__t('agentPanel.create.copyToken')}
                </button>
              </div>
            </section>
          )}

          <section className={sectionClass} aria-labelledby="agent-panel-token-heading">
            <h3 id="agent-panel-token-heading" className="text-sm font-semibold text-ink">
              {__t('agentPanel.selectToken')}
            </h3>
            {tokens.length === 0 ? (
              <ListState
                kind="empty"
                message={__t('agentPanel.noTokens')}
                actionLabel={__t('r352.action.refresh')}
                onAction={() => void handleRefresh()}
              />
            ) : (
              <div className="flex flex-wrap items-end gap-3">
                <div className="min-w-0 flex-1 basis-64">
                  <label htmlFor="agent-panel-token" className={labelClass}>
                    {__t('agentPanel.selectToken')}
                  </label>
                  <select
                    id="agent-panel-token"
                    className={fieldClass}
                    value={selectedToken?.id ?? ''}
                    onChange={(event) => {
                      setSelectedTokenId(event.target.value)
                      setRevokeConfirm(false)
                    }}
                  >
                    {tokens.map((token) => (
                      <option key={token.id} value={token.id}>
                        {`${token.label} · ${__t(tokenStatusKey(token))}`}
                      </option>
                    ))}
                  </select>
                  <p className="mt-1 text-xs text-muted-ink">{__t('agentPanel.selectTokenHint')}</p>
                </div>
                {selectedToken && (
                  <div className="flex flex-wrap items-center gap-2">
                    {selectedToken.active ? (
                      revokeConfirm ? (
                        <>
                          <button
                            type="button"
                            className="inline-flex min-h-[34px] items-center justify-center gap-1.5 rounded-md border border-danger/70 bg-danger/20 px-3 py-1.5 text-xs font-semibold text-ink hover:bg-danger/30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:cursor-not-allowed disabled:opacity-50"
                            disabled={busyAction === 'revoke'}
                            onClick={() => void handleRevokeToken()}
                          >
                            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                            {__t('agentPanel.revoke.confirm')}
                          </button>
                          <button
                            type="button"
                            className={headerButton}
                            disabled={busyAction === 'revoke'}
                            onClick={() => setRevokeConfirm(false)}
                          >
                            {__t('agentPanel.revoke.cancel')}
                          </button>
                        </>
                      ) : (
                        <button
                          type="button"
                          className="inline-flex min-h-[34px] items-center justify-center gap-1.5 rounded-md border border-danger/70 bg-danger/20 px-3 py-1.5 text-xs font-semibold text-ink hover:bg-danger/30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                          onClick={() => setRevokeConfirm(true)}
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                          {__t('agentPanel.revoke.button')}
                        </button>
                      )
                    ) : (
                      <p className="text-xs text-muted-ink">{__t('agentPanel.revoke.noActive')}</p>
                    )}
                  </div>
                )}
              </div>
            )}
            {selectedToken && selectedToken.active && (
              <p className="text-xs text-muted-ink">{__t('agentPanel.revokeHint')}</p>
            )}
          </section>

          {selectedToken && (
            <>
              <div className="grid grid-cols-1 items-start gap-4 xl:grid-cols-2">
                <section className={sectionClass} aria-labelledby="agent-panel-identity-heading">
                  <h3 id="agent-panel-identity-heading" className="text-sm font-semibold text-ink">
                    {__t('agentPanel.identityTitle')}
                  </h3>
                  <dl className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div className="min-w-0">
                      <dt className="text-xs font-semibold uppercase tracking-wide text-muted-ink">
                        {__t('agentPanel.identity.name')}
                      </dt>
                      <dd className="mt-0.5 break-words text-sm text-ink">{selectedToken.label}</dd>
                    </div>
                    <div className="min-w-0">
                      <dt className="text-xs font-semibold uppercase tracking-wide text-muted-ink">
                        {__t('agentPanel.identity.role')}
                      </dt>
                      <dd className="mt-0.5">
                        <code className="rounded border border-line bg-raised px-1.5 py-0.5 text-xs text-ink">
                          {selectedToken.role}
                        </code>
                      </dd>
                    </div>
                    <div className="min-w-0 sm:col-span-2">
                      <dt className="text-xs font-semibold uppercase tracking-wide text-muted-ink">
                        {__t('agentPanel.identity.scopes')}
                      </dt>
                      <dd className="mt-1 flex flex-wrap gap-1">
                        {selectedToken.scopes.length > 0 ? (
                          selectedToken.scopes.map((scope) => (
                            <code
                              key={scope}
                              className="break-all rounded border border-line bg-raised px-1.5 py-0.5 text-micro text-ink"
                            >
                              {scope}
                            </code>
                          ))
                        ) : (
                          <span className="text-sm text-ink">—</span>
                        )}
                      </dd>
                    </div>
                    <div className="min-w-0">
                      <dt className="text-xs font-semibold uppercase tracking-wide text-muted-ink">
                        {__t('agentPanel.identity.profile')}
                      </dt>
                      <dd className="mt-0.5 break-words text-sm text-ink">
                        {selectedToken.mcpProfile ?? __t('agentPanel.profileDefault')}
                      </dd>
                    </div>
                    <div className="min-w-0">
                      <dt className="text-xs font-semibold uppercase tracking-wide text-muted-ink">
                        {__t('agentPanel.identity.groups')}
                      </dt>
                      <dd className="mt-0.5 break-words text-sm text-ink">
                        {selectedToken.mcpAllowedGroups.length > 0
                          ? selectedToken.mcpAllowedGroups.join(', ')
                          : '—'}
                      </dd>
                    </div>
                    <div className="min-w-0">
                      <dt className="text-xs font-semibold uppercase tracking-wide text-muted-ink">
                        {__t('agentPanel.identity.session')}
                      </dt>
                      <dd className="mt-0.5 break-words text-sm text-ink">
                        {selectedToken.defaultSessionId ?? '—'}
                      </dd>
                    </div>
                    <div className="min-w-0">
                      <dt className="text-xs font-semibold uppercase tracking-wide text-muted-ink">
                        {__t('agentPanel.identity.lastActive')}
                      </dt>
                      <dd className="mt-0.5 text-sm text-ink">
                        {selectedToken.lastUsedAt
                          ? `${formatTimestamp(selectedToken.lastUsedAt)} (${formatRelativeSeconds(selectedToken.lastUsedAt)})`
                          : __t('agentPanel.never')}
                      </dd>
                    </div>
                    <div className="min-w-0">
                      <dt className="text-xs font-semibold uppercase tracking-wide text-muted-ink">
                        {__t('agentPanel.identity.created')}
                      </dt>
                      <dd className="mt-0.5 text-sm text-ink">
                        {selectedToken.createdAt ? formatTimestamp(selectedToken.createdAt) : '—'}
                      </dd>
                    </div>
                    <div className="min-w-0">
                      <dt className="text-xs font-semibold uppercase tracking-wide text-muted-ink">
                        {__t('agentPanel.identity.expires')}
                      </dt>
                      <dd className="mt-0.5 text-sm text-ink">
                        {selectedToken.expiresAt ? formatTimestamp(selectedToken.expiresAt) : '—'}
                      </dd>
                    </div>
                    <div className="min-w-0">
                      <dt className="text-xs font-semibold uppercase tracking-wide text-muted-ink">
                        {__t('agentPanel.identity.uses')}
                      </dt>
                      <dd className="mt-0.5 text-sm text-ink">{formatNumber(selectedToken.uses)}</dd>
                    </div>
                  </dl>
                </section>

                <section className={sectionClass} aria-labelledby="agent-panel-usage-heading">
                  <h3 id="agent-panel-usage-heading" className="text-sm font-semibold text-ink">
                    {__t('agentPanel.usageTitle')}
                  </h3>
                  <p className="text-xs text-muted-ink">{__t('agentPanel.usageHint')}</p>
                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                    <div className="min-w-0 rounded-md border border-line p-2.5">
                      <div className="text-xs text-muted-ink">{__t('costs.table.calls')}</div>
                      <div className="mt-0.5 text-sm font-semibold text-ink">
                        {selectedCost?.calls !== null && selectedCost?.calls !== undefined
                          ? formatNumber(selectedCost.calls)
                          : '—'}
                      </div>
                    </div>
                    <div className="min-w-0 rounded-md border border-line p-2.5">
                      <div className="text-xs text-muted-ink">{__t('costs.table.tokens')}</div>
                      <div className="mt-0.5 text-sm font-semibold text-ink">
                        {selectedCost?.tokens !== null && selectedCost?.tokens !== undefined
                          ? formatNumber(selectedCost.tokens)
                          : '—'}
                      </div>
                    </div>
                    <div className="min-w-0 rounded-md border border-line p-2.5">
                      <div className="text-xs text-muted-ink">{__t('costs.table.resultTokens')}</div>
                      <div className="mt-0.5 text-sm font-semibold text-ink">
                        {selectedCost?.resultTokens !== null && selectedCost?.resultTokens !== undefined
                          ? formatNumber(selectedCost.resultTokens)
                          : '—'}
                      </div>
                    </div>
                    <div className="min-w-0 rounded-md border border-line p-2.5">
                      <div className="text-xs text-muted-ink">{__t('costs.tokens.sessions')}</div>
                      <div className="mt-0.5 text-sm font-semibold text-ink">
                        {selectedCost?.sessions !== null && selectedCost?.sessions !== undefined
                          ? formatNumber(selectedCost.sessions)
                          : '—'}
                      </div>
                    </div>
                  </div>

                  {budgetConfigured && budgetSnapshot ? (
                    <div className="min-w-0 space-y-3 rounded-md border border-line p-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <h4 className="text-xs font-semibold uppercase tracking-wide text-muted-ink">
                          {__t('agentPanel.budget.configured')}
                        </h4>
                        <span
                          className={`inline-flex items-center rounded-full border px-2 py-0.5 text-xs font-semibold ${budgetStateBox(budgetSnapshot.state)}`}
                        >
                          {__t(budgetStateKey(budgetSnapshot.state))}
                        </span>
                      </div>

                      <div className="min-w-0 space-y-1.5">
                        <div className="flex flex-wrap items-baseline justify-between gap-2">
                          <span className="text-xs font-semibold text-ink">
                            {__t('costs.tokenBudgets.tokensLabel')}
                          </span>
                          <span className="text-xs text-ink">
                            {budgetSnapshot.limitTokens !== null
                              ? __t('costs.tokenBudgets.usedTokens', {
                                  used: formatNumber(budgetSnapshot.usedTokens ?? 0),
                                  limit: formatNumber(budgetSnapshot.limitTokens),
                                  pct: formatNumber(budgetSnapshot.usedTokensPct ?? 0),
                                })
                              : __t('costs.tokenBudgets.usedTokensNoLimit', {
                                  used: formatNumber(budgetSnapshot.usedTokens ?? 0),
                                })}
                          </span>
                        </div>
                        <ProgressBar
                          pct={budgetSnapshot.usedTokensPct ?? budgetSnapshot.usedPct ?? 0}
                          state={budgetSnapshot.state}
                          label={__t('costs.tokenBudgets.tokensLabel')}
                        />
                        {budgetSnapshot.limitTokens !== null && (
                          <p className="text-xs text-muted-ink">
                            {__t('costs.tokenBudgets.remainingTokens', {
                              remaining: formatNumber(budgetSnapshot.remainingTokens ?? 0),
                            })}
                          </p>
                        )}
                      </div>

                      <div className="min-w-0 space-y-1.5">
                        <div className="flex flex-wrap items-baseline justify-between gap-2">
                          <span className="text-xs font-semibold text-ink">
                            {__t('costs.tokenBudgets.usdLabel')}
                          </span>
                          <span className="text-xs text-ink">
                            {budgetSnapshot.limitUsd !== null
                              ? __t('costs.tokenBudgets.usedUsd', {
                                  used: formatUsd(budgetSnapshot.usedUsd ?? 0),
                                  limit: formatUsd(budgetSnapshot.limitUsd),
                                  pct: formatNumber(budgetSnapshot.usedUsdPct ?? 0),
                                })
                              : __t('costs.tokenBudgets.usedUsdNoLimit', {
                                  used: formatUsd(budgetSnapshot.usedUsd ?? 0),
                                })}
                          </span>
                        </div>
                        <ProgressBar
                          pct={budgetSnapshot.usedUsdPct ?? budgetSnapshot.usedPct ?? 0}
                          state={budgetSnapshot.state}
                          label={__t('costs.tokenBudgets.usdLabel')}
                        />
                        {budgetSnapshot.limitUsd !== null && (
                          <p className="text-xs text-muted-ink">
                            {__t('costs.tokenBudgets.remainingUsd', {
                              remaining: formatUsd(budgetSnapshot.remainingUsd ?? 0),
                            })}
                          </p>
                        )}
                      </div>

                      <p className="text-xs text-muted-ink">
                        {__t('costs.tokenBudgets.meta', {
                          period: periodLabel(budgetSnapshot.period),
                          mode: modeLabel(budgetSnapshot.mode),
                          warning: formatNumber(budgetWarningPct ?? 0),
                          calls: formatNumber(budgetSnapshot.calls ?? 0),
                        })}
                      </p>
                      {(budgetSnapshot.resetsAt || budgetSnapshot.windowEnd) && (
                        <p className="text-xs text-muted-ink">
                          {__t('costs.tokenBudgets.resetsAt', {
                            when: formatTimestamp(budgetSnapshot.resetsAt ?? budgetSnapshot.windowEnd),
                          })}
                        </p>
                      )}
                    </div>
                  ) : (
                    <ListState
                      kind="empty"
                      message={`${__t('agentPanel.budget.none')} ${__t('agentPanel.budget.noneHint')}`}
                      actionLabel={__t('r352.action.refresh')}
                      onAction={() => void handleRefresh()}
                    />
                  )}
                </section>
              </div>

              <section className={sectionClass} aria-labelledby="agent-panel-oob-heading">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <h3 id="agent-panel-oob-heading" className="text-sm font-semibold text-ink">
                      {__t('agentPanel.oobTitle')}
                    </h3>
                    <p className="mt-0.5 text-xs text-muted-ink">{__t('agentPanel.oobHint')}</p>
                  </div>
                  <span className="inline-flex items-center rounded-full border border-line bg-raised px-2 py-0.5 text-xs font-semibold text-ink">
                    {formatNumber(pendingApprovals.length)}
                  </span>
                </div>
                {!data?.approvals.enabled ? (
                  <p className="text-sm text-ink">{__t('agentPanel.oob.disabled')}</p>
                ) : pendingApprovals.length === 0 ? (
                  <ListState
                    kind="empty"
                    message={__t('agentPanel.oob.empty')}
                    actionLabel={__t('r352.action.refresh')}
                    onAction={() => void handleRefresh()}
                  />
                ) : (
                  <div className={tableWrapClass} tabIndex={0} aria-label={__t('agentPanel.oobTitle')}>
                    <table className="w-full min-w-[34rem] text-left text-xs">
                      <thead className="border-b border-line text-muted-ink">
                        <tr>
                          <th scope="col" className="px-3 py-2 font-semibold">
                            {__t('agentPanel.oob.action')}
                          </th>
                          <th scope="col" className="px-3 py-2 font-semibold">
                            {__t('agentPanel.oob.tool')}
                          </th>
                          <th scope="col" className="px-3 py-2 font-semibold">
                            {__t('agentPanel.oob.expires')}
                          </th>
                          <th scope="col" className="px-3 py-2 font-semibold">
                            {__t('agentPanel.oob.actions')}
                          </th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-line">
                        {pendingApprovals.map((item) => (
                          <tr key={item.id}>
                            <td className="break-all px-3 py-2 align-top text-ink">{item.action ?? item.tool}</td>
                            <td className="break-all px-3 py-2 align-top">
                              <code className="rounded border border-line bg-raised px-1.5 py-0.5 text-micro text-ink">
                                {item.tool}
                              </code>
                            </td>
                            <td className="px-3 py-2 align-top text-ink">
                              {item.expiresAt ? formatTimestamp(item.expiresAt) : '—'}
                            </td>
                            <td className="px-3 py-2 align-top">
                              <div className="flex flex-wrap gap-1.5">
                                <button
                                  type="button"
                                  className="inline-flex min-h-[32px] items-center gap-1 rounded-md border border-ok/60 bg-ok/20 px-2.5 py-1 text-xs font-semibold text-ink hover:bg-ok/30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:cursor-not-allowed disabled:opacity-50"
                                  disabled={busyAction !== null}
                                  aria-label={__t('agentPanel.oob.approveAria', {
                                    action: item.action ?? item.tool,
                                  })}
                                  onClick={() => void handleDecideApproval(item.id, 'approved')}
                                >
                                  <Check className="h-3.5 w-3.5" aria-hidden="true" />
                                  {__t('agentPanel.oob.approve')}
                                </button>
                                <button
                                  type="button"
                                  className="inline-flex min-h-[32px] items-center gap-1 rounded-md border border-danger/70 bg-danger/20 px-2.5 py-1 text-xs font-semibold text-ink hover:bg-danger/30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:cursor-not-allowed disabled:opacity-50"
                                  disabled={busyAction !== null}
                                  aria-label={__t('agentPanel.oob.rejectAria', {
                                    action: item.action ?? item.tool,
                                  })}
                                  onClick={() => void handleDecideApproval(item.id, 'rejected')}
                                >
                                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                                  {__t('agentPanel.oob.reject')}
                                </button>
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>

              <div className="grid grid-cols-1 items-start gap-4 xl:grid-cols-2">
                <section className={sectionClass} aria-labelledby="agent-panel-tasks-heading">
                  <h3 id="agent-panel-tasks-heading" className="text-sm font-semibold text-ink">
                    {__t('agentPanel.tasksTitle')}
                  </h3>
                  <p className="text-xs text-muted-ink">{__t('agentPanel.tasksHint')}</p>
                  {taskList.length === 0 ? (
                    <ListState
                      kind="empty"
                      message={__t('agentPanel.tasks.empty')}
                      actionLabel={__t('r352.action.refresh')}
                      onAction={() => void handleRefresh()}
                    />
                  ) : (
                    <div className={tableWrapClass} tabIndex={0} aria-label={__t('agentPanel.tasksTitle')}>
                      <table className="w-full min-w-[34rem] text-left text-xs">
                        <thead className="border-b border-line text-muted-ink">
                          <tr>
                            <th scope="col" className="px-3 py-2 font-semibold">
                              {__t('agentPanel.tasks.taskId')}
                            </th>
                            <th scope="col" className="px-3 py-2 font-semibold">
                              {__t('agentPanel.tasks.status')}
                            </th>
                            <th scope="col" className="px-3 py-2 font-semibold">
                              {__t('agentPanel.tasks.profile')}
                            </th>
                            <th scope="col" className="px-3 py-2 font-semibold">
                              {__t('agentPanel.tasks.progress')}
                            </th>
                            <th scope="col" className="px-3 py-2 font-semibold">
                              {__t('agentPanel.tasks.updated')}
                            </th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-line">
                          {taskList.map((task) => (
                            <tr key={task.taskId}>
                              <td className="break-all px-3 py-2 align-top">
                                <code className="text-micro text-ink">{truncateRedisId(task.taskId)}</code>
                                <div className="break-all font-mono text-micro text-muted-ink">{task.tool}</div>
                              </td>
                              <td className="px-3 py-2 align-top text-ink">{taskStatusLabel(task.status)}</td>
                              <td className="break-words px-3 py-2 align-top text-ink">{task.profile ?? '—'}</td>
                              <td className="px-3 py-2 align-top text-ink">
                                {task.progress !== null ? formatNumber(task.progress) : '—'}
                              </td>
                              <td className="px-3 py-2 align-top text-ink">
                                {formatTimestamp(task.lastUpdatedAt ?? task.createdAt)}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </section>

                <section className={sectionClass} aria-labelledby="agent-panel-streams-heading">
                  <h3 id="agent-panel-streams-heading" className="text-sm font-semibold text-ink">
                    {__t('agentPanel.streamsTitle')}
                  </h3>
                  <p className="text-xs text-muted-ink">{__t('agentPanel.streamsHint')}</p>
                  {tokenSessions.length === 0 ? (
                    <ListState
                      kind="empty"
                      message={__t('agentPanel.streams.empty')}
                      actionLabel={__t('r352.action.refresh')}
                      onAction={() => void handleRefresh()}
                    />
                  ) : (
                    <div className={tableWrapClass} tabIndex={0} aria-label={__t('agentPanel.streamsTitle')}>
                      <table className="w-full min-w-[34rem] text-left text-xs">
                        <thead className="border-b border-line text-muted-ink">
                          <tr>
                            <th scope="col" className="px-3 py-2 font-semibold">
                              {__t('agentPanel.streams.session')}
                            </th>
                            <th scope="col" className="px-3 py-2 font-semibold">
                              {__t('agentPanel.streams.profile')}
                            </th>
                            <th scope="col" className="px-3 py-2 font-semibold">
                              {__t('agentPanel.streams.requests')}
                            </th>
                            <th scope="col" className="px-3 py-2 font-semibold">
                              {__t('agentPanel.streams.errors')}
                            </th>
                            <th scope="col" className="px-3 py-2 font-semibold">
                              {__t('agentPanel.streams.lastSeen')}
                            </th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-line">
                          {tokenSessions.map((session) => (
                            <tr key={session.sessionId}>
                              <td className="break-all px-3 py-2 align-top">
                                <code className="text-micro text-ink">{truncateRedisId(session.sessionId)}</code>
                                <div className="break-words text-micro text-muted-ink">
                                  {session.agent || '—'}
                                </div>
                                {isRecentSession(session.lastSeenAt) && (
                                  <span className="mt-1 inline-flex items-center rounded-full border border-ok/60 bg-ok/20 px-1.5 py-0.5 text-micro font-semibold text-ink">
                                    {__t('agentPanel.streams.active')}
                                  </span>
                                )}
                              </td>
                              <td className="break-words px-3 py-2 align-top text-ink">{session.profileId || '—'}</td>
                              <td className="px-3 py-2 align-top text-ink">
                                {`${formatNumber(session.requestCount)} / ${formatNumber(session.toolCallCount)}`}
                              </td>
                              <td className="px-3 py-2 align-top text-ink">{formatNumber(session.errorCount)}</td>
                              <td className="px-3 py-2 align-top text-ink">
                                {session.lastSeenAt ? formatRelativeSeconds(session.lastSeenAt) : '—'}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </section>
              </div>

              <div className="grid grid-cols-1 items-start gap-4 xl:grid-cols-2">
                <section className={sectionClass} aria-labelledby="agent-panel-events-heading">
                  <h3 id="agent-panel-events-heading" className="text-sm font-semibold text-ink">
                    {__t('agentPanel.eventsTitle')}
                  </h3>
                  <p className="text-xs text-muted-ink">{__t('agentPanel.eventsHint')}</p>
                  {!events?.enabled ? (
                    <p className="text-sm text-ink">{__t('agentPanel.events.disabled')}</p>
                  ) : (
                    <div className="min-w-0 space-y-3">
                      <p className="text-xs font-semibold text-ink">
                        {__t('agentPanel.events.subscriptions')}
                      </p>
                      {events.subscriptions.length === 0 ? (
                        <ListState
                          kind="empty"
                          message={__t('agentPanel.events.empty')}
                          actionLabel={__t('r352.action.refresh')}
                          onAction={() => void handleRefresh()}
                        />
                      ) : (
                        <div className={tableWrapClass} tabIndex={0} aria-label={__t('agentPanel.events.subscriptions')}>
                          <table className="w-full min-w-[26rem] text-left text-xs">
                            <thead className="border-b border-line text-muted-ink">
                              <tr>
                                <th scope="col" className="px-3 py-2 font-semibold">
                                  {__t('agentPanel.events.subscription')}
                                </th>
                                <th scope="col" className="px-3 py-2 font-semibold">
                                  {__t('agentPanel.tasks.status')}
                                </th>
                                <th scope="col" className="px-3 py-2 font-semibold">
                                  {__t('agentPanel.oob.expires')}
                                </th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-line">
                              {events.subscriptions.slice(0, 8).map((sub) => (
                                <tr key={sub.id}>
                                  <td className="break-all px-3 py-2 align-top text-ink">{sub.name}</td>
                                  <td className="px-3 py-2 align-top text-ink">
                                    {__t(
                                      sub.status === 'active'
                                        ? 'agentPanel.state.active'
                                        : 'agentPanel.state.expired',
                                    )}
                                  </td>
                                  <td className="px-3 py-2 align-top text-ink">
                                    {sub.expiresAt ? formatTimestamp(sub.expiresAt) : '—'}
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      )}
                      <p className="text-xs text-ink">
                        {__t('agentPanel.events.deliveries', {
                          attempts: formatNumber(events.summary.attempts),
                          delivered: formatNumber(events.summary.delivered),
                          failed: formatNumber(events.summary.failed),
                        })}
                      </p>
                      <p className="text-xs font-semibold text-ink">{__t('agentPanel.events.recent')}</p>
                      {events.deliveries.length === 0 ? (
                        <ListState
                          kind="empty"
                          message={__t('agentPanel.events.deliveriesEmpty')}
                          actionLabel={__t('r352.action.refresh')}
                          onAction={() => void handleRefresh()}
                        />
                      ) : (
                        <div className={tableWrapClass} tabIndex={0} aria-label={__t('agentPanel.events.recent')}>
                          <table className="w-full min-w-[28rem] text-left text-xs">
                            <thead className="border-b border-line text-muted-ink">
                              <tr>
                                <th scope="col" className="px-3 py-2 font-semibold">
                                  {__t('agentPanel.events.event')}
                                </th>
                                <th scope="col" className="px-3 py-2 font-semibold">
                                  {__t('agentPanel.events.outcome')}
                                </th>
                                <th scope="col" className="px-3 py-2 font-semibold">
                                  {__t('agentPanel.events.time')}
                                </th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-line">
                              {events.deliveries.slice(0, 10).map((delivery) => (
                                <tr key={delivery.id}>
                                  <td className="break-all px-3 py-2 align-top text-ink">
                                    {delivery.eventName || '—'}
                                  </td>
                                  <td className="break-words px-3 py-2 align-top text-ink">
                                    {`${delivery.outcome || '—'}${delivery.httpStatus !== null ? ` · ${formatNumber(delivery.httpStatus)}` : ''}`}
                                  </td>
                                  <td className="px-3 py-2 align-top text-ink">
                                    {delivery.timestamp ? formatTimestamp(delivery.timestamp) : '—'}
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      )}
                    </div>
                  )}
                </section>

                <section className={sectionClass} aria-labelledby="agent-panel-errors-heading">
                  <h3 id="agent-panel-errors-heading" className="text-sm font-semibold text-ink">
                    {__t('agentPanel.errorsTitle')}
                  </h3>
                  <p className="text-xs text-muted-ink">{__t('agentPanel.errorsHint')}</p>
                  {tokenErrors.length === 0 ? (
                    <ListState
                      kind="empty"
                      message={__t('agentPanel.errors.empty')}
                      actionLabel={__t('r352.action.refresh')}
                      onAction={() => void handleRefresh()}
                    />
                  ) : (
                    <div className={tableWrapClass} tabIndex={0} aria-label={__t('agentPanel.errorsTitle')}>
                      <table className="w-full min-w-[36rem] text-left text-xs">
                        <thead className="border-b border-line text-muted-ink">
                          <tr>
                            <th scope="col" className="px-3 py-2 font-semibold">
                              {__t('agentPanel.errors.code')}
                            </th>
                            <th scope="col" className="px-3 py-2 font-semibold">
                              {__t('agentPanel.errors.tool')}
                            </th>
                            <th scope="col" className="px-3 py-2 font-semibold">
                              {__t('agentPanel.errors.time')}
                            </th>
                            <th scope="col" className="px-3 py-2 font-semibold">
                              {__t('agentPanel.errors.message')}
                            </th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-line">
                          {tokenErrors.slice(0, 15).map((entry) => (
                            <tr key={entry.id}>
                              <td className="px-3 py-2 align-top">
                                <code className="rounded border border-line bg-raised px-1.5 py-0.5 text-micro text-ink">
                                  {entry.code}
                                </code>
                              </td>
                              <td className="break-all px-3 py-2 align-top text-ink">{entry.tool ?? '—'}</td>
                              <td className="px-3 py-2 align-top text-ink">
                                {formatTimestamp(entry.ts)}
                              </td>
                              <td className="break-words px-3 py-2 align-top text-ink">{entry.message}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </section>
              </div>
            </>
          )}

          <section className={sectionClass} aria-labelledby="agent-panel-host-heading">
            <h3 id="agent-panel-host-heading" className="text-sm font-semibold text-ink">
              {__t('agentPanel.hostTitle')}
            </h3>
            <p className="text-xs text-muted-ink">{__t('agentPanel.hostHint')}</p>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end">
              <div className="min-w-0">
                <label htmlFor="agent-panel-host" className={labelClass}>
                  {__t('agentPanel.hostSelect')}
                </label>
                <select
                  id="agent-panel-host"
                  className={fieldClass}
                  value={hostConfig.spec.id}
                  onChange={(event) => setSelectedHostId(event.target.value)}
                >
                  {HOST_CONFIGS.map((host) => (
                    <option key={host.id} value={host.id}>
                      {host.name}
                    </option>
                  ))}
                </select>
              </div>
              <button
                type="button"
                className={primaryButton}
                onClick={() => void handleCopy(hostConfig.config, 'agentPanel.hostCopied')}
              >
                <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                {__t('agentPanel.hostCopy')}
              </button>
            </div>
            <dl className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="min-w-0">
                <dt className="text-xs font-semibold uppercase tracking-wide text-muted-ink">
                  {__t('agentPanel.hostConfigFile')}
                </dt>
                <dd className="mt-0.5 break-words text-sm text-ink">{hostConfig.spec.configPath}</dd>
              </div>
              <div className="min-w-0">
                <dt className="text-xs font-semibold uppercase tracking-wide text-muted-ink">
                  {__t('agentPanel.hostDoc')}
                </dt>
                <dd className="mt-0.5 break-all text-sm text-ink">{hostConfig.spec.docPath}</dd>
              </div>
            </dl>
            <p className="text-xs text-muted-ink">
              {__t('agentPanel.hostProfileNote', { profile: hostConfig.profile })}
            </p>
            <pre
              tabIndex={0}
              aria-label={__t('agentPanel.hostTitle')}
              className="max-h-72 overflow-auto whitespace-pre-wrap break-words rounded-md border border-line bg-void p-3 font-mono text-micro text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            >
              {hostConfig.config}
            </pre>
          </section>

          <section className={sectionClass} aria-labelledby="agent-panel-create-heading">
            <h3 id="agent-panel-create-heading" className="text-sm font-semibold text-ink">
              {__t('agentPanel.createTitle')}
            </h3>
            <p className="text-xs text-muted-ink">{__t('agentPanel.createHint')}</p>
            <form className="min-w-0 space-y-4" onSubmit={(event) => void handleCreateToken(event)}>
              <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
                <div className="min-w-0">
                  <label htmlFor="agent-panel-new-label" className={labelClass}>
                    {__t('agentPanel.create.label')}
                  </label>
                  <input
                    id="agent-panel-new-label"
                    type="text"
                    required
                    value={tokenLabel}
                    onChange={(event) => setTokenLabel(event.target.value)}
                    placeholder={__t('agentPanel.create.labelPlaceholder')}
                    className={fieldClass}
                  />
                </div>
                <div className="min-w-0">
                  <label htmlFor="agent-panel-new-role" className={labelClass}>
                    {__t('agentPanel.create.role')}
                  </label>
                  <select
                    id="agent-panel-new-role"
                    className={fieldClass}
                    value={tokenRole}
                    onChange={(event) => setTokenRole(event.target.value === 'admin' ? 'admin' : 'agent')}
                  >
                    <option value="agent">{__t('agentPanel.create.roleAgent')}</option>
                    <option value="admin">{__t('agentPanel.create.roleAdmin')}</option>
                  </select>
                </div>
                <div className="min-w-0">
                  <label htmlFor="agent-panel-new-profile" className={labelClass}>
                    {__t('agentPanel.create.profile')}
                  </label>
                  <select
                    id="agent-panel-new-profile"
                    className={fieldClass}
                    value={tokenProfile}
                    onChange={(event) => setTokenProfile(event.target.value)}
                  >
                    <option value="">{__t('agentPanel.create.profileDefault')}</option>
                    {profiles.map((profile) => (
                      <option key={profile.id} value={profile.id}>
                        {profile.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {tokenRole === 'agent' ? (
                <fieldset className="min-w-0 space-y-2">
                  <legend className={labelClass}>{__t('agentPanel.create.scopes')}</legend>
                  <div className="flex flex-wrap gap-x-4 gap-y-2">
                    {scopes.length > 0 ? (
                      scopes.map((scope) => (
                        <label key={scope} className="inline-flex min-h-6 items-center gap-2 py-0.5 text-sm text-ink">
                          <input
                            type="checkbox"
                            checked={tokenScopes.includes(scope)}
                            onChange={() => toggleScope(scope)}
                            className="h-4 w-4 rounded border-line text-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                          />
                          <code className="break-all text-xs text-ink">{scope}</code>
                        </label>
                      ))
                    ) : (
                      <code className="text-xs text-ink">mcp:call</code>
                    )}
                  </div>
                </fieldset>
              ) : (
                <p className="text-xs text-muted-ink">{__t('agentPanel.create.adminScopesHint')}</p>
              )}

              <div>
                <button
                  type="submit"
                  className={primaryButton}
                  disabled={busyAction === 'create' || !tokenLabel.trim()}
                >
                  <Key className="h-3.5 w-3.5" aria-hidden="true" />
                  {busyAction === 'create'
                    ? __t('agentPanel.create.creating')
                    : __t('agentPanel.create.submit')}
                </button>
              </div>
            </form>
          </section>
        </>
      )}
    </div>
  )
}
