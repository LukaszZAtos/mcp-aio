/**
 * R592: collect prompt history, handovers and traces for one deterministic
 * context pack. Pure filtering and ordering happen in lib/context-pack.ts; this
 * module only reads local workspace stores.
 */
import type { HandoverStore } from '../store/handovers.js'
import type { ContextPackStore, StoredContextPack } from '../store/context-pack.js'
import type { PromptHistoryStore } from '../store/prompt-history.js'
import type { TraceStore } from '../store/traces.js'
import {
  buildContextPack,
  contextPackPeriodStartMs,
  normalizeContextPackPeriod,
  type BuiltContextPack,
  type ContextPackPeriod,
  type ContextPackSourceItem,
} from './context-pack.js'

export interface ContextPackSecretSource {
  rawValues(): Promise<string[]>
}

export interface ContextPackBuildResult {
  built: BuiltContextPack
  pack: StoredContextPack | null
  limit: {
    limitTokens: number
    baseLimit: number
    source: 'default' | 'project' | 'key' | 'request'
    requested: number | null
    keyLimit: number | null
    projectLimit: number | null
    defaultLimit: number
  }
  counts: { handovers: number; prompts: number; traces: number }
  projects: string[]
}

function timestampInPeriod(timestamp: string | null | undefined, fromMs: number | null): boolean {
  if (fromMs === null) return true
  if (!timestamp) return false
  const parsed = Date.parse(timestamp)
  return Number.isFinite(parsed) && parsed >= fromMs
}

function projectOf(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim().slice(0, 64) : null
}

export async function collectContextPackSources(input: {
  promptHistory: PromptHistoryStore
  handovers: HandoverStore
  traces: TraceStore
  projectId?: string | null
  period?: ContextPackPeriod
  nowMs?: number
}): Promise<{ sources: ContextPackSourceItem[]; counts: { handovers: number; prompts: number; traces: number }; projects: string[] }> {
  const period = normalizeContextPackPeriod(input.period)
  const nowMs = input.nowMs ?? Date.now()
  const fromMs = contextPackPeriodStartMs(period, nowMs)
  const projectId = input.projectId?.trim() || null
  const matchesProject = (value: string | null): boolean => !projectId || value === projectId

  const [historyListed, handoverList, traceList] = await Promise.all([
    input.promptHistory.list({ scanAll: true }).catch(() => ({ entries: [], skippedLines: 0 })),
    input.handovers.list(1000).catch(() => []),
    input.traces.read({ limit: 2000 }).catch(() => []),
  ])

  const sources: ContextPackSourceItem[] = []
  const projects = new Set<string>()
  let handovers = 0
  let prompts = 0
  let traces = 0

  for (const handover of handoverList) {
    const hp = projectOf(handover.projectId)
    if (hp) projects.add(hp)
    if (!matchesProject(hp)) continue
    if (!timestampInPeriod(handover.updatedAt, fromMs)) continue
    const parts = [
      handover.summary,
      handover.done.length > 0 ? `done: ${handover.done.slice(0, 4).join('; ')}` : '',
      handover.next.length > 0 ? `next: ${handover.next.slice(0, 4).join('; ')}` : '',
      handover.blockers.length > 0 ? `blockers: ${handover.blockers.slice(0, 3).join('; ')}` : '',
    ].filter(Boolean)
    sources.push({
      id: handover.id,
      section: 'handovers',
      timestamp: handover.updatedAt,
      title: `Handover: ${handover.title || handover.id}`,
      body: parts.join(' | '),
      projectId: projectOf(handover.projectId),
      importance: 1 + (handover.blockers.length > 0 ? 0.3 : 0) + (handover.next.length > 0 ? 0.2 : 0),
    })
    handovers += 1
  }

  for (const entry of historyListed.entries) {
    const pp = projectOf(entry.projectId)
    if (pp) projects.add(pp)
    if (!matchesProject(pp)) continue
    if (!timestampInPeriod(entry.ts, fromMs)) continue
    const outcomeBoost =
      entry.outcome === 'success' ? 0.75 : entry.outcome === 'failed' ? 0.65 : entry.outcome === 'partial' ? 0.6 : 0.45
    sources.push({
      id: entry.id,
      section: 'prompts',
      timestamp: entry.ts,
      title: `Prompt: ${entry.snippet.slice(0, 60)}`,
      body: `"${entry.snippet}" | profile ${entry.profile} | tool ${entry.tool} | outcome ${entry.outcome} | tokens ${entry.inputTokens}/${entry.outputTokens}`,
      projectId: projectOf(entry.projectId),
      importance: outcomeBoost,
    })
    prompts += 1
  }

  for (const event of traceList) {
    if (event.kind !== 'tool') continue
    const eventProject = projectOf((event.meta as Record<string, unknown> | undefined)?.projectId)
    if (eventProject) projects.add(eventProject)
    if (!matchesProject(eventProject)) continue
    if (!timestampInPeriod(event.ts, fromMs)) continue
    const tool = event.tool ?? 'unknown'
    const duration = typeof event.durationMs === 'number' ? `${Math.round(event.durationMs)}ms` : 'n/a'
    const tokens = typeof event.tokens === 'number' ? String(Math.round(event.tokens)) : 'n/a'
    const error = event.error ? ` | error ${event.error.slice(0, 160)}` : ''
    sources.push({
      id: event.id,
      section: 'traces',
      timestamp: event.ts,
      title: `Trace: ${tool} (${event.status})`,
      body: `tool ${tool} | status ${event.status} | duration ${duration} | tokens ${tokens} | session ${event.sessionId}${error}`,
      projectId: eventProject,
      importance: event.status === 'error' ? 0.8 : 0.5,
    })
    traces += 1
  }

  return { sources, counts: { handovers, prompts, traces }, projects: [...projects].sort((a, b) => a.localeCompare(b)) }
}

export async function buildContextPackFromStores(input: {
  store: ContextPackStore
  promptHistory: PromptHistoryStore
  handovers: HandoverStore
  traces: TraceStore
  secrets?: ContextPackSecretSource | null
  defaultLimit: number
  query?: string
  projectId?: string | null
  period?: ContextPackPeriod
  nowMs?: number
  keyId?: string | null
  requestedLimit?: number | null
  save?: boolean
  actor?: string | null
  source?: StoredContextPack['source']
}): Promise<ContextPackBuildResult> {
  const projectId = input.projectId?.trim() || null
  const period = normalizeContextPackPeriod(input.period)
  const extraSecrets = input.secrets ? await input.secrets.rawValues().catch(() => []) : []
  const limit = await input.store.resolveLimit(input.defaultLimit, {
    keyId: input.keyId,
    projectId,
    requested: input.requestedLimit,
  })
  const collected = await collectContextPackSources({
    promptHistory: input.promptHistory,
    handovers: input.handovers,
    traces: input.traces,
    projectId,
    period,
    nowMs: input.nowMs,
  })
  const built = await buildContextPack({
    query: input.query ?? '',
    limitTokens: limit.limitTokens,
    projectId,
    period,
    sources: collected.sources,
    extraSecrets,
  })
  const pack =
    input.save === false
      ? null
      : await input.store.savePack(built, {
          limitSource: limit.source,
          keyId: input.keyId ?? null,
          actor: input.actor ?? 'operator',
          source: input.source ?? 'console',
        })
  return { built, pack, limit, counts: collected.counts, projects: collected.projects }
}
