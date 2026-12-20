/**
 * Agent Control Center store.
 *
 * One file holds the three things an operator controls: the agent registry, the
 * command inbox and the swarms. It is the single source of truth for all three,
 * so the MCP tools, the REST API and the console view never keep a second copy.
 *
 * The file is versioned. A document without a version, or from an older
 * release, is adopted in memory and written back once; a document from a newer
 * release is refused before any byte changes.
 *
 * Activity is not counted here. The store reads traces, runs, outcomes and the
 * cost ledger that already exist, so a call is counted the same way the rest of
 * the product counts it.
 */
import { evictedToday, type ActivityHistory } from './daily-usage.js'
import { randomBytes } from 'node:crypto'
import { dirname } from 'node:path'

import { ensureDir, writeFileAtomic } from '../lib/fsx.js'
import { CorruptStateFileError, readJsonStateFile } from '../lib/json-store.js'
import { withLock } from '../lib/lock.js'
import type { OutcomeRecord } from './outcomes.js'
import type { AgentRunRecord } from './runs.js'
import type { TraceEvent } from './traces.js'

export const AGENT_STORE_VERSION = 1
export const AGENT_STORE_SCHEMA_VERSION = 1

export const AGENT_STATUSES = ['enabled', 'disabled'] as const
export type AgentStatus = (typeof AGENT_STATUSES)[number]

export const AGENT_ACTIVITY_STATES = ['idle', 'working', 'waiting', 'blocked', 'error'] as const
export type AgentActivityState = (typeof AGENT_ACTIVITY_STATES)[number]

export const COMMAND_STATUSES = ['queued', 'sent', 'ack', 'done', 'failed'] as const
export type CommandStatus = (typeof COMMAND_STATUSES)[number]

export const SWARM_MODES = ['parallel', 'sequential', 'lead_decides'] as const
export type SwarmMode = (typeof SWARM_MODES)[number]

export const SWARM_STATUSES = ['draft', 'running', 'completed', 'partial', 'failed'] as const
export type SwarmStatus = (typeof SWARM_STATUSES)[number]

export interface AgentHistoryChange {
  field: string
  before: string | null
  after: string | null
}

export interface AgentHistoryEntry {
  id: string
  at: string
  actor: string
  action: string
  note: string
  changes: AgentHistoryChange[]
}

export interface AgentLimits {
  maxCostUsd: number | null
  maxTasksPerDay: number | null
}

export interface AgentRecord {
  id: string
  name: string
  role: string
  description: string
  model: string
  mcpProfile: string | null
  allowedGroups: string[]
  limits: AgentLimits
  status: AgentStatus
  /** Session id pinned on the agent token, so its runs and traces are attributable. */
  sessionId: string
  tokenId: string | null
  tokenPrefix: string | null
  tokenIssuedAt: string | null
  createdAt: string
  updatedAt: string
  disabledAt: string | null
  history: AgentHistoryEntry[]
}

export type AgentLimitReason = 'cost_limit' | 'task_limit'

export interface AgentLimitStatus {
  allowed: boolean
  reason: AgentLimitReason | null
  limits: AgentLimits
  used: { costUsd: number; tasks: number }
  remaining: { costUsd: number | null; tasks: number | null }
  /** UTC calendar day the counters belong to (YYYY-MM-DD). */
  day: string
  /** Next 00:00 UTC, when the daily counters reset. */
  resetsAt: string
  next_step: string | null
}

function roundUsd(value: number): number {
  return Math.round(value * 10000) / 10000
}

/** UTC day window: the daily counters reset at 00:00 UTC, never at local midnight. */
export function utcDayWindow(now = Date.now()): { day: string; startMs: number; endMs: number; resetsAt: string } {
  const date = new Date(now)
  const startMs = Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate())
  const endMs = startMs + 86_400_000
  return {
    day: new Date(startMs).toISOString().slice(0, 10),
    startMs,
    endMs,
    resetsAt: new Date(endMs).toISOString(),
  }
}

/**
 * Pure limit check for one agent. A limit equal to the used value blocks the
 * next call (`used >= limit`); a null limit means no change. No I/O here, so
 * the store, the runtime and the tests all read the same rule.
 */
export function agentLimitState(
  agent: { name?: string; limits: AgentLimits },
  input: { todayCostUsd: number; todayTasks: number; now?: number },
): AgentLimitStatus {
  const now = input.now ?? Date.now()
  const window = utcDayWindow(now)
  const costUsd = roundUsd(Math.max(0, Number.isFinite(input.todayCostUsd) ? input.todayCostUsd : 0))
  const tasks = Math.max(0, Math.floor(Number.isFinite(input.todayTasks) ? input.todayTasks : 0))
  const maxCostUsd = agent.limits.maxCostUsd
  const maxTasksPerDay = agent.limits.maxTasksPerDay
  const costExceeded = maxCostUsd !== null && maxCostUsd !== undefined && costUsd >= maxCostUsd
  const taskExceeded = maxTasksPerDay !== null && maxTasksPerDay !== undefined && tasks >= maxTasksPerDay
  const reason: AgentLimitReason | null = costExceeded ? 'cost_limit' : taskExceeded ? 'task_limit' : null
  const remaining = {
    costUsd:
      maxCostUsd !== null && maxCostUsd !== undefined ? roundUsd(Math.max(0, maxCostUsd - costUsd)) : null,
    tasks:
      maxTasksPerDay !== null && maxTasksPerDay !== undefined ? Math.max(0, Math.floor(maxTasksPerDay - tasks)) : null,
  }
  const next_step =
    reason === null
      ? null
      : `Increase ${reason === 'cost_limit' ? 'maxCostUsd' : 'maxTasksPerDay'} for agent "${agent.name ?? 'this agent'}" ` +
        `in Agent Control Center, or wait until ${window.resetsAt} (00:00 UTC), then retry.`
  return {
    allowed: reason === null,
    reason,
    limits: { maxCostUsd: maxCostUsd ?? null, maxTasksPerDay: maxTasksPerDay ?? null },
    used: { costUsd, tasks },
    remaining,
    day: window.day,
    resetsAt: window.resetsAt,
    next_step,
  }
}

