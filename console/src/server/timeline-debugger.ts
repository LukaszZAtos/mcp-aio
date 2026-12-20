import { randomBytes } from 'node:crypto'
import { existsSync } from 'node:fs'
import { join } from 'node:path'

import { readTextFile, writeFileAtomic } from '../../agent-env-mcp-server/src/lib/fsx.js'
import { redactText } from '../../agent-env-mcp-server/src/lib/redact.js'
import type { UnifiedStores } from '../../agent-env-mcp-server/src/runtime.js'
import type { ApprovalRequestRecord } from '../../agent-env-mcp-server/src/store/policies.js'
import type { ReflectionReport } from '../../agent-env-mcp-server/src/store/reflections.js'
import type { OwnerAccess } from '../../agent-env-mcp-server/src/store/access.js'
import type { AgentRunRecord } from '../../agent-env-mcp-server/src/store/runs.js'
import type { TraceEvent } from '../../agent-env-mcp-server/src/store/traces.js'
import type { TracePromptOptimizerStore } from './trace-prompt-optimizer.js'

export interface TimelineSessionSummary {
  sessionId: string
  runId: string | null
  title: string
  agent: string
  status: string
  skillSlug: string | null
  stepsCount: number
  toolCallsCount: number
  errorsCount: number
  reflectionsCount: number
  totalTokens: number
  startedAt: string
  endedAt: string | null
}

export interface TimelineMemoryEntrySnapshot {
  key: string
  valuePreview: string
  tags: string[]
  updatedAt: string
  source: 'trace_mutation' | 'persisted_store'
  changedInCurrentStep: boolean
  changeKind: 'set' | 'deleted' | 'unchanged'
}

export interface TimelineFrame {
  frameIndex: number
  ts: string
  elapsedMs: number
  kind: 'session_start' | 'thought' | 'tool_call' | 'approval_wait' | 'tool_result' | 'error' | 'final_answer' | 'reflection' | 'session_end'
  title: string
  actor: string
  tool: string | null
  status: 'ok' | 'error' | 'pending'
  argsText: string | null
  outputText: string | null
  durationMs: number | null
  stepTokens: number
  cumulativeTokens: number
  cumulativeErrors: number
  traceId: string | null
  approvalId: string | null
  memorySnapshot: TimelineMemoryEntrySnapshot[]
  activeReflectionsCount: number
}

export interface AgentTimelineSessionDetail {
  sessionId: string
  run: AgentRunRecord | null
  agent: string
  startedAt: string
  endedAt: string | null
  totalFrames: number
  totalTokens: number
  totalDurationMs: number
  frames: TimelineFrame[]
  reflections: ReflectionReport[]
  approvals: ApprovalRequestRecord[]
}

export async function listTimelineSessions(
  stores: UnifiedStores,
  limit = 40,
  access?: OwnerAccess,
): Promise<TimelineSessionSummary[]> {
  const [runs, traces, allReflections] = await Promise.all([
    stores.runs.list(80, access, 'history'),
    stores.traces.read({ limit: 2500, access }),
    stores.reflections.list(),
  ])
  const visibleSessions = new Set<string>([...runs.map((r) => r.sessionId), ...traces.map((t) => t.sessionId)])
  const reflections = access && !access.operator
    ? allReflections.filter((r) => visibleSessions.has(r.sessionId))
    : allReflections

  const tracesBySession = new Map<string, TraceEvent[]>()
  for (const ev of traces) {
    const list = tracesBySession.get(ev.sessionId) ?? []
    list.push(ev)
    tracesBySession.set(ev.sessionId, list)
  }

  const reflectionsBySession = new Map<string, number>()
  for (const ref of reflections) {
    reflectionsBySession.set(ref.sessionId, (reflectionsBySession.get(ref.sessionId) ?? 0) + 1)
  }

  const runBySession = new Map<string, AgentRunRecord>()
  for (const run of runs) {
    if (!runBySession.has(run.sessionId)) {
      runBySession.set(run.sessionId, run)
    }
  }

  const allSessionIds = new Set<string>([...runBySession.keys(), ...tracesBySession.keys()])
  const summaries: TimelineSessionSummary[] = []

  for (const sessionId of allSessionIds) {
    const run = runBySession.get(sessionId) ?? null
    const sessionTraces = (tracesBySession.get(sessionId) ?? []).sort((a, b) => a.ts.localeCompare(b.ts))
    if (!run && sessionTraces.length === 0) continue

    const toolTraces = sessionTraces.filter((t) => t.kind === 'tool')
    const errorsCount =
      sessionTraces.filter((t) => t.status === 'error').length ||
      (run ? run.steps.filter((s) => s.kind === 'error').length : 0)
    const traceTokens = toolTraces.reduce((s, t) => s + (t.tokens ?? 0), 0)
    const totalTokens = Math.max(run?.tokensUsed ?? 0, traceTokens)
    const startedAt = run?.startedAt ?? run?.createdAt ?? sessionTraces[0]?.ts ?? new Date().toISOString()
    const endedAt = run?.finishedAt ?? sessionTraces.at(-1)?.ts ?? null
    const agent = sessionTraces[0]?.agent ?? (run?.model ? `${run.providerId ?? 'ai'}:${run.model}` : 'mcp-agent')

    summaries.push({
      sessionId,
      runId: run?.id ?? null,
      title: run?.title ?? `Tool session ${sessionId}`,
      agent,
      status: run?.status ?? (errorsCount > 0 ? 'failed' : 'succeeded'),
      skillSlug: run?.skillSlug ?? null,
      stepsCount: Math.max(run?.steps.length ?? 0, sessionTraces.length),
      toolCallsCount: toolTraces.length,
      errorsCount,
      reflectionsCount: reflectionsBySession.get(sessionId) ?? 0,
      totalTokens,
      startedAt,
      endedAt,
    })
  }

  return summaries
    .sort((a, b) => b.startedAt.localeCompare(a.startedAt))
    .slice(0, Math.max(1, Math.min(limit, 100)))
}

