import { __t } from '../lib/i18n'
import { ListState, safeErrorMessage } from '../components/ListState'
import {
  Activity,
  AlertTriangle,
  Ban,
  Check,
  ChevronRight,
  Copy,
  KeyRound,
  Network,
  Play,
  Plus,
  RefreshCw,
  Send,
  ShieldAlert,
  Users,
} from 'lucide-react'
import { useCallback, useEffect, useMemo, useState } from 'react'

import { AGENT_TEXT } from '../lib/agent-control-text'
import { ApiRequestError, apiRequest, copyTextSafe, formatRelativeSeconds, formatTimestamp } from '../lib/api'
import type { NavSection } from '../types'

type AgentStatus = 'enabled' | 'disabled'
type AgentState = 'idle' | 'working' | 'waiting' | 'blocked' | 'error'
type CommandStatus = 'queued' | 'sent' | 'ack' | 'done' | 'failed'
type SwarmMode = 'parallel' | 'sequential' | 'lead_decides'

interface AgentLimits {
  maxCostUsd: number | null
  maxTasksPerDay: number | null
}

interface AgentHistoryChange {
  field: string
  before: string | null
  after: string | null
}

interface AgentHistoryEntry {
  id: string
  at: string
  actor: string
  action: string
  note: string
  changes: AgentHistoryChange[]
}

interface AgentRecord {
  id: string
  name: string
  role: string
  description: string
  model: string
  mcpProfile: string | null
  allowedGroups: string[]
  limits: AgentLimits
  status: AgentStatus
  sessionId: string
  tokenId: string | null
  tokenPrefix: string | null
  tokenIssuedAt: string | null
  createdAt: string
  updatedAt: string
  disabledAt: string | null
  history: AgentHistoryEntry[]
}

interface AgentCommand {
  id: string
  agentId: string
  swarmId: string | null
  text: string
  priority: 'low' | 'normal' | 'high'
  status: CommandStatus
  createdBy: string
  requiresApproval: boolean
  createdAt: string
  sentAt: string | null
  ackAt: string | null
  finishedAt: string | null
  resultSummary: string | null
  error: string | null
}

interface SwarmMemberRun {
  agentId: string
  agentName: string
  status: 'queued' | 'running' | 'done' | 'failed'
  commandId: string | null
  runId: string | null
  outputSummary: string | null
  startedAt: string | null
  finishedAt: string | null
}

interface SwarmRecord {
  id: string
  name: string
  mode: SwarmMode
  task: string
  leadAgentId: string
  memberIds: string[]
  status: 'draft' | 'running' | 'completed' | 'partial' | 'failed'
  createdBy: string
  createdAt: string
  startedAt: string | null
  finishedAt: string | null
  memberRuns: SwarmMemberRun[]
}

interface AgentLimitStatus {
  allowed: boolean
  reason: 'cost_limit' | 'task_limit' | null
  used: { costUsd: number; tasks: number }
  remaining: { costUsd: number | null; tasks: number | null }
  day: string
  resetsAt: string
  next_step: string | null
}

interface AgentStats {
  agentId: string
  agentName: string
  state: AgentState
  lastActiveAt: string | null
  secondsSinceActivity: number | null
  calls: number
  errors: number
  tokens: number
  costUsd: number
  successRatePct: number | null
  medianLatencyMs: number | null
  topTools: Array<{ tool: string; calls: number }>
  lastTask: string | null
  recentCalls: Array<{ ts: string; tool: string; status: 'ok' | 'error'; durationMs: number | null; tokens: number | null }>
  timeline: Array<{ date: string; calls: number; errors: number }>
  runs: number
  failedRuns: number
  openCommands: number
  todayCostUsd: number
  todayTasks: number
  limitStatus: AgentLimitStatus
}

interface FleetResponse {
  agents: Array<{ agent: AgentRecord; stats: AgentStats }>
  totals: {
    agents: number
    enabled: number
    disabled: number
    calls: number
    errors: number
    tokens: number
    costUsd: number
    openCommands: number
  }
  stateCounts: Record<AgentState, number>
  commands: AgentCommand[]
  swarms: SwarmRecord[]
  groups: string[]
  profiles: Array<{ id: string; name: string; groups: string[] }>
  empty: boolean
}

interface ConsentPrompt {
  action: string
  reason: string
  retry: () => void
}

interface AgentControlCenterViewProps {
  refreshSignal: number
  onNavigate: (section: NavSection, entityId?: string) => void
  initialAgentId?: string | null
}

const STATUS_RING: Record<AgentState, string> = {
  idle: 'var(--color-ph-dim, currentColor)',
  working: 'var(--chart-3)',
  waiting: 'var(--chart-4)',
  blocked: 'var(--chart-2)',
  error: 'var(--error)',
}

function stateClass(state: AgentState): string {
  if (state === 'working') return 'border-ok/60 text-ok'
  if (state === 'waiting') return 'border-warn/60 text-warn'
  if (state === 'blocked') return 'border-accent/60 text-accent'
  if (state === 'error') return 'border-danger/70 text-danger'
  return 'border-ph-faint text-ph-dim'
}

function formatUsd(value: number): string {
  if (value === 0) return '$0.00'
  if (value < 0.01) return `$${value.toFixed(4)}`
  return `$${value.toFixed(2)}`
}

function barWidth(value: number, max: number): string {
  if (max <= 0 || value <= 0) return '0%'
  return `${Math.max(2, Math.round((value / max) * 100))}%`
}

function FleetTile({
  label,
  value,
  detail,
  tone = 'default',
}: {
  label: string
  value: string
  detail: string
  tone?: 'default' | 'warning' | 'danger'
}) {
  return (
    <div className="tube">
      <div className="tube-content flex h-full flex-col gap-1 p-4">
        <p className="text-micro uppercase tracking-wide text-ph-dim">{label}</p>
        <p
          className={`font-mono text-2xl tabular-nums ${
            tone === 'danger' ? 'text-danger' : tone === 'warning' ? 'text-warn' : 'text-ph'
          }`}
        >
          {value}
        </p>
        <p className="text-micro text-ph-dim">{detail}</p>
      </div>
      <div className="tube-layer tube-scanlines" aria-hidden="true" />
      <div className="tube-layer tube-vignette" aria-hidden="true" />
    </div>
  )
}

function BarRow({ label, value, max, caption }: { label: string; value: number; max: number; caption: string }) {
  return (
    <div className="space-y-1">
      <div className="flex items-baseline justify-between gap-3">
        <span className="min-w-0 truncate text-body" title={label}>
          {label}
        </span>
        <span className="shrink-0 font-mono text-micro tabular-nums text-ph-dim">{caption}</span>
      </div>
      <div
        className="h-2.5 w-full border border-ph-faint bg-glass-2"
        role="img"
        aria-label={`${label}: ${caption}`}
      >
        <div className="h-full bg-ph/70" style={{ width: barWidth(value, max) }} />
      </div>
    </div>
  )
}