export interface AgentCommandRecord {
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

export interface SwarmMemberRun {
  agentId: string
  agentName: string
  status: 'queued' | 'running' | 'done' | 'failed'
  commandId: string | null
  runId: string | null
  outputSummary: string | null
  startedAt: string | null
  finishedAt: string | null
}

export interface SwarmRecord {
  id: string
  name: string
  mode: SwarmMode
  task: string
  leadAgentId: string
  memberIds: string[]
  status: SwarmStatus
  createdBy: string
  createdAt: string
  startedAt: string | null
  finishedAt: string | null
  memberRuns: SwarmMemberRun[]
}

export function sequentialCommand(task: string, first: boolean) {
  const role = first ? 'You run first in this sequential swarm.'
    : 'Your predecessor finished. Check the swarm board for prior results if available.'
  return {
    text: `${task}\n\n${role} Finish your part, then return the result with agent_command_result.`,
    priority: 'high' as const,
  }
}

export interface AgentStoreFile {
  version: number
  schemaVersion: number
  agents: AgentRecord[]
  commands: AgentCommandRecord[]
  deferredCommands: AgentCommandRecord[]
  swarms: SwarmRecord[]
}

export interface AgentActivityCall {
  ts: string
  tool: string
  status: 'ok' | 'error'
  durationMs: number | null
  tokens: number | null
}

export interface AgentActivityReport {
  agentId: string
  agentName: string
  state: AgentActivityState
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
  recentCalls: AgentActivityCall[]
  timeline: Array<{ date: string; calls: number; errors: number }>
  runs: number
  failedRuns: number
  openCommands: number
  /** R155: usage counted from the same sources, only for the current UTC day. */
  todayCostUsd: number
  todayTasks: number
  limitStatus: AgentLimitStatus
}

type ActivityCost = { agentId: string; agentName: string; costUsd: number; totalTokens: number; recordedAt: string }

export interface AgentActivitySources {
  traces: { read(filter?: { limit?: number }): Promise<TraceEvent[]> }
  runs: { list(limit?: number): Promise<AgentRunRecord[]>; listForActivity?(): Promise<ActivityHistory<AgentRunRecord>> }
  outcomes: { all(): Promise<{ records: OutcomeRecord[] }> }
  costLedger: () => Promise<ActivityCost[] | ActivityHistory<ActivityCost>>
}

const AGENT_ID_PATTERN = /^agt_[0-9a-f]{10}$/
const SWARM_ID_PATTERN = /^swm_[0-9a-f]{10}$/
const COMMAND_ID_PATTERN = /^cmd_[0-9a-f]{10}$/

function newId(prefix: string): string {
  return `${prefix}_${randomBytes(5).toString('hex')}`
}

function nowIso(): string {
  return new Date().toISOString()
}

function cap(value: string, limit: number): string {
  const trimmed = value.trim()
  return trimmed.length > limit ? `${trimmed.slice(0, limit)}...` : trimmed
}

function asString(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value : fallback
}

function asStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  return value.filter((entry): entry is string => typeof entry === 'string' && entry.trim().length > 0)
}