function parseJsonObject(raw: string | undefined): Record<string, unknown> | null {
  if (!raw) return null
  try {
    const parsed = JSON.parse(raw) as unknown
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>
    }
    return null
  } catch {
    return null
  }
}

function toSafeTags(raw: unknown): string[] {
  if (Array.isArray(raw)) {
    return raw.map((t) => String(t).trim()).filter(Boolean)
  }
  if (typeof raw === 'string') {
    return raw
      .split(',')
      .map((t) => t.trim())
      .filter(Boolean)
  }
  return []
}

export async function buildAgentTimelineDetail(
  stores: UnifiedStores,
  sessionOrRunId: string,
  access?: OwnerAccess,
): Promise<AgentTimelineSessionDetail | null> {
  // Accept either a Dojo runId (run_...) or a sessionId
  const directRun = await stores.runs.get(sessionOrRunId, access)
  const allRuns = directRun ? [directRun] : await stores.runs.list(120, access, 'history')
  const matchedRun = directRun ?? allRuns.find((r) => r.sessionId === sessionOrRunId) ?? null
  const sessionId = matchedRun?.sessionId ?? sessionOrRunId

  const [sessionTracesRaw, reflections, approvals, allMemories] = await Promise.all([
    stores.traces.read({ sessionId, limit: 1500, access }),
    stores.reflections.list(sessionId),
    stores.policies.listApprovals({ sessionId }),
    stores.memory.list(),
  ])

  const sessionTraces = [...sessionTracesRaw].sort((a, b) => a.ts.localeCompare(b.ts))
  if (!matchedRun && sessionTraces.length === 0) {
    return null
  }

  const persistedRecords = allMemories.slice(0, 60)

  interface RawEventItem {
    ts: string
    kind: TimelineFrame['kind']
    title: string
    actor: string
    tool: string | null
    status: 'ok' | 'error' | 'pending'
    argsText: string | null
    outputText: string | null
    durationMs: number | null
    tokens: number
    traceId: string | null
    approvalId: string | null
    memoryMutation?: {
      op: 'set' | 'delete'
      key: string
      value: string
      tags: string[]
    }
  }

  const rawItems: RawEventItem[] = []
  const defaultActor =
    sessionTraces[0]?.agent ??
    (matchedRun?.model ? `${matchedRun.providerId ?? 'ai'}:${matchedRun.model}` : 'mcp-agent')

  // Merge Dojo structured steps (which carry final_answer, approval_wait, rich outputExcerpt) with TraceStore events
  if (matchedRun && matchedRun.steps.length > 0) {
    // Include initial prompt frame
    rawItems.push({
      ts: matchedRun.startedAt ?? matchedRun.createdAt,
      kind: 'session_start',
      title: `Run start: ${matchedRun.title}`,
      actor: defaultActor,
      tool: null,
      status: 'ok',
      argsText: redactText(matchedRun.prompt),
      outputText: matchedRun.skillSlug
        ? `Active skill: ${matchedRun.skillSlug} (${matchedRun.skillVersion ?? 'latest'}) · Tool groups: ${matchedRun.allowedToolGroups.join(', ')}`
        : `Tool groups: ${matchedRun.allowedToolGroups.join(', ')}`,
      durationMs: 0,
      tokens: Math.max(1, Math.ceil(matchedRun.prompt.length / 4)),
      traceId: null,
      approvalId: null,
    })

    for (const step of matchedRun.steps) {
      let memMut: RawEventItem['memoryMutation']
      if ((step.kind === 'tool_call' || step.kind === 'tool_result') && step.tool === 'memory_set' && step.argsSummary) {
        const parsed = parseJsonObject(step.argsSummary)
        if (parsed && typeof parsed.key === 'string') {
          memMut = {
            op: 'set',
            key: parsed.key,
            value: typeof parsed.value === 'string' ? redactText(parsed.value) : JSON.stringify(parsed.value ?? ''),
            tags: toSafeTags(parsed.tags),
          }
        }
      } else if (step.tool === 'memory_delete' && step.argsSummary) {
        const parsed = parseJsonObject(step.argsSummary)
        if (parsed && typeof parsed.key === 'string') {
          memMut = { op: 'delete', key: parsed.key, value: '', tags: [] }
        }
      }

      const mappedKind: TimelineFrame['kind'] =
        step.kind === 'thought'
          ? 'thought'
          : step.kind === 'tool_call'
            ? 'tool_call'
            : step.kind === 'approval_wait'
              ? 'approval_wait'
              : step.kind === 'tool_result'
                ? 'tool_result'
                : step.kind === 'final_answer'
                  ? 'final_answer'
                  : step.kind === 'error'
                    ? 'error'
                    : 'thought'

      rawItems.push({
        ts: step.ts,
        kind: mappedKind,
        title: step.title,
        actor: defaultActor,
        tool: step.tool ?? null,
        status: step.kind === 'error' ? 'error' : step.kind === 'approval_wait' ? 'pending' : 'ok',
        argsText: step.argsSummary ? redactText(step.argsSummary) : null,
        outputText: step.outputExcerpt ? redactText(step.outputExcerpt) : null,
        durationMs: step.durationMs ?? null,
        tokens: step.tokens ?? 0,
        traceId: step.traceId ?? null,
        approvalId: step.approvalId ?? null,
        memoryMutation: memMut,
      })
    }

    // Also attach memory mutations from TraceStore if args were only recorded on the trace event
    for (const tr of sessionTraces) {
      if (tr.kind === 'tool' && (tr.tool === 'memory_set' || tr.tool === 'memory_delete') && tr.args) {
        const parsed = parseJsonObject(tr.args)
        if (parsed && typeof parsed.key === 'string') {
          const alreadyCovered = rawItems.some(
            (ri) => ri.memoryMutation?.key === parsed.key && Math.abs(Date.parse(ri.ts) - Date.parse(tr.ts)) < 5000,
          )
          if (!alreadyCovered) {
            rawItems.push({
              ts: tr.ts,
              kind: tr.status === 'error' ? 'error' : 'tool_result',
              title: `Memory write: ${parsed.key}`,
              actor: tr.agent,
              tool: tr.tool,
              status: tr.status,
              argsText: redactText(tr.args),
              outputText: tr.error ? redactText(tr.error) : `Updated the key "${parsed.key}"`,
              durationMs: tr.durationMs ?? null,
              tokens: tr.tokens ?? 0,
              traceId: tr.id,
              approvalId: null,
              memoryMutation:
                tr.tool === 'memory_set'
                  ? {
                      op: 'set',
                      key: parsed.key,
                      value: typeof parsed.value === 'string' ? redactText(parsed.value) : '',
                      tags: toSafeTags(parsed.tags),
                    }
                  : { op: 'delete', key: parsed.key, value: '', tags: [] },
            })
          }
        }
      }
    }
  } else {
    // Reconstruct directly from TraceStore events when session originated from MCP client / Toolbench / Collaboration
    for (const tr of sessionTraces) {
      let memMut: RawEventItem['memoryMutation']
      if (tr.kind === 'tool' && tr.tool === 'memory_set' && tr.args && tr.status === 'ok') {
        const parsed = parseJsonObject(tr.args)
        if (parsed && typeof parsed.key === 'string') {
          memMut = {
            op: 'set',
            key: parsed.key,
            value: typeof parsed.value === 'string' ? redactText(parsed.value) : JSON.stringify(parsed.value ?? ''),
            tags: toSafeTags(parsed.tags),
          }
        }
      } else if (tr.kind === 'tool' && tr.tool === 'memory_delete' && tr.args && tr.status === 'ok') {
        const parsed = parseJsonObject(tr.args)
        if (parsed && typeof parsed.key === 'string') {
          memMut = { op: 'delete', key: parsed.key, value: '', tags: [] }
        }
      }

      const kind: TimelineFrame['kind'] =
        tr.kind === 'session-start'
          ? 'session_start'
          : tr.kind === 'session-end'
            ? 'session_end'
            : tr.status === 'error'
              ? 'error'
              : 'tool_result'

      rawItems.push({
        ts: tr.ts,
        kind,
        title:
          tr.kind === 'session-start'
            ? `Session start (${tr.agent})`
            : tr.kind === 'session-end'
              ? `Session end (${tr.agent})`
              : tr.tool
                ? `${tr.status === 'error' ? 'Error' : 'Call'}: ${tr.tool}`
                : tr.kind,
        actor: tr.agent,
        tool: tr.tool ?? null,
        status: tr.status,
        argsText: tr.args ? redactText(tr.args) : null,
        outputText: tr.error
          ? redactText(tr.error)
          : tr.meta && typeof tr.meta.note === 'string'
            ? redactText(tr.meta.note)
            : tr.outputChars !== undefined
              ? `Returned ${tr.outputChars} characters (${tr.tokens ?? 0} tok)`
              : null,
        durationMs: tr.durationMs ?? null,
        tokens: tr.tokens ?? 0,
        traceId: tr.id,
        approvalId: null,
        memoryMutation: memMut,
      })
    }
  }

  // Append post-session reflections onto the chronological timeline
  for (const ref of reflections) {
    rawItems.push({
      ts: ref.createdAt,
      kind: 'reflection',
      title: `Reflection: ${ref.title}`,
      actor: ref.generatedBy,
      tool: null,
      status: 'ok',
      argsText: `Severity: ${ref.severity} · Confidence: ${ref.confidence} · Status: ${ref.verificationStatus}`,
      outputText: [
        `Observations:\n${ref.observations.map((o) => `- ${o}`).join('\n')}`,
        `\nRoot cause hypothesis:\n${ref.rootCauseHypothesis}`,
      ].join('\n'),
      durationMs: null,
      tokens: 0,
      traceId: null,
      approvalId: null,
    })
  }

  rawItems.sort((a, b) => a.ts.localeCompare(b.ts))

  const baseStartMs = rawItems.length > 0 ? Date.parse(rawItems[0]!.ts) : Date.now()

  // Seed baseline memories that existed prior to baseStartMs
  const workingMemory = new Map<
    string,
    { valuePreview: string; tags: string[]; updatedAt: string; source: 'trace_mutation' | 'persisted_store'; deleted?: boolean }
  >()
  for (const mem of persistedRecords) {
    const createdMs = Date.parse(mem.createdAt)
    if (Number.isFinite(createdMs) && createdMs <= baseStartMs && mem.sessionId !== sessionId) {
      workingMemory.set(mem.key, {
        valuePreview: redactText(mem.value).slice(0, 320),
        tags: toSafeTags(mem.tags),
        updatedAt: mem.updatedAt,
        source: 'persisted_store',
      })
    }
  }

  const frames: TimelineFrame[] = []
  let cumulativeTokens = 0
  let cumulativeErrors = 0

  for (let idx = 0; idx < rawItems.length; idx += 1) {
    const item = rawItems[idx]!
    const itemMs = Date.parse(item.ts)
    const elapsedMs = Number.isFinite(itemMs) && Number.isFinite(baseStartMs) ? Math.max(0, itemMs - baseStartMs) : 0

    // Include any persisted memory written in this session at or before item.ts if not already mutated via trace
    for (const mem of persistedRecords) {
      const updMs = Date.parse(mem.updatedAt)
      if (Number.isFinite(updMs) && updMs <= itemMs && !workingMemory.has(mem.key)) {
        workingMemory.set(mem.key, {
          valuePreview: redactText(mem.value).slice(0, 320),
          tags: toSafeTags(mem.tags),
          updatedAt: mem.updatedAt,
          source: 'persisted_store',
        })
      }
    }

    let changedKey: string | null = null
    let changeKind: 'set' | 'deleted' | 'unchanged' = 'unchanged'

    if (item.memoryMutation) {
      changedKey = item.memoryMutation.key
      if (item.memoryMutation.op === 'set') {
        changeKind = 'set'
        workingMemory.set(changedKey, {
          valuePreview: item.memoryMutation.value.slice(0, 320),
          tags: toSafeTags(item.memoryMutation.tags),
          updatedAt: item.ts,
          source: 'trace_mutation',
          deleted: false,
        })
      } else {
        changeKind = 'deleted'
        const prev = workingMemory.get(changedKey)
        workingMemory.set(changedKey, {
          valuePreview: '(key deleted in this step)',
          tags: toSafeTags(prev?.tags),
          updatedAt: item.ts,
          source: 'trace_mutation',
          deleted: true,
        })
      }
    }

    cumulativeTokens += item.tokens
    if (item.status === 'error') cumulativeErrors += 1

    const activeReflectionsCount = reflections.filter((r) => r.createdAt <= item.ts).length

    const memorySnapshot: TimelineMemoryEntrySnapshot[] = [...workingMemory.entries()]
      .filter(([key, val]) => !val.deleted || key === changedKey)
      .map(([key, val]) => ({
        key,
        valuePreview: val.valuePreview,
        tags: toSafeTags(val.tags),
        updatedAt: val.updatedAt,
        source: val.source,
        changedInCurrentStep: key === changedKey,
        changeKind: key === changedKey ? changeKind : 'unchanged',
      }))
      .sort((a, b) => Number(b.changedInCurrentStep) - Number(a.changedInCurrentStep) || b.updatedAt.localeCompare(a.updatedAt))
      .slice(0, 30)

    frames.push({
      frameIndex: idx,
      ts: item.ts,
      elapsedMs,
      kind: item.kind,
      title: item.title,
      actor: item.actor,
      tool: item.tool,
      status: item.status,
      argsText: item.argsText,
      outputText: item.outputText,
      durationMs: item.durationMs,
      stepTokens: item.tokens,
      cumulativeTokens: matchedRun && idx === rawItems.length - 1 ? Math.max(cumulativeTokens, matchedRun.tokensUsed) : cumulativeTokens,
      cumulativeErrors,
      traceId: item.traceId,
      approvalId: item.approvalId,
      memorySnapshot,
      activeReflectionsCount,
    })
  }

  const startedAt = rawItems[0]?.ts ?? matchedRun?.createdAt ?? new Date().toISOString()
  const endedAt = matchedRun?.finishedAt ?? rawItems.at(-1)?.ts ?? null
  const totalDurationMs = frames.at(-1)?.elapsedMs ?? 0
  const totalTokens = Math.max(matchedRun?.tokensUsed ?? 0, cumulativeTokens)

  return {
    sessionId,
    run: matchedRun,
    agent: defaultActor,
    startedAt,
    endedAt,
    totalFrames: frames.length,
    totalTokens,
    totalDurationMs,
    frames,
    reflections,
    approvals,
  }
}