export function AgentControlCenterView({ refreshSignal, onNavigate, initialAgentId }: AgentControlCenterViewProps) {
  const [data, setData] = useState<FleetResponse | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [showCreate, setShowCreate] = useState(false)
  const [revealedToken, setRevealedToken] = useState<{ token: string; agentName: string } | null>(null)
  const [copied, setCopied] = useState(false)
  const [consent, setConsent] = useState<ConsentPrompt | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  const [form, setForm] = useState({
    name: '',
    role: '',
    description: '',
    model: 'auto',
    mcpProfile: '',
    groups: [] as string[],
    maxCostUsd: '',
    maxTasksPerDay: '',
    tokenExpiresInDays: '',
  })

  const [commandForm, setCommandForm] = useState({ text: '', priority: 'normal' as 'low' | 'normal' | 'high', privileged: false })
  const [swarmForm, setSwarmForm] = useState({
    name: '',
    task: '',
    leadAgentId: '',
    memberIds: [] as string[],
    mode: 'parallel' as SwarmMode,
  })

  const load = useCallback(async () => {
    try {
      const res = await apiRequest<FleetResponse>('/api/agents')
      setData(res)
      setError(null)
    } catch (err) {
      setError(err instanceof Error ? err.message : AGENT_TEXT.loadError)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load, refreshSignal])

  useEffect(() => {
    if (initialAgentId) setSelectedId(initialAgentId)
  }, [initialAgentId])

  const agents = data?.agents ?? []
  const selected = agents.find((entry) => entry.agent.id === selectedId) ?? agents[0] ?? null
  const selectedCommands = selected
    ? (data?.commands ?? []).filter((command) => command.agentId === selected.agent.id)
    : []
  const groups = data?.groups ?? []
  const profiles = data?.profiles ?? []

  const maxCalls = useMemo(() => Math.max(0, ...agents.map((entry) => entry.stats.calls)), [agents])
  const maxCost = useMemo(() => Math.max(0, ...agents.map((entry) => entry.stats.costUsd)), [agents])

  const fleetTimeline = useMemo(() => {
    const map = new Map<string, number>()
    for (const entry of agents) {
      for (const point of entry.stats.timeline) {
        map.set(point.date, (map.get(point.date) ?? 0) + point.calls)
      }
    }
    return [...map.entries()].map(([date, calls]) => ({ date, calls })).sort((a, b) => a.date.localeCompare(b.date)).slice(-14)
  }, [agents])

  const stateTotal = Math.max(1, Object.values(data?.stateCounts ?? {}).reduce((sum, value) => sum + value, 0))

  function handleError(err: unknown, retry?: () => void) {
    if (err instanceof ApiRequestError && err.status === 428) {
      const action = /IRREVERSIBLE_CONSENT_REQUIRED:([a-z_]+)/.exec(err.message)?.[1] ?? 'irreversible'
      setConsent({ action, reason: err.message, retry: retry ?? (() => undefined) })
      return
    }
    setError(err instanceof Error ? err.message : AGENT_TEXT.errors.generic)
  }

  async function runGuarded(key: string, fn: () => Promise<void>, retry: () => void) {
    setBusy(key)
    setError(null)
    setNotice(null)
    try {
      await fn()
    } catch (err) {
      handleError(err, () => {
        setConsent(null)
        void runGuarded(key, fn, retry)
      })
    } finally {
      setBusy(null)
    }
  }

  async function createAgent() {
    if (form.name.trim().length < 2 || form.role.trim().length < 2) {
      setError(!form.name.trim() ? AGENT_TEXT.errors.nameRequired : AGENT_TEXT.errors.roleRequired)
      return
    }
    setBusy('create')
    setError(null)
    try {
      const res = await apiRequest<{ agent: AgentRecord; token: string }>('/api/agents', {
        method: 'POST',
        body: {
          name: form.name.trim(),
          role: form.role.trim(),
          description: form.description.trim(),
          model: form.model.trim() || 'auto',
          mcpProfile: form.mcpProfile || null,
          allowedGroups: form.groups,
          maxCostUsd: form.maxCostUsd ? Number(form.maxCostUsd) : null,
          maxTasksPerDay: form.maxTasksPerDay ? Number(form.maxTasksPerDay) : null,
          tokenExpiresInDays: form.tokenExpiresInDays ? Number(form.tokenExpiresInDays) : null,
        },
      })
      setRevealedToken({ token: res.token, agentName: res.agent.name })
      setShowCreate(false)
      setSelectedId(res.agent.id)
      setForm({
        name: '',
        role: '',
        description: '',
        model: 'auto',
        mcpProfile: '',
        groups: [],
        maxCostUsd: '',
        maxTasksPerDay: '',
        tokenExpiresInDays: '',
      })
      await load()
    } catch (err) {
      handleError(err)
    } finally {
      setBusy(null)
    }
  }

  async function toggleAgent(agent: AgentRecord) {
    const action = agent.status === 'enabled' ? 'disable' : 'enable'
    await runGuarded(`toggle-${agent.id}`, async () => {
      const res = await apiRequest<{ agent: AgentRecord }>(`/api/agents/${agent.id}/${action}`, {
        method: 'POST',
        body: action === 'disable' ? { reason: __t('disabled-from-the-agent-control-center-ckulp5') } : {},
      })
      setSelectedId(res.agent.id)
      await load()
      setNotice(__t('0-is-now-1-ewznl2', { 0: res.agent.name, 1: res.agent.status }))
    }, () => void toggleAgent(agent))
  }

  async function rotateToken(agent: AgentRecord) {
    await runGuarded(`rotate-${agent.id}`, async () => {
      const res = await apiRequest<{ agent: AgentRecord; token: string }>(`/api/agents/${agent.id}/token/rotate`, {
        method: 'POST',
        body: {},
      })
      setRevealedToken({ token: res.token, agentName: res.agent.name })
      await load()
    }, () => void rotateToken(agent))
  }

  async function revokeToken(agent: AgentRecord) {
    await runGuarded(`revoke-${agent.id}`, async () => {
      await apiRequest(`/api/agents/${agent.id}/token/revoke`, { method: 'POST', body: {} })
      await load()
      setNotice(__t('token-of-0-is-revoked-3rlkqh', { 0: agent.name }))
    }, () => void revokeToken(agent))
  }

  async function sendCommand() {
    if (!selected) return
    if (commandForm.text.trim().length < 3) {
      setError(AGENT_TEXT.errors.commandRequired)
      return
    }
    await runGuarded('command', async () => {
      await apiRequest(`/api/agents/${selected.agent.id}/commands`, {
        method: 'POST',
        body: {
          text: commandForm.text.trim(),
          priority: commandForm.priority,
          requiresApproval: commandForm.privileged,
        },
      })
      setCommandForm({ text: '', priority: 'normal', privileged: false })
      setNotice(AGENT_TEXT.commands.sent)
      await load()
    }, () => void sendCommand())
  }

  async function createSwarm() {
    if (swarmForm.name.trim().length < 2 || swarmForm.task.trim().length < 3) {
      setError(AGENT_TEXT.errors.taskRequired)
      return
    }
    if (!swarmForm.leadAgentId || swarmForm.memberIds.length === 0) {
      setError(AGENT_TEXT.errors.membersRequired)
      return
    }
    await runGuarded('swarm-create', async () => {
      await apiRequest('/api/swarms', {
        method: 'POST',
        body: {
          name: swarmForm.name.trim(),
          task: swarmForm.task.trim(),
          leadAgentId: swarmForm.leadAgentId,
          memberIds: swarmForm.memberIds,
          mode: swarmForm.mode,
        },
      })
      setSwarmForm({ name: '', task: '', leadAgentId: '', memberIds: [], mode: 'parallel' })
      await load()
    }, () => void createSwarm())
  }

  async function runSwarm(swarm: SwarmRecord) {
    await runGuarded(`swarm-${swarm.id}`, async () => {
      await apiRequest(`/api/swarms/${swarm.id}/run`, { method: 'POST', body: {} })
      await load()
    }, () => void runSwarm(swarm))
  }

  async function copyRevealed() {
    if (!revealedToken) return
    const ok = await copyTextSafe(revealedToken.token)
    setCopied(ok)
    if (ok) setTimeout(() => setCopied(false), 2000)
  }

  return (
    <div className="space-y-6">
      <div className="tube phosphor">
        <div className="tube-content flex flex-col gap-4 p-5 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0 space-y-1.5">
            <div className="flex items-center gap-2">
              <Users className="h-4 w-4 shrink-0" aria-hidden="true" />
              <h2 className="text-lead uppercase tracking-wide text-ink">{AGENT_TEXT.title}</h2>
            </div>
            <p className="max-w-3xl text-body text-ph-dim">{AGENT_TEXT.subtitle}</p>
            <p className="font-mono text-micro tabular-nums text-ph-dim">
              {data ? __t('0-agent-s-1-open-command-l6sagp', { 0: data.totals.agents, 1: data.totals.openCommands }) : '—'}
            </p>
          </div>
          <div className="flex shrink-0 flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setShowCreate((current) => !current)}
              className="inline-flex min-h-9 cursor-pointer items-center gap-1.5 bg-ph px-3 text-body uppercase text-ph-ink [text-shadow:none] hover:brightness-110"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              {AGENT_TEXT.registry.create}
            </button>
            <button
              type="button"
              onClick={() => void load()}
              className="inline-flex min-h-9 cursor-pointer items-center gap-1.5 border-2 border-ph-faint px-3 text-body text-ph hover:bg-ph/15"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
              {AGENT_TEXT.refresh}
            </button>
          </div>
        </div>
        <div className="tube-layer tube-scanlines" aria-hidden="true" />
        <div className="tube-layer tube-vignette" aria-hidden="true" />
      </div>

      {error && (
        <ListState
          kind="error"
          message={safeErrorMessage(error, __t('r352.error.none'))}
          onAction={() => void load()}
        />
      )}
      {notice && (
        <div role="status" className="border-2 border-ok/50 bg-ok/20 p-3 text-body text-ink">
          {notice}
        </div>
      )}

      {consent && (
        <div role="alertdialog" aria-label={AGENT_TEXT.consent.title} className="border-2 border-warn/70 bg-warn/20 p-4">
          <div className="flex items-center gap-2">
            <ShieldAlert className="h-4 w-4 shrink-0 text-warn" aria-hidden="true" />
            <h3 className="text-lead uppercase tracking-wide text-ink">{AGENT_TEXT.consent.title}</h3>
          </div>
          <p className="mt-2 text-body text-ph-dim">{AGENT_TEXT.consent.body}</p>
          <dl className="mt-2 grid grid-cols-1 gap-1 text-micro sm:grid-cols-2">
            <div className="min-w-0">
              <dt className="text-ph-dim">{AGENT_TEXT.consent.action}</dt>
              <dd className="break-words font-mono">{consent.action}</dd>
            </div>
            <div className="min-w-0">
              <dt className="text-ph-dim">{AGENT_TEXT.consent.reason}</dt>
              <dd className="break-words">{consent.reason}</dd>
            </div>
          </dl>
          <div className="mt-3 flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => onNavigate('approvals')}
              className="min-h-9 cursor-pointer border-2 border-ph px-3 text-body text-ph hover:bg-ph hover:text-ph-ink"
            >
              {AGENT_TEXT.consent.openGate}
            </button>
            <button
              type="button"
              onClick={() => consent.retry()}
              className="min-h-9 cursor-pointer border-2 border-ph-faint px-3 text-body text-ph-dim hover:border-ph hover:text-ph"
            >
              {AGENT_TEXT.consent.retry}
            </button>
            <button
              type="button"
              onClick={() => setConsent(null)}
              className="min-h-9 cursor-pointer border-2 border-ph-faint px-3 text-body text-ph-dim hover:border-ph hover:text-ph"
            >
              {AGENT_TEXT.consent.close}
            </button>
          </div>
        </div>
      )}

      {revealedToken && (
        <div role="dialog" aria-label={AGENT_TEXT.token.onceTitle} className="border-2 border-ok/60 bg-ok/20 p-4">
          <div className="flex items-center gap-2">
            <KeyRound className="h-4 w-4 shrink-0 text-ok" aria-hidden="true" />
            <h3 className="text-lead uppercase tracking-wide text-ink">
              {AGENT_TEXT.token.onceTitle} · {revealedToken.agentName}
            </h3>
          </div>
          <p className="mt-1 text-body text-ph-dim">{AGENT_TEXT.token.onceBody}</p>
          <div className="mt-3 flex flex-col gap-2 sm:flex-row sm:items-center">
            <code className="min-w-0 flex-1 overflow-x-auto border border-ph-faint bg-bg/40 px-3 py-2 font-mono text-body">
              {revealedToken.token}
            </code>
            <div className="flex shrink-0 gap-2">
              <button
                type="button"
                onClick={() => void copyRevealed()}
                className="inline-flex min-h-9 cursor-pointer items-center gap-1.5 border-2 border-ph px-3 text-body uppercase text-ph hover:bg-ph hover:text-ph-ink"
              >
                {copied ? <Check className="h-3.5 w-3.5" aria-hidden="true" /> : <Copy className="h-3.5 w-3.5" aria-hidden="true" />}
                {copied ? AGENT_TEXT.token.copied : AGENT_TEXT.token.copy}
              </button>
              <button
                type="button"
                onClick={() => setRevealedToken(null)}
                className="min-h-9 cursor-pointer border-2 border-ph-faint px-3 text-body text-ph-dim hover:border-ph hover:text-ph"
              >
                {AGENT_TEXT.token.close}
              </button>
            </div>
          </div>
        </div>
      )}

      {showCreate && (
        <section aria-label={AGENT_TEXT.registry.create} className="border-2 border-ph-faint bg-glass p-4">
          <h3 className="text-lead uppercase tracking-wide text-ink">{AGENT_TEXT.registry.create}</h3>
          <div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-2">
            <label className="block min-w-0 text-body">
              <span className="text-ph-dim">{AGENT_TEXT.form.name}</span>
              <input
                value={form.name}
                onChange={(event) => setForm((current) => ({ ...current, name: event.target.value }))}
                maxLength={80}
                className="mt-1 w-full border-2 border-ph-faint bg-bg/40 px-2 py-1.5 text-ph outline-none focus:border-ph"
              />
              <span className="mt-0.5 block text-micro text-ph-dim">{AGENT_TEXT.form.nameHint}</span>
            </label>
            <label className="block min-w-0 text-body">
              <span className="text-ph-dim">{AGENT_TEXT.form.role}</span>
              <input
                value={form.role}
                onChange={(event) => setForm((current) => ({ ...current, role: event.target.value }))}
                maxLength={120}
                className="mt-1 w-full border-2 border-ph-faint bg-bg/40 px-2 py-1.5 text-ph outline-none focus:border-ph"
              />
              <span className="mt-0.5 block text-micro text-ph-dim">{AGENT_TEXT.form.roleHint}</span>
            </label>
            <label className="block min-w-0 text-body md:col-span-2">
              <span className="text-ph-dim">{AGENT_TEXT.form.description}</span>
              <input
                value={form.description}
                onChange={(event) => setForm((current) => ({ ...current, description: event.target.value }))}
                maxLength={1000}
                className="mt-1 w-full border-2 border-ph-faint bg-bg/40 px-2 py-1.5 text-ph outline-none focus:border-ph"
              />
            </label>
            <label className="block min-w-0 text-body">
              <span className="text-ph-dim">{AGENT_TEXT.form.model}</span>
              <input
                value={form.model}
                onChange={(event) => setForm((current) => ({ ...current, model: event.target.value }))}
                maxLength={120}
                className="mt-1 w-full border-2 border-ph-faint bg-bg/40 px-2 py-1.5 text-ph outline-none focus:border-ph"
              />
              <span className="mt-0.5 block text-micro text-ph-dim">{AGENT_TEXT.form.modelHint}</span>
            </label>
            <label className="block min-w-0 text-body">
              <span className="text-ph-dim">{AGENT_TEXT.form.profile}</span>
              <select
                value={form.mcpProfile}
                onChange={(event) => setForm((current) => ({ ...current, mcpProfile: event.target.value }))}
                className="mt-1 w-full border-2 border-ph-faint bg-bg/40 px-2 py-1.5 text-ph outline-none focus:border-ph"
              >
                <option value="">—</option>
                {profiles.map((profile) => (
                  <option key={profile.id} value={profile.id}>
                    {profile.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="block min-w-0 text-body">
              <span className="text-ph-dim">{AGENT_TEXT.form.maxCost}</span>
              <input
                type="number"
                min={0}
                step="0.01"
                value={form.maxCostUsd}
                onChange={(event) => setForm((current) => ({ ...current, maxCostUsd: event.target.value }))}
                className="mt-1 w-full border-2 border-ph-faint bg-bg/40 px-2 py-1.5 text-ph outline-none focus:border-ph"
              />
            </label>
            <label className="block min-w-0 text-body">
              <span className="text-ph-dim">{AGENT_TEXT.form.maxTasks}</span>
              <input
                type="number"
                min={1}
                value={form.maxTasksPerDay}
                onChange={(event) => setForm((current) => ({ ...current, maxTasksPerDay: event.target.value }))}
                className="mt-1 w-full border-2 border-ph-faint bg-bg/40 px-2 py-1.5 text-ph outline-none focus:border-ph"
              />
            </label>
            <label className="block min-w-0 text-body">
              <span className="text-ph-dim">{AGENT_TEXT.form.expires}</span>
              <input
                type="number"
                min={1}
                value={form.tokenExpiresInDays}
                onChange={(event) => setForm((current) => ({ ...current, tokenExpiresInDays: event.target.value }))}
                className="mt-1 w-full border-2 border-ph-faint bg-bg/40 px-2 py-1.5 text-ph outline-none focus:border-ph"
              />
              <span className="mt-0.5 block text-micro text-ph-dim">{AGENT_TEXT.form.expiresHint}</span>
            </label>
          </div>
          <fieldset className="mt-3 min-w-0">
            <legend className="text-body text-ph-dim">{AGENT_TEXT.form.groups}</legend>
            <div className="mt-1 flex flex-wrap gap-1.5">
              {groups.map((group) => {
                const active = form.groups.includes(group)
                return (
                  <button
                    key={group}
                    type="button"
                    aria-pressed={active}
                    onClick={() =>
                      setForm((current) => ({
                        ...current,
                        groups: active ? current.groups.filter((entry) => entry !== group) : [...current.groups, group],
                      }))
                    }
                    className={`min-h-8 cursor-pointer border px-2 text-micro ${
                      active ? 'border-ph bg-ph text-ph-ink [text-shadow:none]' : 'border-ph-faint text-ph-dim hover:border-ph hover:text-ph'
                    }`}
                  >
                    {group}
                  </button>
                )
              })}
            </div>
            <p className="mt-1 text-micro text-ph-dim">{AGENT_TEXT.form.groupsHint}</p>
          </fieldset>
          <div className="mt-3 flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => void createAgent()}
              disabled={busy === 'create'}
              className="min-h-9 cursor-pointer bg-ph px-3 text-body uppercase text-ph-ink [text-shadow:none] hover:brightness-110 disabled:grayscale disabled:cursor-not-allowed"
            >
              {busy === 'create' ? AGENT_TEXT.registry.submitting : AGENT_TEXT.registry.submit}
            </button>
            <button
              type="button"
              onClick={() => setShowCreate(false)}
              className="min-h-9 cursor-pointer border-2 border-ph-faint px-3 text-body text-ph-dim hover:border-ph hover:text-ph"
            >
              {AGENT_TEXT.registry.cancel}
            </button>
          </div>
        </section>
      )}

      {loading && !data ? (
        <p className="text-body text-ph-dim">{AGENT_TEXT.loading}</p>
      ) : data && data.empty ? (
        <section className="border-2 border-ph-faint bg-glass p-5">
          <h3 className="text-lead uppercase tracking-wide text-ink">{AGENT_TEXT.registry.emptyTitle}</h3>
          <p className="mt-1 text-body text-ph-dim">{AGENT_TEXT.registry.emptyBody}</p>
          <button
            type="button"
            onClick={() => setShowCreate(true)}
            className="mt-3 inline-flex min-h-9 cursor-pointer items-center gap-1.5 bg-ph px-3 text-body uppercase text-ph-ink [text-shadow:none]"
          >
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            {AGENT_TEXT.registry.create}
          </button>
        </section>
      ) : (
        <>
          <section aria-label={__t('fleet-totals-fq7dfm')} className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-5">
            <FleetTile
              label={AGENT_TEXT.tiles.agents}
              value={String(data?.totals.enabled ?? 0)}
              detail={AGENT_TEXT.tiles.ofTotal(data?.totals.enabled ?? 0, data?.totals.agents ?? 0)}
            />
            <FleetTile label={AGENT_TEXT.tiles.calls} value={String(data?.totals.calls ?? 0)} detail={AGENT_TEXT.tiles.fromTraces} />
            <FleetTile label={AGENT_TEXT.tiles.cost} value={formatUsd(data?.totals.costUsd ?? 0)} detail={AGENT_TEXT.tiles.fromLedger} />
            <FleetTile
              label={AGENT_TEXT.tiles.errors}
              value={String(data?.totals.errors ?? 0)}
              detail={`${data?.totals.tokens ?? 0} tokens`}
              tone={(data?.totals.errors ?? 0) > 0 ? 'danger' : 'default'}
            />
            <FleetTile
              label={AGENT_TEXT.tiles.openCommands}
              value={String(data?.totals.openCommands ?? 0)}
              detail={__t('queued-sent-or-acknowledged-evq8a5')}
              tone={(data?.totals.openCommands ?? 0) > 0 ? 'warning' : 'default'}
            />
          </section>

          <section aria-label={__t('fleet-charts-6xl51s')} className="grid grid-cols-1 gap-4 lg:grid-cols-2 xl:grid-cols-4">
            <div className="border-2 border-ph-faint bg-glass p-4">
              <h3 className="text-lead uppercase tracking-wide text-ink">{AGENT_TEXT.charts.calls}</h3>
              <div className="mt-3 space-y-3">
                {agents.length === 0 ? (
                  <p className="text-micro text-ph-dim">{AGENT_TEXT.charts.empty}</p>
                ) : (
                  agents.map((entry) => (
                    <BarRow
                      key={entry.agent.id}
                      label={entry.agent.name}
                      value={entry.stats.calls}
                      max={maxCalls}
                      caption={String(entry.stats.calls)}
                    />
                  ))
                )}
              </div>
            </div>
            <div className="border-2 border-ph-faint bg-glass p-4">
              <h3 className="text-lead uppercase tracking-wide text-ink">{AGENT_TEXT.charts.cost}</h3>
              <div className="mt-3 space-y-3">
                {agents.length === 0 ? (
                  <p className="text-micro text-ph-dim">{AGENT_TEXT.charts.empty}</p>
                ) : (
                  agents.map((entry) => (
                    <BarRow
                      key={entry.agent.id}
                      label={entry.agent.name}
                      value={entry.stats.costUsd}
                      max={maxCost}
                      caption={formatUsd(entry.stats.costUsd)}
                    />
                  ))
                )}
              </div>
            </div>
            <div className="border-2 border-ph-faint bg-glass p-4">
              <h3 className="text-lead uppercase tracking-wide text-ink">{AGENT_TEXT.charts.success}</h3>
              <div className="mt-3 space-y-3">
                {agents.length === 0 ? (
                  <p className="text-micro text-ph-dim">{AGENT_TEXT.charts.empty}</p>
                ) : (
                  agents.map((entry) => (
                    <BarRow
                      key={entry.agent.id}
                      label={entry.agent.name}
                      value={entry.stats.successRatePct ?? 0}
                      max={100}
                      caption={entry.stats.successRatePct === null ? AGENT_TEXT.charts.noValue : `${entry.stats.successRatePct}%`}
                    />
                  ))
                )}
              </div>
            </div>
            <div className="border-2 border-ph-faint bg-glass p-4">
              <h3 className="text-lead uppercase tracking-wide text-ink">{AGENT_TEXT.charts.states}</h3>
              <div className="mt-3 flex items-center gap-4">
                <svg viewBox="0 0 42 42" role="img" aria-label={AGENT_TEXT.charts.states} className="h-28 w-28 shrink-0">
                  <circle cx="21" cy="21" r="15.9" fill="none" stroke="currentColor" strokeOpacity="0.15" strokeWidth="6" />
                  {(() => {
                    let offset = 0
                    return (Object.keys(STATUS_RING) as AgentState[]).map((state) => {
                      const value = data?.stateCounts[state] ?? 0
                      const share = (value / stateTotal) * 100
                      const node = (
                        <circle
                          key={state}
                          cx="21"
                          cy="21"
                          r="15.9"
                          fill="none"
                          stroke={STATUS_RING[state]}
                          strokeWidth="6"
                          strokeDasharray={`${share} ${100 - share}`}
                          strokeDashoffset={`${-offset}`}
                          transform="rotate(-90 21 21)"
                        />
                      )
                      offset += share
                      return value > 0 ? node : null
                    })
                  })()}
                </svg>
                <ul className="min-w-0 space-y-1 text-micro">
                  {(Object.keys(STATUS_RING) as AgentState[]).map((state) => (
                    <li key={state} className="flex items-center gap-1.5">
                      <span className="inline-block h-2 w-2 shrink-0" style={{ backgroundColor: STATUS_RING[state] }} aria-hidden="true" />
                      <span className="truncate">{state}</span>
                      <span className="font-mono tabular-nums text-ph-dim">{data?.stateCounts[state] ?? 0}</span>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          </section>

          <section aria-label={AGENT_TEXT.charts.timeline} className="border-2 border-ph-faint bg-glass p-4">
            <h3 className="text-lead uppercase tracking-wide text-ink">{AGENT_TEXT.charts.timeline}</h3>
            {fleetTimeline.length === 0 ? (
              <p className="mt-2 text-micro text-ph-dim">{AGENT_TEXT.charts.empty}</p>
            ) : (
              <div className="mt-3 overflow-x-auto">
                <svg
                  viewBox={`0 0 ${Math.max(320, fleetTimeline.length * 40)} 120`}
                  className="h-32 min-w-[320px] w-full"
                  role="img"
                  aria-label={AGENT_TEXT.charts.timeline}
                >
                  {(() => {
                    const max = Math.max(1, ...fleetTimeline.map((point) => point.calls))
                    const step = 320 / Math.max(1, fleetTimeline.length - 1)
                    const points = fleetTimeline
                      .map((point, index) => `${index * step},${110 - (point.calls / max) * 90}`)
                      .join(' ')
                    return (
                      <>
                        <polyline points={points} fill="none" stroke="currentColor" strokeWidth="2" />
                        {fleetTimeline.map((point, index) => (
                          <circle
                            key={point.date}
                            cx={index * step}
                            cy={110 - (point.calls / max) * 90}
                            r="2.5"
                            fill="currentColor"
                          />
                        ))}
                      </>
                    )
                  })()}
                </svg>
                <div className="flex justify-between gap-2 font-mono text-micro text-ph-dim">
                  <span>{fleetTimeline[0]?.date}</span>
                  <span>{fleetTimeline.at(-1)?.date}</span>
                </div>
              </div>
            )}
          </section>

          <section aria-label={AGENT_TEXT.registry.heading} className="border-2 border-ph-faint bg-glass">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-ph-faint p-4">
              <div className="min-w-0">
                <h3 className="text-lead uppercase tracking-wide text-ink">{AGENT_TEXT.registry.heading}</h3>
                <p className="text-micro text-ph-dim">{AGENT_TEXT.registry.description}</p>
              </div>
            </div>
            <div tabIndex={0} className="overflow-x-auto">
              <table className="w-full min-w-[720px] border-collapse text-left text-body">
                <caption className="sr-only">{AGENT_TEXT.registry.heading}</caption>
                <thead>
                  <tr className="border-b border-ph-faint text-micro uppercase tracking-wide text-ph-dim">
                    <th scope="col" className="px-3 py-2 font-normal">{AGENT_TEXT.registry.columns.agent}</th>
                    <th scope="col" className="px-3 py-2 font-normal">{AGENT_TEXT.registry.columns.status}</th>
                    <th scope="col" className="px-3 py-2 text-right font-normal">{AGENT_TEXT.registry.columns.calls}</th>
                    <th scope="col" className="px-3 py-2 text-right font-normal">{AGENT_TEXT.registry.columns.success}</th>
                    <th scope="col" className="px-3 py-2 text-right font-normal">{AGENT_TEXT.registry.columns.cost}</th>
                    <th scope="col" className="px-3 py-2 font-normal">{AGENT_TEXT.registry.columns.lastActive}</th>
                    <th scope="col" className="px-3 py-2 font-normal">{AGENT_TEXT.registry.columns.token}</th>
                    <th scope="col" className="px-3 py-2 font-normal">{AGENT_TEXT.registry.columns.actions}</th>
                  </tr>
                </thead>
                <tbody>
                  {agents.map(({ agent, stats }) => (
                    <tr key={agent.id} className={`border-b border-ph-faint/60 ${selected?.agent.id === agent.id ? 'bg-ph/10' : ''}`}>
                      <th scope="row" className="px-3 py-2 font-normal">
                        <button
                          type="button"
                          onClick={() => setSelectedId(agent.id)}
                          className="flex min-w-0 cursor-pointer items-center gap-1 text-left hover:text-ph"
                          aria-pressed={selected?.agent.id === agent.id}
                        >
                          <ChevronRight className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                          <span className="min-w-0">
                            <span className="block truncate text-body" title={agent.name}>{agent.name}</span>
                            <span className="block truncate text-micro text-ph-dim" title={agent.role}>{agent.role}</span>
                          </span>
                        </button>
                      </th>
                      <td className="px-3 py-2">
                        <span className={`inline-block border px-1.5 py-0.5 font-mono text-micro ${stateClass(stats.state)}`}>
                          {stats.state}
                        </span>
                        <span className="mt-1 block text-micro text-ph-dim">{agent.status}</span>
                      </td>
                      <td className="px-3 py-2 text-right font-mono tabular-nums">{stats.calls}</td>
                      <td className="px-3 py-2 text-right font-mono tabular-nums">
                        {stats.successRatePct === null ? '—' : `${stats.successRatePct}%`}
                      </td>
                      <td className="px-3 py-2 text-right font-mono tabular-nums">{formatUsd(stats.costUsd)}</td>
                      <td className="whitespace-nowrap px-3 py-2 text-micro text-ph-dim">
                        {stats.lastActiveAt ? formatRelativeSeconds(stats.lastActiveAt) : '—'}
                      </td>
                      <td className="px-3 py-2">
                        <code className="font-mono text-micro text-ph-dim">{agent.tokenPrefix ?? AGENT_TEXT.token.none}</code>
                      </td>
                      <td className="px-3 py-2">
                        <div className="flex flex-wrap gap-1">
                          <button
                            type="button"
                            onClick={() => void toggleAgent(agent)}
                            disabled={busy === `toggle-${agent.id}`}
                            className="inline-flex min-h-7 cursor-pointer items-center gap-1 border border-ph-faint px-1.5 text-micro text-ph-dim hover:border-ph hover:text-ph disabled:grayscale disabled:cursor-not-allowed"
                          >
                            {agent.status === 'enabled' ? (
                              <Ban className="h-3 w-3" aria-hidden="true" />
                            ) : (
                              <Play className="h-3 w-3" aria-hidden="true" />
                            )}
                            {agent.status === 'enabled' ? AGENT_TEXT.registry.disable : AGENT_TEXT.registry.enable}
                          </button>
                          <button
                            type="button"
                            onClick={() => void rotateToken(agent)}
                            disabled={busy === `rotate-${agent.id}`}
                            className="inline-flex min-h-7 cursor-pointer items-center gap-1 border border-ph-faint px-1.5 text-micro text-ph-dim hover:border-ph hover:text-ph disabled:grayscale disabled:cursor-not-allowed"
                          >
                            <KeyRound className="h-3 w-3" aria-hidden="true" />
                            {AGENT_TEXT.registry.rotate}
                          </button>
                          {agent.tokenId && (
                            <button
                              type="button"
                              onClick={() => void revokeToken(agent)}
                              disabled={busy === `revoke-${agent.id}`}
                              className="inline-flex min-h-7 cursor-pointer items-center gap-1 border border-danger/50 px-1.5 text-micro text-ink hover:bg-danger/30 disabled:grayscale disabled:cursor-not-allowed"
                            >
                              {AGENT_TEXT.registry.revoke}
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          {selected && (
            <section aria-label={AGENT_TEXT.registry.detail} className="grid grid-cols-1 gap-4 xl:grid-cols-2">
              <div className="border-2 border-ph-faint bg-glass p-4">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <h3 className="text-lead uppercase tracking-wide text-ink">{selected.agent.name}</h3>
                    <p className="text-micro text-ph-dim">{selected.agent.role}</p>
                  </div>
                  <span className={`border px-1.5 py-0.5 font-mono text-micro ${stateClass(selected.stats.state)}`}>
                    {selected.stats.state}
                  </span>
                </div>
                <dl className="mt-3 grid grid-cols-1 gap-x-4 gap-y-2 text-micro sm:grid-cols-2">
                  <div className="min-w-0">
                    <dt className="text-ph-dim">{AGENT_TEXT.registry.session}</dt>
                    <dd className="truncate font-mono" title={selected.agent.sessionId}>{selected.agent.sessionId}</dd>
                  </div>
                  <div className="min-w-0">
                    <dt className="text-ph-dim">{AGENT_TEXT.registry.model}</dt>
                    <dd className="truncate" title={selected.agent.model}>{selected.agent.model}</dd>
                  </div>
                  <div className="min-w-0">
                    <dt className="text-ph-dim">{AGENT_TEXT.registry.profile}</dt>
                    <dd>{selected.agent.mcpProfile ?? '—'}</dd>
                  </div>
                  <div className="min-w-0">
                    <dt className="text-ph-dim">{AGENT_TEXT.registry.limits}</dt>
                    <dd>
                      {AGENT_TEXT.registry.costLimit}: {selected.agent.limits.maxCostUsd === null ? AGENT_TEXT.registry.noLimit : formatUsd(selected.agent.limits.maxCostUsd)} ·{' '}
                      {AGENT_TEXT.registry.taskLimit}: {selected.agent.limits.maxTasksPerDay ?? AGENT_TEXT.registry.noLimit}
                    </dd>
                    <dd className={`mt-1 text-micro ${selected.stats.limitStatus.allowed ? 'text-ok' : 'text-danger'}`}>
                      {selected.stats.limitStatus.allowed ? AGENT_TEXT.registry.limitAvailable : AGENT_TEXT.registry.limitBlocked}
                      {' · '}
                      {__t('agent-limit-usage-r155', {
                        cost: formatUsd(selected.stats.limitStatus.used.costUsd),
                        tasks: selected.stats.limitStatus.used.tasks,
                      })}
                      {!selected.stats.limitStatus.allowed && selected.stats.limitStatus.resetsAt
                        ? ` · ${__t('agent-limit-resets-r155', { at: selected.stats.limitStatus.resetsAt })}`
                        : ''}
                    </dd>
                  </div>
                  <div className="min-w-0">
                    <dt className="text-ph-dim">{AGENT_TEXT.registry.created}</dt>
                    <dd className="font-mono">{formatTimestamp(selected.agent.createdAt)}</dd>
                  </div>
                  <div className="min-w-0">
                    <dt className="text-ph-dim">{AGENT_TEXT.registry.updated}</dt>
                    <dd className="font-mono">{formatTimestamp(selected.agent.updatedAt)}</dd>
                  </div>
                </dl>
                <div className="mt-3 min-w-0">
                  <p className="text-micro text-ph-dim">{AGENT_TEXT.registry.groups}</p>
                  <div className="mt-1 flex flex-wrap gap-1">
                    {selected.agent.allowedGroups.length === 0 ? (
                      <span className="text-micro text-ph-dim">{__t('r130.profileDefault')}</span>
                    ) : (
                      selected.agent.allowedGroups.map((group) => (
                        <span key={group} className="border border-ph-faint px-1.5 py-0.5 font-mono text-micro">{group}</span>
                      ))
                    )}
                  </div>
                </div>
                <div className="mt-4 grid grid-cols-2 gap-2 text-micro sm:grid-cols-4">
                  <div>
                    <p className="text-ph-dim">{AGENT_TEXT.tiles.calls}</p>
                    <p className="font-mono text-lead tabular-nums">{selected.stats.calls}</p>
                  </div>
                  <div>
                    <p className="text-ph-dim">{AGENT_TEXT.tiles.errors}</p>
                    <p className="font-mono text-lead tabular-nums">{selected.stats.errors}</p>
                  </div>
                  <div>
                    <p className="text-ph-dim">{__t('costs.table.tokens')}</p>
                    <p className="font-mono text-lead tabular-nums">{selected.stats.tokens}</p>
                  </div>
                  <div>
                    <p className="text-ph-dim">{__t('median-latency-tgmort')}</p>
                    <p className="font-mono text-lead tabular-nums">
                      {selected.stats.medianLatencyMs === null ? '—' : `${selected.stats.medianLatencyMs} ms`}
                    </p>
                  </div>
                </div>
                <div className="mt-3">
                  <p className="text-micro text-ph-dim">{__t('last-task-r87b62')}</p>
                  <p className="truncate text-body" title={selected.stats.lastTask ?? undefined}>
                    {selected.stats.lastTask ?? '—'}
                  </p>
                </div>
                <div className="mt-3">
                  <p className="text-micro text-ph-dim">{__t('top-tools-qwrz47')}</p>
                  {selected.stats.topTools.length === 0 ? (
                    <p className="text-micro text-ph-dim">—</p>
                  ) : (
                    <ul className="mt-1 space-y-1">
                      {selected.stats.topTools.map((tool) => (
                        <li key={tool.tool} className="flex items-center justify-between gap-2 text-micro">
                          <span className="min-w-0 truncate font-mono" title={tool.tool}>{tool.tool}</span>
                          <span className="shrink-0 font-mono tabular-nums text-ph-dim">{tool.calls}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
                <div className="mt-4">
                  <p className="text-micro uppercase tracking-wide text-ph-dim">{AGENT_TEXT.registry.history}</p>
                  {selected.agent.history.length === 0 ? (
                    <p className="text-micro text-ph-dim">{AGENT_TEXT.registry.noHistory}</p>
                  ) : (
                    <ul className="mt-1 max-h-52 space-y-1 overflow-y-auto">
                      {[...selected.agent.history].reverse().map((entry) => (
                        <li key={entry.id} className="border border-ph-faint/60 px-2 py-1 text-micro">
                          <div className="flex flex-wrap items-baseline justify-between gap-2">
                            <span className="font-mono">{entry.action}</span>
                            <span className="font-mono text-ph-dim">{formatTimestamp(entry.at)} · {entry.actor}</span>
                          </div>
                          <p className="text-ph-dim">{entry.note}</p>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>

              <div className="min-w-0 border-2 border-ph-faint bg-glass p-4">
                <h3 className="flex items-center gap-2 text-lead uppercase tracking-wide">
                  <Activity className="h-4 w-4" aria-hidden="true" />
                  {AGENT_TEXT.registry.commands}
                </h3>
                <div className="mt-3 space-y-2">
                  <label className="block text-body">
                    <span className="text-ph-dim">{AGENT_TEXT.commands.text}</span>
                    <textarea
                      value={commandForm.text}
                      onChange={(event) => setCommandForm((current) => ({ ...current, text: event.target.value }))}
                      rows={3}
                      maxLength={4000}
                      className="mt-1 w-full border-2 border-ph-faint bg-bg/40 px-2 py-1.5 text-ph outline-none focus:border-ph"
                    />
                  </label>
                  <div className="flex flex-wrap items-end gap-3">
                    <label className="text-body">
                      <span className="block text-ph-dim">{AGENT_TEXT.commands.priority}</span>
                      <select
                        value={commandForm.priority}
                        onChange={(event) =>
                          setCommandForm((current) => ({ ...current, priority: event.target.value as 'low' | 'normal' | 'high' }))
                        }
                        className="mt-1 border-2 border-ph-faint bg-bg/40 px-2 py-1.5 text-ph outline-none focus:border-ph"
                      >
                        <option value="low">{__t('r130.priority.low')}</option>
                        <option value="normal">{__t('r130.priority.normal')}</option>
                        <option value="high">{__t('r130.priority.high')}</option>
                      </select>
                    </label>
                    <label className="flex min-w-0 items-center gap-2 text-micro">
                      <input
                        type="checkbox"
                        checked={commandForm.privileged}
                        onChange={(event) => setCommandForm((current) => ({ ...current, privileged: event.target.checked }))}
                        className="h-4 w-4 shrink-0 accent-current"
                      />
                      <span className="text-ph-dim">{AGENT_TEXT.commands.privileged}</span>
                    </label>
                    <button
                      type="button"
                      onClick={() => void sendCommand()}
                      disabled={busy === 'command'}
                      className="inline-flex min-h-9 cursor-pointer items-center gap-1.5 bg-ph px-3 text-body uppercase text-ph-ink [text-shadow:none] disabled:grayscale disabled:cursor-not-allowed"
                    >
                      <Send className="h-3.5 w-3.5" aria-hidden="true" />
                      {busy === 'command' ? AGENT_TEXT.commands.sending : AGENT_TEXT.commands.send}
                    </button>
                  </div>
                </div>
                <div className="mt-4">
                  {selectedCommands.length === 0 ? (
                    <p className="text-micro text-ph-dim">{AGENT_TEXT.registry.noCommands}</p>
                  ) : (
                    <ul className="max-h-80 space-y-1.5 overflow-y-auto">
                      {selectedCommands.map((command) => (
                        <li key={command.id} className="border border-ph-faint/60 px-2 py-1.5 text-micro">
                          <div className="flex flex-wrap items-center gap-2">
                            <span
                              className={`border px-1 py-0.5 font-mono ${
                                command.status === 'failed'
                                  ? 'border-danger/60 text-danger'
                                  : command.status === 'done'
                                    ? 'border-ok/50 text-ok'
                                    : 'border-ph-faint text-ph-dim'
                              }`}
                            >
                              {AGENT_TEXT.commands.statuses[command.status]}
                            </span>
                            <span className="font-mono text-ph-dim">{__t(`r130.priority.${command.priority}`)}</span>
                            {command.requiresApproval && (
                              <span className="inline-flex items-center gap-1 text-warn">
                                <AlertTriangle className="h-3 w-3" aria-hidden="true" />
                                {__t('r130.privileged')}
                              </span>
                            )}
                            <span className="ml-auto font-mono text-ph-dim">{formatTimestamp(command.createdAt)}</span>
                          </div>
                          <p className="mt-1 break-words">{command.text}</p>
                          {command.resultSummary && <p className="mt-1 text-ph-dim">{__t('rezultat-yewrga')}{' '}{command.resultSummary}</p>}
                          {command.error && <p className="mt-1 text-danger">{__t('error-e4prip')}{' '}{command.error}</p>}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>
            </section>
          )}

          <section aria-label={AGENT_TEXT.swarms.heading} className="border-2 border-ph-faint bg-glass p-4">
            <div className="flex items-center gap-2">
              <Network className="h-4 w-4 shrink-0" aria-hidden="true" />
              <h3 className="text-lead uppercase tracking-wide text-ink">{AGENT_TEXT.swarms.heading}</h3>
            </div>
            <p className="mt-1 text-micro text-ph-dim">{AGENT_TEXT.swarms.description}</p>

            <div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-5">
              <label className="block min-w-0 text-body">
                <span className="text-ph-dim">{AGENT_TEXT.swarms.name}</span>
                <input
                  value={swarmForm.name}
                  onChange={(event) => setSwarmForm((current) => ({ ...current, name: event.target.value }))}
                  maxLength={80}
                  className="mt-1 w-full border-2 border-ph-faint bg-bg/40 px-2 py-1.5 text-ph outline-none focus:border-ph"
                />
              </label>
              <label className="block min-w-0 text-body xl:col-span-2">
                <span className="text-ph-dim">{AGENT_TEXT.swarms.task}</span>
                <input
                  value={swarmForm.task}
                  onChange={(event) => setSwarmForm((current) => ({ ...current, task: event.target.value }))}
                  maxLength={4000}
                  className="mt-1 w-full border-2 border-ph-faint bg-bg/40 px-2 py-1.5 text-ph outline-none focus:border-ph"
                />
              </label>
              <label className="block min-w-0 text-body">
                <span className="text-ph-dim">{AGENT_TEXT.swarms.lead}</span>
                <select
                  value={swarmForm.leadAgentId}
                  onChange={(event) => setSwarmForm((current) => ({ ...current, leadAgentId: event.target.value }))}
                  className="mt-1 w-full border-2 border-ph-faint bg-bg/40 px-2 py-1.5 text-ph outline-none focus:border-ph"
                >
                  <option value="">—</option>
                  {agents
                    .filter((entry) => entry.agent.status === 'enabled')
                    .map((entry) => (
                      <option key={entry.agent.id} value={entry.agent.id}>
                        {entry.agent.name}
                      </option>
                    ))}
                </select>
              </label>
              <label className="block min-w-0 text-body">
                <span className="text-ph-dim">{AGENT_TEXT.swarms.mode}</span>
                <select
                  value={swarmForm.mode}
                  onChange={(event) => setSwarmForm((current) => ({ ...current, mode: event.target.value as SwarmMode }))}
                  className="mt-1 w-full border-2 border-ph-faint bg-bg/40 px-2 py-1.5 text-ph outline-none focus:border-ph"
                >
                  {(Object.keys(AGENT_TEXT.swarms.modes) as SwarmMode[]).map((mode) => (
                    <option key={mode} value={mode}>
                      {AGENT_TEXT.swarms.modes[mode]}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <fieldset className="mt-3 min-w-0">
              <legend className="text-body text-ph-dim">{AGENT_TEXT.swarms.members}</legend>
              <div className="mt-1 flex flex-wrap gap-1.5">
                {agents
                  .filter((entry) => entry.agent.status === 'enabled')
                  .map((entry) => {
                    const active = swarmForm.memberIds.includes(entry.agent.id)
                    return (
                      <button
                        key={entry.agent.id}
                        type="button"
                        aria-pressed={active}
                        onClick={() =>
                          setSwarmForm((current) => ({
                            ...current,
                            memberIds: active
                              ? current.memberIds.filter((id) => id !== entry.agent.id)
                              : [...current.memberIds, entry.agent.id],
                          }))
                        }
                        className={`min-h-8 cursor-pointer border px-2 text-micro ${
                          active ? 'border-ph bg-ph text-ph-ink [text-shadow:none]' : 'border-ph-faint text-ph-dim hover:border-ph hover:text-ph'
                        }`}
                      >
                        {entry.agent.name}
                      </button>
                    )
                  })}
              </div>
            </fieldset>
            <button
              type="button"
              onClick={() => void createSwarm()}
              disabled={busy === 'swarm-create'}
              className="mt-3 inline-flex min-h-9 cursor-pointer items-center gap-1.5 border-2 border-ph px-3 text-body uppercase text-ph hover:bg-ph hover:text-ph-ink disabled:grayscale disabled:cursor-not-allowed"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              {AGENT_TEXT.swarms.create}
            </button>

            {(data?.swarms ?? []).length === 0 ? (
              <div className="mt-4 border border-ph-faint/60 p-3">
                <p className="text-body">{AGENT_TEXT.swarms.emptyTitle}</p>
                <p className="text-micro text-ph-dim">{AGENT_TEXT.swarms.emptyBody}</p>
              </div>
            ) : (
              <ul className="mt-4 space-y-3">
                {(data?.swarms ?? []).map((swarm) => (
                  <li key={swarm.id} className="border border-ph-faint/60 p-3">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="truncate text-body" title={swarm.name}>{swarm.name}</p>
                        <p className="text-micro text-ph-dim">
                          {swarm.mode} · {__t('r130.memberCount', { count: swarm.memberIds.length })} · {swarm.status}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => void runSwarm(swarm)}
                        disabled={busy === `swarm-${swarm.id}` || swarm.status === 'running'}
                        className="inline-flex min-h-8 shrink-0 cursor-pointer items-center gap-1 border-2 border-ph-faint px-2 text-micro text-ph hover:bg-ph/15 disabled:grayscale disabled:cursor-not-allowed"
                      >
                        <Play className="h-3 w-3" aria-hidden="true" />
                        {busy === `swarm-${swarm.id}` ? AGENT_TEXT.swarms.running : AGENT_TEXT.swarms.run}
                      </button>
                    </div>
                    <p className="mt-1 break-words text-micro text-ph-dim">{swarm.task}</p>
                    <div className="mt-2 overflow-x-auto">
                      <table className="w-full min-w-[420px] border-collapse text-left text-micro">
                        <caption className="sr-only">{AGENT_TEXT.swarms.board}</caption>
                        <thead>
                          <tr className="border-b border-ph-faint text-ph-dim">
                            <th scope="col" className="py-1 pr-2 font-normal">{__t('agent-w5o8jq')}</th>
                            <th scope="col" className="py-1 pr-2 font-normal">{__t('status-03pd73')}</th>
                            <th scope="col" className="py-1 pr-2 font-normal">{__t('audit.table.result')}</th>
                            <th scope="col" className="py-1 font-normal">{__t('ukonczone-moajq9')}</th>
                          </tr>
                        </thead>
                        <tbody>
                          {swarm.memberRuns.length === 0 ? (
                            <tr>
                              <td colSpan={4} className="py-1 text-ph-dim">{AGENT_TEXT.swarms.noBoard}</td>
                            </tr>
                          ) : (
                            swarm.memberRuns.map((member) => (
                              <tr key={`${swarm.id}-${member.agentId}`} className="border-b border-ph-faint/40">
                                <th scope="row" className="py-1 pr-2 font-normal">
                                  {member.agentName}
                                  {swarm.leadAgentId === member.agentId && <span className="ml-1 text-ph-dim">{__t('r130.leadSuffix')}</span>}
                                </th>
                                <td className="py-1 pr-2 font-mono">{member.status}</td>
                                <td className="max-w-[280px] py-1 pr-2">
                                  <span className="block truncate" title={member.outputSummary ?? ''}>
                                    {member.outputSummary ?? '—'}
                                  </span>
                                </td>
                                <td className="whitespace-nowrap py-1 font-mono text-ph-dim">
                                  {member.finishedAt ? formatTimestamp(member.finishedAt) : '—'}
                                </td>
                              </tr>
                            ))
                          )}
                        </tbody>
                      </table>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </>
      )}
    </div>
  )
}