function asNumberOrNull(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

function asStatus(value: unknown): AgentStatus {
  return AGENT_STATUSES.includes(value as AgentStatus) ? (value as AgentStatus) : 'enabled'
}

function asCommandStatus(value: unknown): CommandStatus {
  return COMMAND_STATUSES.includes(value as CommandStatus) ? (value as CommandStatus) : 'queued'
}

function asSwarmMode(value: unknown): SwarmMode {
  return SWARM_MODES.includes(value as SwarmMode) ? (value as SwarmMode) : 'parallel'
}

function asSwarmStatus(value: unknown): SwarmStatus {
  return SWARM_STATUSES.includes(value as SwarmStatus) ? (value as SwarmStatus) : 'draft'
}

function normalizeHistory(value: unknown): AgentHistoryEntry[] {
  if (!Array.isArray(value)) return []
  return value
    .filter((entry): entry is Record<string, unknown> => Boolean(entry) && typeof entry === 'object')
    .map((entry) => ({
      id: asString(entry.id) || newId('hst'),
      at: asString(entry.at) || nowIso(),
      actor: asString(entry.actor, 'operator'),
      action: asString(entry.action, 'update'),
      note: asString(entry.note),
      changes: Array.isArray(entry.changes)
        ? (entry.changes as unknown[])
            .filter((change): change is Record<string, unknown> => Boolean(change) && typeof change === 'object')
            .map((change) => ({
              field: asString(change.field),
              before: typeof change.before === 'string' ? change.before : null,
              after: typeof change.after === 'string' ? change.after : null,
            }))
        : [],
    }))
}

function normalizeAgent(raw: Record<string, unknown>): AgentRecord | null {
  const id = asString(raw.id)
  const name = asString(raw.name).trim()
  if (!id || !name) return null
  const limitsRaw = raw.limits && typeof raw.limits === 'object' ? (raw.limits as Record<string, unknown>) : {}
  return {
    id,
    name,
    role: asString(raw.role, 'agent'),
    description: asString(raw.description),
    model: asString(raw.model, 'auto'),
    mcpProfile: typeof raw.mcpProfile === 'string' ? raw.mcpProfile : null,
    allowedGroups: asStringArray(raw.allowedGroups),
    limits: {
      maxCostUsd: asNumberOrNull(limitsRaw.maxCostUsd),
      maxTasksPerDay: asNumberOrNull(limitsRaw.maxTasksPerDay),
    },
    status: asStatus(raw.status),
    sessionId: asString(raw.sessionId) || id,
    tokenId: typeof raw.tokenId === 'string' ? raw.tokenId : null,
    tokenPrefix: typeof raw.tokenPrefix === 'string' ? raw.tokenPrefix : null,
    tokenIssuedAt: typeof raw.tokenIssuedAt === 'string' ? raw.tokenIssuedAt : null,
    createdAt: asString(raw.createdAt) || nowIso(),
    updatedAt: asString(raw.updatedAt) || nowIso(),
    disabledAt: typeof raw.disabledAt === 'string' ? raw.disabledAt : null,
    history: normalizeHistory(raw.history),
  }
}

function normalizeCommand(raw: Record<string, unknown>): AgentCommandRecord | null {
  const id = asString(raw.id)
  const agentId = asString(raw.agentId)
  if (!id || !agentId) return null
  return {
    id,
    agentId,
    swarmId: typeof raw.swarmId === 'string' ? raw.swarmId : null,
    text: asString(raw.text),
    priority: raw.priority === 'low' || raw.priority === 'high' ? raw.priority : 'normal',
    status: asCommandStatus(raw.status),
    createdBy: asString(raw.createdBy, 'operator'),
    requiresApproval: raw.requiresApproval === true,
    createdAt: asString(raw.createdAt) || nowIso(),
    sentAt: typeof raw.sentAt === 'string' ? raw.sentAt : null,
    ackAt: typeof raw.ackAt === 'string' ? raw.ackAt : null,
    finishedAt: typeof raw.finishedAt === 'string' ? raw.finishedAt : null,
    resultSummary: typeof raw.resultSummary === 'string' ? raw.resultSummary : null,
    error: typeof raw.error === 'string' ? raw.error : null,
  }
}

function normalizeSwarm(raw: Record<string, unknown>): SwarmRecord | null {
  const id = asString(raw.id)
  const name = asString(raw.name).trim()
  if (!id || !name) return null
  const memberRuns = Array.isArray(raw.memberRuns)
    ? (raw.memberRuns as unknown[])
        .filter((entry): entry is Record<string, unknown> => Boolean(entry) && typeof entry === 'object')
        .map((entry) => ({
          agentId: asString(entry.agentId),
          agentName: asString(entry.agentName),
          status:
            entry.status === 'running' || entry.status === 'done' || entry.status === 'failed'
              ? (entry.status as SwarmMemberRun['status'])
              : ('queued' as const),
          commandId: typeof entry.commandId === 'string' ? entry.commandId : null,
          runId: typeof entry.runId === 'string' ? entry.runId : null,
          outputSummary: typeof entry.outputSummary === 'string' ? entry.outputSummary : null,
          startedAt: typeof entry.startedAt === 'string' ? entry.startedAt : null,
          finishedAt: typeof entry.finishedAt === 'string' ? entry.finishedAt : null,
        }))
    : []
  return {
    id,
    name,
    mode: asSwarmMode(raw.mode),
    task: asString(raw.task),
    leadAgentId: asString(raw.leadAgentId),
    memberIds: asStringArray(raw.memberIds),
    status: asSwarmStatus(raw.status),
    createdBy: asString(raw.createdBy, 'operator'),
    createdAt: asString(raw.createdAt) || nowIso(),
    startedAt: typeof raw.startedAt === 'string' ? raw.startedAt : null,
    finishedAt: typeof raw.finishedAt === 'string' ? raw.finishedAt : null,
    memberRuns,
  }
}

/**
 * Moves any stored document to the current format. It never drops a record and
 * it refuses a document written by a newer release.
 */
export function migrateAgentStoreDocument(input: unknown): AgentStoreFile {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    return { version: AGENT_STORE_VERSION, schemaVersion: AGENT_STORE_SCHEMA_VERSION, agents: [], commands: [], deferredCommands: [], swarms: [] }
  }
  const document = input as Record<string, unknown>
  const foundVersion = typeof document.version === 'number' ? document.version : 0
  if (foundVersion > AGENT_STORE_VERSION) {
    throw new Error(
      `The agent store version ${foundVersion} is newer than this release supports (${AGENT_STORE_VERSION}). No file was changed.`,
    )
  }
  const agents = Array.isArray(document.agents)
    ? (document.agents as unknown[])
        .filter((entry): entry is Record<string, unknown> => Boolean(entry) && typeof entry === 'object')
        .map(normalizeAgent)
        .filter((entry): entry is AgentRecord => entry !== null)
    : []
  const readCommands = (entries: unknown) => Array.isArray(entries)
    ? entries
        .filter((entry): entry is Record<string, unknown> => Boolean(entry) && typeof entry === 'object')
        .map(normalizeCommand)
        .filter((entry): entry is AgentCommandRecord => entry !== null)
    : []
  const commands = readCommands(document.commands)
  const deferredCommands = readCommands(document.deferredCommands)
  const swarms = Array.isArray(document.swarms)
    ? (document.swarms as unknown[])
        .filter((entry): entry is Record<string, unknown> => Boolean(entry) && typeof entry === 'object')
        .map(normalizeSwarm)
        .filter((entry): entry is SwarmRecord => entry !== null)
    : []
  return { version: AGENT_STORE_VERSION, schemaVersion: AGENT_STORE_SCHEMA_VERSION, agents, commands, deferredCommands, swarms }
}

function median(values: number[]): number | null {
  if (values.length === 0) return null
  const sorted = [...values].sort((a, b) => a - b)
  const middle = Math.floor(sorted.length / 2)
  return sorted.length % 2 === 0
    ? Math.round((sorted[middle - 1]! + sorted[middle]!) / 2)
    : sorted[middle]!
}

interface ActivityOptions {
  limit?: number
  now?: number
  openCommands?: number
}

async function readActivity(sources: AgentActivitySources) {
  const [traces, runs, outcomes, ledger] = await Promise.all([
    sources.traces.read({ limit: 500 }).catch(() => [] as TraceEvent[]),
    (sources.runs.listForActivity?.() ?? sources.runs.list(100)).catch(() => [] as AgentRunRecord[]),
    sources.outcomes.all().catch(() => ({ records: [] as OutcomeRecord[] })),
    sources.costLedger().catch(() => []),
  ])
  return {
    traces, outcomes,
    runs: Array.isArray(runs) ? runs : runs.records,
    ledger: Array.isArray(ledger) ? ledger : ledger.records,
    pastTasks: Array.isArray(runs) ? undefined : runs.evicted,
    pastCosts: Array.isArray(ledger) ? undefined : ledger.evicted,
  }
}

// Enforcement must never interpret an unreadable required counter as zero.
// Only open the stores relevant to this agent's configured limits.
export async function checkDailyLimits(
  agent: AgentRecord,
  sources: {
    runs: { listForActivity(): Promise<ActivityHistory<AgentRunRecord>> }
    costLedger(): Promise<ActivityHistory<ActivityCost>>
  },
  now?: number,
): Promise<AgentLimitStatus> {
  const [tasks, costs] = await Promise.all([
    agent.limits.maxTasksPerDay === null ? null : sources.runs.listForActivity(),
    agent.limits.maxCostUsd === null ? null : sources.costLedger(),
  ])
  return summarizeActivity(agent, {
    traces: [], outcomes: { records: [] },
    runs: tasks?.records ?? [], pastTasks: tasks?.evicted,
    ledger: costs?.records ?? [], pastCosts: costs?.evicted,
  }, { now }).limitStatus
}

export async function collectAgentActivity(
  agent: AgentRecord,
  sources: AgentActivitySources,
  options: ActivityOptions = {},
): Promise<AgentActivityReport> {
  return summarizeActivity(agent, await readActivity(sources), options)
}