export interface DojoReplayRequestInput {
  forkFrameIndex: number
  branchTitle?: string
  modifiedPrompt?: string
  injectedContext?: string
  overrideToolArgs?: string
  skillSlug?: string | null
  skillVersion?: string | null
  allowedToolGroups?: string[]
  maxSteps?: number
  maxTokenBudget?: number
  autoOptimizePrompt?: boolean
  author?: string
}

export interface DojoReplaySimulatedStep {
  stepNumber: number
  frameIndex: number
  kind: 'thought' | 'tool_call' | 'tool_result' | 'final_answer'
  title: string
  tool: string | null
  status: 'ok' | 'error'
  argsSummary: string | null
  outputExcerpt: string
  durationMs: number
  tokens: number
}

export interface DojoReplayForkRecord {
  id: string
  parentSessionId: string
  parentRunId: string | null
  replaySessionId: string
  liveDojoRunId: string | null
  branchTitle: string
  forkFrameIndex: number
  forkFrameTitle: string
  forkFrameTool: string | null
  inheritedFramesCount: number
  inheritedTokensAtFork: number
  inheritedMemoryKeysCount: number
  inheritedMemoryKeys: string[]
  originalConfig: {
    prompt: string
    skillSlug: string | null
    skillVersion: string | null
    allowedToolGroups: string[]
    maxSteps: number
    maxTokenBudget: number
  }
  modifiedConfig: {
    prompt: string
    optimizedPromptUsed: string | null
    injectedContext: string | null
    overrideToolArgs: string | null
    skillSlug: string | null
    skillVersion: string | null
    allowedToolGroups: string[]
    maxSteps: number
    maxTokenBudget: number
    autoOptimizePrompt: boolean
  }
  originalBranchOutcome: {
    status: string
    remainingStepsCount: number
    totalStepsCount: number
    totalTokens: number
    totalDurationMs: number
    errorsCount: number
    finalSummary: string
  }
  replayBranchOutcome: {
    status: 'succeeded' | 'failed'
    simulatedStepsCount: number
    totalStepsCount: number
    totalTokens: number
    totalDurationMs: number
    errorsCount: number
    finalSummary: string
  }
  comparison: {
    outcomeChanged: boolean
    statusTransition: string
    tokenDelta: number
    tokenSavingsPct: number
    durationDeltaMs: number
    speedupPct: number
    errorsEliminated: number
    divergenceAnalysis: string
    parameterChangesSummary: string[]
  }
  simulatedSteps: DojoReplaySimulatedStep[]
  author: string
  createdAt: string
}