function summarizeActivity(
  agent: AgentRecord,
  { traces, runs, outcomes, ledger, pastTasks, pastCosts }: Awaited<ReturnType<typeof readActivity>>,
  options: ActivityOptions,
): AgentActivityReport {
  const limit = options.limit ?? 25
  const now = options.now ?? Date.now()
  const name = agent.name.toLowerCase()
  const aliases = new Set([agent.id.toLowerCase(), name, `agent:${name}`, `agent: ${name}`])
  const belongs = (value: string | undefined | null): boolean => {
    if (!value) return false
    const lower = value.trim().toLowerCase()
    return aliases.has(lower)
  }

  // Stable registry identifiers win over display labels, including stale names
  // after a rename. Other session identifiers still allow exact legacy labels.
  const ownsSession = (sessionId: string, label?: string | null) =>
    sessionId === agent.id || sessionId === agent.sessionId || (!AGENT_ID_PATTERN.test(sessionId) && belongs(label))
  const agentTraces = traces.filter(event => ownsSession(event.sessionId, event.agent))
  const calls = agentTraces.filter((event) => typeof event.tool === 'string')
  const errors = calls.filter((event) => event.status === 'error')
  const latencies = calls.map((event) => event.durationMs).filter((value): value is number => typeof value === 'number')
  const tokensFromTraces = calls.reduce((sum, event) => sum + (typeof event.tokens === 'number' ? event.tokens : 0), 0)

  const toolCounts = new Map<string, number>()
  for (const event of calls) {
    if (!event.tool) continue
    toolCounts.set(event.tool, (toolCounts.get(event.tool) ?? 0) + 1)
  }
  const topTools = [...toolCounts.entries()]
    .map(([tool, count]) => ({ tool, calls: count }))
    .sort((a, b) => b.calls - a.calls || a.tool.localeCompare(b.tool))
    .slice(0, 5)

  const agentRuns = runs.filter(run => ownsSession(run.accountingAgentId ?? run.sessionId, run.personaName))
  const agentOutcomes = outcomes.records.filter((record) => belongs(record.agent))
  const ownsCost = (agentId: string, label: string) => {
    const id = agentId?.trim().toLowerCase() ?? ''
    return AGENT_ID_PATTERN.test(id) ? id === agent.id.toLowerCase() : belongs(id) || belongs(label)
  }
  const costRecords = ledger.filter(record => ownsCost(record.agentId, record.agentName))
  const costUsd = Math.round(costRecords.reduce((sum, record) => sum + record.costUsd, 0) * 10000) / 10000
  const tokens = tokensFromTraces + costRecords.reduce((sum, record) => sum + record.totalTokens, 0)

  const lastTrace = [...agentTraces].sort((a, b) => b.ts.localeCompare(a.ts))[0] ?? null
  const lastRun = [...agentRuns]
    .sort((a, b) => (a.updatedAt ?? '').localeCompare(b.updatedAt ?? ''))
    .at(-1) ?? null
  const lastOutcome = [...agentOutcomes].sort((a, b) => b.at.localeCompare(a.at))[0] ?? null
  const lastActiveCandidates = [lastTrace?.ts, lastRun?.updatedAt, lastOutcome?.at].filter(
    (value): value is string => typeof value === 'string' && value.length > 0,
  )
  const lastActiveAt = lastActiveCandidates.sort().at(-1) ?? null
  const secondsSinceActivity = lastActiveAt ? Math.max(0, Math.round((now - Date.parse(lastActiveAt)) / 1000)) : null

  const timelineMap = new Map<string, { calls: number; errors: number }>()
  for (const event of calls) {
    const date = event.ts.slice(0, 10)
    const bucket = timelineMap.get(date) ?? { calls: 0, errors: 0 }
    bucket.calls += 1
    if (event.status === 'error') bucket.errors += 1
    timelineMap.set(date, bucket)
  }
  const timeline = [...timelineMap.entries()]
    .map(([date, bucket]) => ({ date, ...bucket }))
    .sort((a, b) => a.date.localeCompare(b.date))
    .slice(-14)

  const dayWindow = utcDayWindow(now)
  const inToday = (stamp: string | undefined | null): boolean => {
    if (!stamp) return false
    const ms = Date.parse(stamp)
    return Number.isFinite(ms) && ms >= dayWindow.startMs && ms < dayWindow.endMs
  }
  const todayCostUsd = roundUsd(
    evictedToday(pastCosts, now, ownsCost) +
    costRecords.filter((record) => inToday(record.recordedAt)).reduce((sum, record) => sum + record.costUsd, 0),
  )
  const todayTasks = evictedToday(pastTasks, now, ownsSession) + agentRuns.filter((run) => inToday(run.createdAt ?? run.updatedAt)).length
  const limitStatus = agentLimitState(agent, { todayCostUsd, todayTasks, now })

  const openCommands = options.openCommands ?? 0
  let state: AgentActivityState = 'idle'
  if (agent.status === 'disabled') state = 'idle'
  else if (lastOutcome && lastOutcome.outcome === 'failed' && lastTrace?.status === 'error') state = 'error'
  else if (calls.some((event) => event.status === 'error') && secondsSinceActivity !== null && secondsSinceActivity < 300) state = 'error'
  else if (agentRuns.some((run) => run.status === 'running')) state = 'working'
  else if (secondsSinceActivity !== null && secondsSinceActivity < 120) state = 'working'
  else if (lastTrace && lastTrace.status === 'ok' && secondsSinceActivity !== null && secondsSinceActivity < 600) state = 'waiting'

  if (openCommands && state === 'idle' && agent.status !== 'disabled') state = 'waiting'

  const recordedSuccesses = agentOutcomes.filter((record) => record.outcome === 'success').length
  const successRatePct =
    agentOutcomes.length > 0
      ? Math.round((recordedSuccesses / agentOutcomes.length) * 100)
      : calls.length > 0
        ? Math.round(((calls.length - errors.length) / calls.length) * 100)
        : null

  return {
    agentId: agent.id,
    agentName: agent.name,
    state,
    lastActiveAt,
    secondsSinceActivity,
    calls: calls.length,
    errors: errors.length,
    tokens,
    costUsd,
    successRatePct,
    medianLatencyMs: median(latencies),
    topTools,
    lastTask: lastRun?.title ?? lastOutcome?.kind ?? null,
    recentCalls: [...calls]
      .sort((a, b) => b.ts.localeCompare(a.ts))
      .slice(0, limit)
      .map((event) => ({
        ts: event.ts,
        tool: event.tool ?? 'unknown',
        status: event.status,
        durationMs: typeof event.durationMs === 'number' ? event.durationMs : null,
        tokens: typeof event.tokens === 'number' ? event.tokens : null,
      })),
    timeline,
    runs: agentRuns.length,
    failedRuns: agentRuns.filter((run) => run.status === 'failed').length,
    openCommands,
    todayCostUsd,
    todayTasks,
    limitStatus,
  }
}

export class AgentControlStore {
  private readonly lockDir: string

  constructor(private readonly filePath: string) {
    this.lockDir = dirname(filePath)
  }

  async init(): Promise<void> {
    await ensureDir(dirname(this.filePath))
    // Quarantine a corrupt file at startup without making the console unable
    // to start; list/create/update still reject until the operator repairs it.
    await this.load().catch((error) => {
      if (!(error instanceof CorruptStateFileError)) throw error
    })
  }

  private async load(): Promise<AgentStoreFile> {
    const read = await readJsonStateFile(this.filePath, { store: 'agents', requireObject: true })
    if (!read.ok) throw read.error
    if (read.missing) return migrateAgentStoreDocument(null)
    return migrateAgentStoreDocument(read.value)
  }

  private async save(document: AgentStoreFile): Promise<void> {
    await writeFileAtomic(this.filePath, `${JSON.stringify(document, null, 2)}\n`, { mode: 0o600 })
  }

  async listAgents(): Promise<AgentRecord[]> {
    const document = await this.load()
    return [...document.agents].sort((a, b) => a.name.localeCompare(b.name))
  }

  async getAgent(idOrName: string): Promise<AgentRecord | null> {
    const document = await this.load()
    const needle = idOrName.trim().toLowerCase()
    return (
      document.agents.find((agent) => agent.id === idOrName) ??
      document.agents.find((agent) => agent.name.toLowerCase() === needle) ??
      null
    )
  }

  async createAgent(
    input: {
      name: string
      role: string
      description?: string
      model?: string
      mcpProfile?: string | null
      allowedGroups?: string[]
      maxCostUsd?: number | null
      maxTasksPerDay?: number | null
    },
    actor: string,
  ): Promise<AgentRecord> {
    const name = input.name.trim()
    if (name.length < 2) throw new Error('An agent name needs at least 2 characters.')
    const document = await this.load()
    if (document.agents.some((agent) => agent.name.toLowerCase() === name.toLowerCase())) {
      throw new Error(`An agent named "${name}" already exists. Names must be unique.`)
    }
    const id = newId('agt')
    const now = nowIso()
    const agent: AgentRecord = {
      id,
      name,
      role: input.role.trim() || 'agent',
      description: input.description?.trim() ?? '',
      model: input.model?.trim() || 'auto',
      mcpProfile: input.mcpProfile ?? null,
      allowedGroups: Array.from(new Set((input.allowedGroups ?? []).map((group) => group.trim()).filter(Boolean))).sort(),
      limits: {
        maxCostUsd: input.maxCostUsd ?? null,
        maxTasksPerDay: input.maxTasksPerDay ?? null,
      },
      status: 'enabled',
      sessionId: id,
      tokenId: null,
      tokenPrefix: null,
      tokenIssuedAt: null,
      createdAt: now,
      updatedAt: now,
      disabledAt: null,
      history: [
        {
          id: newId('hst'),
          at: now,
          actor,
          action: 'created',
          note: `Agent "${name}" registered with role "${input.role.trim() || 'agent'}".`,
          changes: [],
        },
      ],
    }
    document.agents.push(agent)
    await this.save(document)
    return agent
  }

  async updateAgent(
    idOrName: string,
    patch: {
      name?: string
      role?: string
      description?: string
      model?: string
      mcpProfile?: string | null
      allowedGroups?: string[]
      maxCostUsd?: number | null
      maxTasksPerDay?: number | null
    },
    actor: string,
  ): Promise<AgentRecord> {
    const document = await this.load()
    const agent = this.findInDocument(document, idOrName)
    if (!agent) throw new Error(`Agent "${idOrName}" was not found.`)
    const changes: AgentHistoryChange[] = []
    const apply = (field: string, next: string | null, previous: string | null, set: () => void) => {
      if (next === previous) return
      set()
      changes.push({ field, before: previous, after: next })
    }
    if (patch.name !== undefined) {
      const nextName = patch.name.trim()
      if (nextName.length < 2) throw new Error('An agent name needs at least 2 characters.')
      if (
        document.agents.some(
          (candidate) => candidate.id !== agent.id && candidate.name.toLowerCase() === nextName.toLowerCase(),
        )
      ) {
        throw new Error(`An agent named "${nextName}" already exists. Names must be unique.`)
      }
      apply('name', nextName, agent.name, () => {
        agent.name = nextName
      })
    }
    if (patch.role !== undefined) {
      apply('role', patch.role.trim() || 'agent', agent.role, () => {
        agent.role = patch.role!.trim() || 'agent'
      })
    }
    if (patch.description !== undefined) {
      apply('description', patch.description.trim(), agent.description, () => {
        agent.description = patch.description!.trim()
      })
    }
    if (patch.model !== undefined) {
      apply('model', patch.model.trim() || 'auto', agent.model, () => {
        agent.model = patch.model!.trim() || 'auto'
      })
    }
    if (patch.mcpProfile !== undefined) {
      apply('mcpProfile', patch.mcpProfile ?? null, agent.mcpProfile, () => {
        agent.mcpProfile = patch.mcpProfile ?? null
      })
    }
    if (patch.allowedGroups !== undefined) {
      const groups = Array.from(new Set(patch.allowedGroups.map((group) => group.trim()).filter(Boolean))).sort()
      apply('allowedGroups', groups.join(','), agent.allowedGroups.join(','), () => {
        agent.allowedGroups = groups
      })
    }
    if (patch.maxCostUsd !== undefined) {
      apply(
        'limits.maxCostUsd',
        patch.maxCostUsd === null ? null : String(patch.maxCostUsd),
        agent.limits.maxCostUsd === null ? null : String(agent.limits.maxCostUsd),
        () => {
          agent.limits.maxCostUsd = patch.maxCostUsd ?? null
        },
      )
    }
    if (patch.maxTasksPerDay !== undefined) {
      apply(
        'limits.maxTasksPerDay',
        patch.maxTasksPerDay === null ? null : String(patch.maxTasksPerDay),
        agent.limits.maxTasksPerDay === null ? null : String(agent.limits.maxTasksPerDay),
        () => {
          agent.limits.maxTasksPerDay = patch.maxTasksPerDay ?? null
        },
      )
    }
    if (changes.length > 0) {
      agent.updatedAt = nowIso()
      agent.history.push({
        id: newId('hst'),
        at: agent.updatedAt,
        actor,
        action: 'updated',
        note: `${changes.length} field(s) changed.`,
        changes,
      })
      await this.save(document)
    }
    return agent
  }