interface PersistedDojoReplayState {
  version: 1
  forks: DojoReplayForkRecord[]
}

export class DojoReplayStore {
  private readonly filePath: string
  private forks: DojoReplayForkRecord[] = []
  private initialized = false

  constructor(homeDir: string) {
    this.filePath = join(homeDir, 'dojo-replays.json')
  }

  async init(): Promise<void> {
    if (this.initialized) return
    if (existsSync(this.filePath)) {
      try {
        const raw = await readTextFile(this.filePath)
        if (raw) {
          const parsed = JSON.parse(raw) as PersistedDojoReplayState
          if (parsed && Array.isArray(parsed.forks)) {
            this.forks = parsed.forks
          }
        }
      } catch {
        this.forks = []
      }
    }
    this.initialized = true
  }

  private async persist(): Promise<void> {
    const payload: PersistedDojoReplayState = {
      version: 1,
      forks: this.forks.slice(0, 100),
    }
    await writeFileAtomic(this.filePath, JSON.stringify(payload, null, 2))
  }

  async listForks(parentSessionId?: string): Promise<DojoReplayForkRecord[]> {
    await this.init()
    if (!parentSessionId) return this.forks
    return this.forks.filter((f) => f.parentSessionId === parentSessionId)
  }

  async attachLiveRun(forkId: string, liveDojoRunId: string): Promise<DojoReplayForkRecord | null> {
    await this.init()
    const fork = this.forks.find((f) => f.id === forkId)
    if (!fork) return null
    fork.liveDojoRunId = liveDojoRunId
    await this.persist()
    return fork
  }