  async setEnabled(idOrName: string, enabled: boolean, actor: string, note = ''): Promise<AgentRecord> {
    return withLock(this.lockDir, 'agent-control', async () => {
      const document = await this.load()
      const agent = this.findInDocument(document, idOrName)
      if (!agent) throw new Error(`Agent "${idOrName}" was not found.`)
      const next: AgentStatus = enabled ? 'enabled' : 'disabled'
      if (agent.status !== next) {
        agent.status = next
        agent.disabledAt = enabled ? null : nowIso()
        agent.updatedAt = nowIso()
        agent.history.push({
          id: newId('hst'),
          at: agent.updatedAt,
          actor,
          action: enabled ? 'enabled' : 'disabled',
          note: note.trim() || (enabled ? 'Agent enabled.' : 'Agent disabled.'),
          changes: [{ field: 'status', before: enabled ? 'disabled' : 'enabled', after: next }],
        })
        await this.save(document)
      }
      return agent
    })
  }

  async attachToken(
    idOrName: string,
    token: { tokenId: string; prefix: string },
    actor: string,
    note: string,
  ): Promise<AgentRecord> {
    return withLock(this.lockDir, 'agent-control', async () => {
      const document = await this.load()
      const agent = this.findInDocument(document, idOrName)
      if (!agent) throw new Error(`Agent "${idOrName}" was not found.`)
      const before = agent.tokenPrefix
      agent.tokenId = token.tokenId
      agent.tokenPrefix = token.prefix
      agent.tokenIssuedAt = nowIso()
      agent.updatedAt = agent.tokenIssuedAt
      agent.history.push({
        id: newId('hst'),
        at: agent.updatedAt,
        actor,
        action: 'token_issued',
        note,
        changes: [{ field: 'tokenPrefix', before, after: token.prefix }],
      })
      await this.save(document)
      return agent
    })
  }

  async clearToken(idOrName: string, actor: string, note: string): Promise<AgentRecord> {
    return withLock(this.lockDir, 'agent-control', async () => {
      const document = await this.load()
      const agent = this.findInDocument(document, idOrName)
      if (!agent) throw new Error(`Agent "${idOrName}" was not found.`)
      const before = agent.tokenPrefix
      agent.tokenId = null
      agent.tokenPrefix = null
      agent.tokenIssuedAt = null
      agent.updatedAt = nowIso()
      agent.history.push({
        id: newId('hst'),
        at: agent.updatedAt,
        actor,
        action: 'token_revoked',
        note,
        changes: [{ field: 'tokenPrefix', before, after: null }],
      })
      await this.save(document)
      return agent
    })
  }

  async createCommand(input: {
    agentId: string
    text: string
    priority?: 'low' | 'normal' | 'high'
    createdBy: string
    swarmId?: string | null
    requiresApproval?: boolean
  }): Promise<AgentCommandRecord> {
    return withLock(this.lockDir, 'agent-control', async () => {
      const document = await this.load()
      const agent = this.findInDocument(document, input.agentId)
      if (!agent) throw new Error(`Agent "${input.agentId}" was not found.`)
      if (agent.status === 'disabled') throw new Error(`Agent "${agent.name}" is disabled and cannot receive commands.`)
      const text = input.text.trim()
      if (text.length < 3) throw new Error('A command needs at least 3 characters.')
      const command: AgentCommandRecord = {
        id: newId('cmd'),
        agentId: agent.id,
        swarmId: input.swarmId ?? null,
        text: cap(text, 4000),
        priority: input.priority ?? 'normal',
        status: 'queued',
        createdBy: input.createdBy,
        requiresApproval: input.requiresApproval === true,
        createdAt: nowIso(),
        sentAt: null,
        ackAt: null,
        finishedAt: null,
        resultSummary: null,
        error: null,
      }
      document.commands.unshift(command)
      if (document.commands.length > 2000) document.commands.length = 2000
      await this.save(document)
      return command
    })
  }

  async listCommands(filter: { agentId?: string; status?: CommandStatus; limit?: number } = {}): Promise<AgentCommandRecord[]> {
    const document = await this.load()
    const needle = filter.agentId?.trim().toLowerCase()
    return document.commands
      .filter((command) => {
        if (filter.status && command.status !== filter.status) return false
        if (!needle) return true
        if (command.agentId.toLowerCase() === needle) return true
        const agent = document.agents.find((candidate) => candidate.id === command.agentId)
        return Boolean(agent && agent.name.toLowerCase() === needle)
      })
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .slice(0, filter.limit ?? 50)
  }

  /** Count the whole queue before trimming the history returned to the caller. */
  async commandOverview(limit: number, agentId?: string) {
    const { commands } = await this.load()
    const counts = countOpenCommands(commands)
    const recent = limit > 0 ? commands.filter(c => !agentId || c.agentId === agentId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, limit) : []
    return { counts, recent }
  }

  async getCommand(id: string): Promise<AgentCommandRecord | null> {
    const document = await this.load()
    return document.commands.find((command) => command.id === id) ?? null
  }

  /**
   * The inbox: queued commands move to `sent` as the agent receives them. A
   * disabled agent gets an empty inbox and an explicit reason.
   */
  async takeInbox(
    idOrName: string,
    limit = 20,
  ): Promise<{ agent: AgentRecord | null; commands: AgentCommandRecord[]; note: string }> {
    return withLock(this.lockDir, 'agent-control', async () => {
      const document = await this.load()
      const agent = this.findInDocument(document, idOrName)
      if (!agent) return { agent: null, commands: [], note: `Agent "${idOrName}" was not found.` }
      if (agent.status === 'disabled') {
        return { agent, commands: [], note: `Agent "${agent.name}" is disabled, so it has no inbox.` }
      }
      const queued = document.commands
        .filter((command) => command.agentId === agent.id && (command.status === 'queued' || command.status === 'sent'))
        .sort((a, b) => {
          const weight = { high: 3, normal: 2, low: 1 }
          return weight[b.priority] - weight[a.priority] || a.createdAt.localeCompare(b.createdAt)
        })
        .slice(0, Math.max(1, Math.min(limit, 50)))
      const now = nowIso()
      for (const command of queued) {
        if (command.status === 'queued') {
          command.status = 'sent'
          command.sentAt = now
        }
      }
      if (queued.length > 0) await this.save(document)
      return { agent, commands: queued, note: queued.length > 0 ? '' : `No command is waiting for "${agent.name}".` }
    })
  }

  async acknowledgeCommand(id: string, actor: string): Promise<AgentCommandRecord> {
    return withLock(this.lockDir, 'agent-control', async () => {
      const document = await this.load()
      const command = document.commands.find((candidate) => candidate.id === id)
      if (!command) throw new Error(`Command "${id}" was not found.`)
      if (command.status !== 'queued' && command.status !== 'sent') {
        throw new Error(`Command "${id}" is "${command.status}" and cannot be acknowledged.`)
      }
      command.status = 'ack'
      command.ackAt = nowIso()
      if (!command.sentAt) command.sentAt = command.ackAt
      const swarm = document.swarms.find(item => item.id === command.swarmId)
      const member = swarm?.memberRuns.find(run => run.commandId === id)
      if (member?.status === 'queued') member.status = 'running'
      await this.save(document)
      void actor
      return command
    })
  }

  async finishCommand(
    id: string,
    input: { outcome: 'done' | 'failed'; resultSummary?: string; error?: string },
  ): Promise<AgentCommandRecord> {
    return withLock(this.lockDir, 'agent-control', async () => {
      const document = await this.load()
      const command = document.commands.find((candidate) => candidate.id === id)
      if (!command) throw new Error(`Command "${id}" was not found.`)
      if (command.status === 'done' || command.status === 'failed') {
        return command
      }
      command.status = input.outcome
      command.finishedAt = nowIso()
      command.resultSummary = input.resultSummary ? cap(input.resultSummary, 2000) : null
      command.error = input.error ? cap(input.error, 1000) : null
      if (command.swarmId) {
        const swarm = document.swarms.find((candidate) => candidate.id === command.swarmId)
        const member = swarm?.memberRuns.find((run) => run.commandId === command.id)
        if (swarm && member) {
          member.status = input.outcome === 'done' ? 'done' : 'failed'
          member.outputSummary = command.resultSummary ?? command.error
          member.finishedAt = command.finishedAt
          this.advanceSwarm(document, swarm, member)
        }
      }
      await this.save(document)
      return command
    })
  }

  // Deferred commands stay outside every inbox until the preceding result
  // and the next delivery can be committed in one locked document write.
  private dispatchMember(document: AgentStoreFile, swarm: SwarmRecord, command: AgentCommandRecord, at: string): void {
    const agent = document.agents.find(item => item.id === command.agentId)
    const available = agent && agent.status !== 'disabled'
    swarm.memberRuns.push({
      agentId: command.agentId, agentName: agent?.name ?? command.agentId,
      status: available ? 'queued' : 'failed', commandId: available ? command.id : null,
      runId: null, outputSummary: available ? null : 'Agent unavailable at dispatch',
      startedAt: at, finishedAt: available ? null : at,
    })
    if (available) {
      command.createdAt = at
      document.commands.unshift(command)
    }
  }

  private advanceSwarm(document: AgentStoreFile, swarm: SwarmRecord, member: SwarmMemberRun): void {
    const at = member.finishedAt!
    if (swarm.mode === 'sequential') {
      const index = document.deferredCommands.findIndex(command => command.swarmId === swarm.id)
      if (member.status === 'done' && index >= 0) {
        const [next] = document.deferredCommands.splice(index, 1)
        this.dispatchMember(document, swarm, next!, at)
      }
    }
    if (swarm.memberRuns.some(run => run.status === 'queued' || run.status === 'running')) return
    document.deferredCommands = document.deferredCommands.filter(command => command.swarmId !== swarm.id)
    const failed = swarm.memberRuns.filter(run => run.status === 'failed').length
    swarm.status = failed === 0 ? 'completed' : failed === swarm.memberRuns.length ? 'failed' : 'partial'
    swarm.finishedAt = at
  }

  async createSwarm(
    input: {
      name: string
      task: string
      leadAgentId: string
      memberIds: string[]
      mode: SwarmMode
    },
    actor: string,
  ): Promise<SwarmRecord> {
    return withLock(this.lockDir, 'agent-control', async () => {
      const document = await this.load()
      const name = input.name.trim()
      if (name.length < 2) throw new Error('A swarm name needs at least 2 characters.')
      const lead = this.findInDocument(document, input.leadAgentId)
      if (!lead) throw new Error(`Lead agent "${input.leadAgentId}" was not found.`)
      if (lead.status === 'disabled') throw new Error(`Lead agent "${lead.name}" is disabled.`)
      const ids = new Set([lead.id])
      for (const id of input.memberIds.map(member => member.trim()).filter(Boolean)) {
        const agent = this.findInDocument(document, id)
        if (!agent) throw new Error(`Swarm member "${id}" was not found.`)
        ids.add(agent.id)
        if (agent.status === 'disabled') throw new Error(`Swarm member "${agent.name}" is disabled.`)
      }
      const swarm: SwarmRecord = {
        id: newId('swm'),
        name,
        mode: input.mode,
        task: input.task.trim(),
        leadAgentId: lead.id,
        memberIds: [...ids],
        status: 'draft',
        createdBy: actor,
        createdAt: nowIso(),
        startedAt: null,
        finishedAt: null,
        memberRuns: [],
      }
      document.swarms.unshift(swarm)
      await this.save(document)
      return swarm
    })
  }

  async listSwarms(): Promise<SwarmRecord[]> {
    const document = await this.load()
    return [...document.swarms].sort((a, b) => b.createdAt.localeCompare(a.createdAt))
  }

  async getSwarm(id: string): Promise<SwarmRecord | null> {
    const document = await this.load()
    return document.swarms.find((swarm) => swarm.id === id) ?? null
  }