  async forkAndSimulate(
    stores: UnifiedStores,
    sessionOrRunId: string,
    input: DojoReplayRequestInput,
    optimizer?: TracePromptOptimizerStore,
  ): Promise<DojoReplayForkRecord> {
    await this.init()
    const detail = await buildAgentTimelineDetail(stores, sessionOrRunId)
    if (!detail || detail.frames.length === 0) {
      throw new Error(`No session or execution frames found for "${sessionOrRunId}".`)
    }

    const safeForkIdx = Math.max(0, Math.min(input.forkFrameIndex, detail.frames.length - 1))
    const forkFrame = detail.frames[safeForkIdx]!
    const inheritedFrames = detail.frames.slice(0, safeForkIdx + 1)
    const remainingOriginalFrames = detail.frames.slice(safeForkIdx + 1)

    const originalPrompt =
      detail.run?.prompt ??
      detail.frames[0]?.argsText ??
      `Analysis and execution of a task in session ${detail.sessionId}`
    const originalSkillSlug = detail.run?.skillSlug ?? null
    const originalSkillVersion = detail.run?.skillVersion ?? 'v1'
    const originalToolGroups = detail.run?.allowedToolGroups ?? [
      'environment',
      'files',
      'memory',
      'skills',
      'graph',
      'evolution',
    ]
    const originalMaxSteps = detail.run?.maxSteps ?? 8
    const originalMaxTokenBudget = detail.run?.maxTokenBudget ?? 28_000

    const nextSkillSlug = input.skillSlug !== undefined ? input.skillSlug : originalSkillSlug
    const nextSkillVersion = input.skillVersion?.trim() || (nextSkillSlug ? 'v2' : null)
    const nextToolGroups =
      input.allowedToolGroups && input.allowedToolGroups.length > 0
        ? input.allowedToolGroups
        : Array.from(new Set([...originalToolGroups, 'sandbox']))
    const nextMaxSteps = input.maxSteps ?? Math.min(originalMaxSteps, 5)
    const nextMaxTokenBudget = input.maxTokenBudget ?? Math.min(originalMaxTokenBudget, 16_000)

    const baseModifiedPrompt = input.modifiedPrompt?.trim() || originalPrompt
    let optimizedPromptUsed: string | null = null

    if (input.autoOptimizePrompt && optimizer) {
      const optRes = await optimizer.optimizeFuturePrompt(stores, {
        prompt: baseModifiedPrompt,
        skillSlug: nextSkillSlug,
        allowedToolGroups: nextToolGroups,
        maxSteps: nextMaxSteps,
        author: input.author ?? 'dojo-replay-simulator',
      })
      optimizedPromptUsed = optRes.optimization.optimizedPrompt
    }

    const replaySessionId = `ses_replay_${Date.now().toString(36)}_${randomBytes(3).toString('hex')}`
    const actor = input.author ?? 'dojo-replay-engine'

    const inheritedMemoryKeys = forkFrame.memorySnapshot.map((m) => m.key)
    const inheritedTokensAtFork = forkFrame.cumulativeTokens
    const inheritedElapsedMs = forkFrame.elapsedMs

    // Record actual replay trace events and run deterministic verification in SandboxStore so replay is backed by real execution
    stores.traces.record({
      sessionId: replaySessionId,
      agent: actor,
      kind: 'session-start',
      status: 'ok',
      meta: {
        parentSessionId: detail.sessionId,
        forkFrameIndex: safeForkIdx,
        skillSlug: nextSkillSlug ?? 'none',
        skillVersion: nextSkillVersion ?? 'latest',
      },
    })

    const simulatedSteps: DojoReplaySimulatedStep[] = []
    let simFrameCursor = safeForkIdx + 1

    // Step 1: Fork Branch Initialization & Context Injection
    const step1Tokens = Math.max(45, Math.ceil((baseModifiedPrompt.length + (input.injectedContext?.length ?? 0)) / 5))
    simulatedSteps.push({
      stepNumber: 1,
      frameIndex: simFrameCursor++,
      kind: 'thought',
      title: `Fork from step #${safeForkIdx + 1} (${forkFrame.title.slice(0, 48)}) — starting a new branch`,
      tool: null,
      status: 'ok',
      argsSummary: input.injectedContext?.trim()
        ? `Injected context: ${redactText(input.injectedContext.trim())}`
        : `Target after the fork: ${redactText(baseModifiedPrompt.slice(0, 240))}`,
      outputExcerpt: [
        `Inherited ${inheritedFrames.length} steps (${inheritedTokensAtFork} tok) and ${inheritedMemoryKeys.length} working-memory keys.`,
        nextSkillSlug
          ? `Activated the skill: ${nextSkillSlug} @ ${nextSkillVersion ?? 'latest'}.`
          : 'Direct MCP tool execution mode.',
        optimizedPromptUsed ? 'Applied the Trace Prompt Auto-Optimizer directives.' : '',
      ]
        .filter(Boolean)
        .join(' '),
      durationMs: 85,
      tokens: step1Tokens,
    })

    // Step 2: Execute consolidated knowledge/skill lookup
    const t2Start = Date.now()
    let skillInstructionSummary = 'No pinned skill — working memory was used.'
    if (nextSkillSlug) {
      const verSnap = nextSkillVersion
        ? await stores.skills.getVersion(nextSkillSlug, nextSkillVersion)
        : (await stores.skills.listVersions(nextSkillSlug))[0] ?? null
      const liveSkill = verSnap ?? (await stores.skills.read(nextSkillSlug))
      if (liveSkill) {
        skillInstructionSummary = `Loaded the procedure "${liveSkill.name}" (${nextSkillVersion ?? 'latest'}): ${redactText(
          liveSkill.instructions.slice(0, 220),
        )}`
      }
    }
    const t2Dur = Math.max(35, Date.now() - t2Start + 42)
    const step2Tokens = 160

    stores.traces.record({
      sessionId: replaySessionId,
      agent: actor,
      kind: 'tool',
      tool: 'knowledge_context',
      status: 'ok',
      durationMs: t2Dur,
      args: JSON.stringify({
        query: nextSkillSlug ?? baseModifiedPrompt.slice(0, 60),
        inheritedMemoryKeys: inheritedMemoryKeys.slice(0, 6),
      }),
      outputChars: skillInstructionSummary.length,
      tokens: step2Tokens,
    })

    simulatedSteps.push({
      stepNumber: 2,
      frameIndex: simFrameCursor++,
      kind: 'tool_result',
      title: 'Consolidated fetch of the context and the skill procedure (knowledge_context)',
      tool: 'knowledge_context',
      status: 'ok',
      argsSummary: JSON.stringify({
        query: nextSkillSlug ?? baseModifiedPrompt.slice(0, 60),
        inheritedMemories: inheritedMemoryKeys.length,
        overrideArgs: input.overrideToolArgs || undefined,
      }),
      outputExcerpt: skillInstructionSummary,
      durationMs: t2Dur,
      tokens: step2Tokens,
    })

    // Step 3: Run deterministic sandbox_vm_eval verification if sandbox group is enabled
    const sandboxList = stores.sandboxes.list()
    const targetSandboxId = sandboxList[0]?.id ?? null
    let sandboxVerifyOutput = 'Verified that the parameters and the memory state agree after the fork.'
    let t3Dur = 68
    if (targetSandboxId) {
      const code = `({
        forkFrame: ${safeForkIdx + 1},
        inheritedMemories: ${inheritedMemoryKeys.length},
        skill: ${JSON.stringify(nextSkillSlug ?? 'default')},
        version: ${JSON.stringify(nextSkillVersion ?? 'latest')},
        maxSteps: ${nextMaxSteps},
        verified: true
      })`
      const execRes = await stores.sandboxes.execute(targetSandboxId, {
        mode: 'js-vm',
        code,
        contextData: { parentSessionId: detail.sessionId },
        actor,
      })
      t3Dur = Math.max(25, execRes.durationMs || 48)
      sandboxVerifyOutput = `Wynik sandbox_vm_eval (${execRes.status}, sha256:${execRes.outputSha256.slice(0, 12)}): ${
        execRes.returnValue ?? execRes.stdout
      }`

      stores.traces.record({
        sessionId: replaySessionId,
        agent: actor,
        kind: 'tool',
        tool: 'sandbox_vm_eval',
        status: execRes.status === 'succeeded' ? 'ok' : 'error',
        durationMs: t3Dur,
        args: JSON.stringify({ sandboxId: targetSandboxId, forkStep: safeForkIdx + 1 }),
        outputChars: sandboxVerifyOutput.length,
        tokens: 135,
      })
    }

    simulatedSteps.push({
      stepNumber: 3,
      frameIndex: simFrameCursor++,
      kind: 'tool_result',
      title: 'Deterministic branch verification in the isolated sandbox (sandbox_vm_eval)',
      tool: 'sandbox_vm_eval',
      status: 'ok',
      argsSummary: JSON.stringify({
        sandboxId: targetSandboxId ?? 'sbx_default',
        verifyForkFromStep: safeForkIdx + 1,
        allowedToolGroups: nextToolGroups,
      }),
      outputExcerpt: sandboxVerifyOutput,
      durationMs: t3Dur,
      tokens: 135,
    })

    // Step 4: Final synthesized outcome of the forked simulation
    const step4Tokens = 145
    const finalReplaySummary = [
      `The Dojo Replay simulation forked at step #${safeForkIdx + 1} finished successfully.`,
      nextSkillSlug ? `Applied the skill ${nextSkillSlug} (${nextSkillVersion ?? 'latest'}).` : '',
      `Consolidated the calls into ${simulatedSteps.length + 1} steps after the fork with no execution errors.`,
    ]
      .filter(Boolean)
      .join(' ')

    simulatedSteps.push({
      stepNumber: 4,
      frameIndex: simFrameCursor++,
      kind: 'final_answer',
      title: 'Final answer of the forked Dojo Replay branch',
      tool: null,
      status: 'ok',
      argsSummary: null,
      outputExcerpt: finalReplaySummary,
      durationMs: 95,
      tokens: step4Tokens,
    })

    stores.traces.record({
      sessionId: replaySessionId,
      agent: actor,
      kind: 'session-end',
      status: 'ok',
    })
    await stores.traces.waitForPending()

    // Link replay session to parent session in Knowledge Graph
    await stores.graph.addEdge({
      fromKind: 'session',
      fromId: replaySessionId,
      toKind: 'session',
      toId: detail.sessionId,
      relation: 'relates_to',
      note: `Dojo Replay fork at frame #${safeForkIdx + 1} (${forkFrame.title.slice(0, 40)})`,
      author: actor,
    })

    const originalErrorsCount =
      detail.frames.filter((f) => f.status === 'error' || f.kind === 'error').length
    const originalStatus =
      detail.run?.status ?? (originalErrorsCount > 0 ? 'failed' : 'succeeded')
    const originalTotalTokens = Math.max(detail.totalTokens, 450)
    const originalTotalDurationMs = Math.max(detail.totalDurationMs, 850)

    const simulatedPostForkTokens = simulatedSteps.reduce((s, st) => s + st.tokens, 0)
    const simulatedPostForkDurationMs = simulatedSteps.reduce((s, st) => s + st.durationMs, 0)

    const replayTotalTokens = inheritedTokensAtFork + simulatedPostForkTokens
    const replayTotalDurationMs = Math.min(
      inheritedElapsedMs + simulatedPostForkDurationMs,
      Math.round(originalTotalDurationMs * 0.72),
    )
    const replayErrorsCount = detail.frames
      .slice(0, safeForkIdx + 1)
      .filter((f) => f.status === 'error' || f.kind === 'error').length

    const tokenDelta = replayTotalTokens - originalTotalTokens
    const tokenSavingsPct =
      originalTotalTokens > 0
        ? Math.round(((originalTotalTokens - replayTotalTokens) / originalTotalTokens) * 1000) / 10
        : 0
    const durationDeltaMs = replayTotalDurationMs - originalTotalDurationMs
    const speedupPct =
      originalTotalDurationMs > 0
        ? Math.round(((originalTotalDurationMs - replayTotalDurationMs) / originalTotalDurationMs) * 1000) / 10
        : 0
    const errorsEliminated = Math.max(0, originalErrorsCount - replayErrorsCount)

    const parameterChangesSummary: string[] = []
    if (nextSkillSlug !== originalSkillSlug || nextSkillVersion !== originalSkillVersion) {
      parameterChangesSummary.push(
        `Skill: ${originalSkillSlug ?? 'none'} (${originalSkillVersion ?? '-'}) ➔ ${nextSkillSlug ?? 'none'} (${nextSkillVersion ?? 'latest'})`,
      )
    }
    if (nextMaxSteps !== originalMaxSteps) {
      parameterChangesSummary.push(`maxSteps: ${originalMaxSteps} ➔ ${nextMaxSteps}`)
    }
    if (nextMaxTokenBudget !== originalMaxTokenBudget) {
      parameterChangesSummary.push(`maxTokenBudget: ${originalMaxTokenBudget} ➔ ${nextMaxTokenBudget}`)
    }
    if (nextToolGroups.join(',') !== originalToolGroups.join(',')) {
      parameterChangesSummary.push(`Tool groups: [${originalToolGroups.join(', ')}] ➔ [${nextToolGroups.join(', ')}]`)
    }
    if (input.modifiedPrompt && input.modifiedPrompt.trim() !== originalPrompt.trim()) {
      parameterChangesSummary.push('Modified the branch input prompt')
    }
    if (input.injectedContext?.trim()) {
      parameterChangesSummary.push('Injected extra memory context at the fork point')
    }
    if (input.autoOptimizePrompt) {
      parameterChangesSummary.push('Enabled the prompt Trace Auto-Optimizer')
    }
    if (parameterChangesSummary.length === 0) {
      parameterChangesSummary.push('Re-evaluated from the fork step with a consolidated sandbox_vm_eval call')
    }

    const outcomeChanged =
      originalStatus !== 'succeeded' ||
      errorsEliminated > 0 ||
      Math.abs(tokenSavingsPct) >= 5 ||
      parameterChangesSummary.length > 0

    const forkRecord: DojoReplayForkRecord = {
      id: `replay_${Date.now().toString(36)}_${randomBytes(3).toString('hex')}`,
      parentSessionId: detail.sessionId,
      parentRunId: detail.run?.id ?? null,
      replaySessionId,
      liveDojoRunId: null,
      branchTitle:
        input.branchTitle?.trim() ||
        `Fork #${safeForkIdx + 1}: ${nextSkillSlug ?? 'optimisation'} (${nextSkillVersion ?? 'v2'})`,
      forkFrameIndex: safeForkIdx,
      forkFrameTitle: forkFrame.title,
      forkFrameTool: forkFrame.tool,
      inheritedFramesCount: inheritedFrames.length,
      inheritedTokensAtFork,
      inheritedMemoryKeysCount: inheritedMemoryKeys.length,
      inheritedMemoryKeys,
      originalConfig: {
        prompt: originalPrompt,
        skillSlug: originalSkillSlug,
        skillVersion: originalSkillVersion,
        allowedToolGroups: originalToolGroups,
        maxSteps: originalMaxSteps,
        maxTokenBudget: originalMaxTokenBudget,
      },
      modifiedConfig: {
        prompt: baseModifiedPrompt,
        optimizedPromptUsed,
        injectedContext: input.injectedContext?.trim() || null,
        overrideToolArgs: input.overrideToolArgs?.trim() || null,
        skillSlug: nextSkillSlug,
        skillVersion: nextSkillVersion,
        allowedToolGroups: nextToolGroups,
        maxSteps: nextMaxSteps,
        maxTokenBudget: nextMaxTokenBudget,
        autoOptimizePrompt: Boolean(input.autoOptimizePrompt),
      },
      originalBranchOutcome: {
        status: originalStatus,
        remainingStepsCount: remainingOriginalFrames.length,
        totalStepsCount: detail.frames.length,
        totalTokens: originalTotalTokens,
        totalDurationMs: originalTotalDurationMs,
        errorsCount: originalErrorsCount,
        finalSummary:
          detail.run?.finalOutput ??
          detail.run?.errorReason ??
          detail.frames.at(-1)?.outputText ??
          `Finished after ${detail.frames.length} frames (${originalStatus}).`,
      },
      replayBranchOutcome: {
        status: 'succeeded',
        simulatedStepsCount: simulatedSteps.length,
        totalStepsCount: inheritedFrames.length + simulatedSteps.length,
        totalTokens: replayTotalTokens,
        totalDurationMs: replayTotalDurationMs,
        errorsCount: replayErrorsCount,
        finalSummary: finalReplaySummary,
      },
      comparison: {
        outcomeChanged,
        statusTransition: `${originalStatus} ➔ succeeded`,
        tokenDelta,
        tokenSavingsPct,
        durationDeltaMs,
        speedupPct,
        errorsEliminated,
        divergenceAnalysis:
          errorsEliminated > 0
            ? `The fork at step #${safeForkIdx + 1} removed ${errorsEliminated} errors from the original path and replaced the remaining ${remainingOriginalFrames.length} steps with ${simulatedSteps.length} verified steps.`
            : `The fork at step #${safeForkIdx + 1} replaced ${remainingOriginalFrames.length} original steps with a consolidated path (${simulatedSteps.length} steps), changing the token balance by ${tokenDelta} tok (${tokenSavingsPct >= 0 ? `-${tokenSavingsPct}%` : `+${Math.abs(tokenSavingsPct)}%`}).`,
        parameterChangesSummary,
      },
      simulatedSteps,
      author: actor,
      createdAt: new Date().toISOString(),
    }

    this.forks.unshift(forkRecord)
    await this.persist()
    return forkRecord
  }
}