  async getSwarmBoard(id: string): Promise<{ swarm: SwarmRecord; commands: AgentCommandRecord[] } | null> {
    const document = await this.load()
    const swarm = document.swarms.find(item => item.id === id)
    if (!swarm) return null
    const commands = document.commands.filter(command => command.swarmId === id)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 500)
    return { swarm, commands }
  }

  async startSwarm(
    id: string,
    buildCommand: (member: AgentRecord, mode: SwarmMode) => { text: string; priority?: 'low' | 'normal' | 'high'; requiresApproval?: boolean },
  ): Promise<SwarmRecord> {
    return withLock(this.lockDir, 'agent-control', async () => {
      const document = await this.load()
      const swarm = document.swarms.find((candidate) => candidate.id === id)
      if (!swarm) throw new Error(`Swarm "${id}" was not found.`)
      if (swarm.status === 'running') throw new Error(`Swarm "${swarm.name}" is already running.`)
      const lead = this.findInDocument(document, swarm.leadAgentId)
      if (!lead) throw new Error(`Lead agent of swarm "${swarm.name}" was not found.`)
      if (lead.status === 'disabled') throw new Error(`Lead agent "${lead.name}" is disabled.`)
      const members = new Map([[lead.id, lead]])
      for (const memberId of swarm.memberIds) {
        const member = this.findInDocument(document, memberId)
        if (!member || member.status === 'disabled') throw new Error(`Swarm member "${memberId}" is missing or disabled.`)
        if (swarm.mode !== 'lead_decides') members.set(member.id, member)
      }
      const now = nowIso()
      swarm.status = 'running'
      swarm.startedAt = now
      swarm.finishedAt = null
      swarm.memberRuns = []
      document.deferredCommands = document.deferredCommands.filter(command => command.swarmId !== swarm.id)
      for (const member of members.values()) {
        const built = buildCommand(member, swarm.mode)
        const command: AgentCommandRecord = {
          id: newId('cmd'),
          agentId: member.id,
          swarmId: swarm.id,
          text: cap(built.text, 4000),
          priority: built.priority ?? 'normal',
          status: 'queued',
          createdBy: swarm.createdBy,
          requiresApproval: built.requiresApproval === true,
          createdAt: now,
          sentAt: null,
          ackAt: null,
          finishedAt: null,
          resultSummary: null,
          error: null,
        }
        if (swarm.mode === 'sequential' && member.id !== lead.id) document.deferredCommands.push(command)
        else this.dispatchMember(document, swarm, command, now)
      }
      await this.save(document)
      return swarm
    })
  }

  async updateSwarmMember(
    swarmId: string,
    agentId: string,
    patch: Partial<Pick<SwarmMemberRun, 'status' | 'runId' | 'outputSummary'>>,
  ): Promise<SwarmRecord | null> {
    return withLock(this.lockDir, 'agent-control', async () => {
      const document = await this.load()
      const swarm = document.swarms.find((candidate) => candidate.id === swarmId)
      if (!swarm) return null
      const member = swarm.memberRuns.find((run) => run.agentId === agentId)
      if (!member) return swarm
      if (member.status === 'done' || member.status === 'failed') return swarm
      Object.assign(member, patch)
      if (patch.status === 'done' || patch.status === 'failed') {
        member.finishedAt = nowIso()
        const command = document.commands.find(item => item.id === member.commandId)
        if (command) {
          command.status = patch.status
          command.finishedAt = member.finishedAt
          command.resultSummary = member.outputSummary
        }
        this.advanceSwarm(document, swarm, member)
      }
      await this.save(document)
      return swarm
    })
  }

  async appendHistory(idOrName: string, entry: Omit<AgentHistoryEntry, 'id' | 'at'>): Promise<AgentRecord | null> {
    const document = await this.load()
    const agent = this.findInDocument(document, idOrName)
    if (!agent) return null
    agent.updatedAt = nowIso()
    agent.history.push({ id: newId('hst'), at: agent.updatedAt, ...entry })
    await this.save(document)
    return agent
  }

  private findInDocument(document: AgentStoreFile, idOrName: string): AgentRecord | null {
    const needle = idOrName.trim().toLowerCase()
    // A token label is `agent:<name>`, which is how an agent session names itself.
    const bare = needle.replace(/^agent:\s*/, '')
    return (
      document.agents.find((agent) => agent.id === idOrName) ??
      document.agents.find((agent) => agent.name.toLowerCase() === needle) ??
      document.agents.find((agent) => agent.name.toLowerCase() === bare) ??
      null
    )
  }
}

function countOpenCommands(commands: AgentCommandRecord[]) {
  const counts = new Map<string, number>()
  for (const command of commands) {
    if (command.status === 'queued' || command.status === 'sent' || command.status === 'ack') {
      counts.set(command.agentId, (counts.get(command.agentId) ?? 0) + 1)
    }
  }
  return counts
}

/**
 * One fleet report for the console tiles, the charts and the MCP stats tool.
 * Every number comes from the per-agent report above, so a tile and a row agree.
 */
export async function collectFleetReport(
  agents: AgentRecord[],
  sources: AgentActivitySources,
  commands: AgentCommandRecord[] | ReadonlyMap<string, number> = [],
): Promise<{
  agents: AgentActivityReport[]
  totals: { agents: number; enabled: number; disabled: number; calls: number; errors: number; tokens: number; costUsd: number; openCommands: number }
  stateCounts: Record<AgentActivityState, number>
}> {
  const counts = Array.isArray(commands) ? countOpenCommands(commands) : commands
  const now = Date.now()
  const activity = agents.length ? await readActivity(sources) : null
  const enriched = activity ? agents.map(agent => summarizeActivity(agent, activity, {
    now, openCommands: counts.get(agent.id) ?? 0,
  })) : []
  const stateCounts: Record<AgentActivityState, number> = { idle: 0, working: 0, waiting: 0, blocked: 0, error: 0 }
  for (const report of enriched) stateCounts[report.state] += 1
  return {
    agents: enriched,
    totals: {
      agents: agents.length,
      enabled: agents.filter((agent) => agent.status === 'enabled').length,
      disabled: agents.filter((agent) => agent.status === 'disabled').length,
      calls: enriched.reduce((sum, report) => sum + report.calls, 0),
      errors: enriched.reduce((sum, report) => sum + report.errors, 0),
      tokens: enriched.reduce((sum, report) => sum + report.tokens, 0),
      costUsd: Math.round(enriched.reduce((sum, report) => sum + report.costUsd, 0) * 10000) / 10000,
      openCommands: enriched.reduce((sum, report) => sum + report.openCommands, 0),
    },
    stateCounts,
  }
}

/** Id helpers are exported so a test can check the stable shape of an id. */
export const AGENT_ID_PATTERNS = {
  agent: AGENT_ID_PATTERN,
  swarm: SWARM_ID_PATTERN,
  command: COMMAND_ID_PATTERN,
} as const
