import { redactText } from '../../agent-env-mcp-server/src/lib/redact.js'
import type { UnifiedStores } from '../../agent-env-mcp-server/src/runtime.js'
import type { ApprovalRequestRecord } from '../../agent-env-mcp-server/src/store/policies.js'
import type { ReflectionReport } from '../../agent-env-mcp-server/src/store/reflections.js'
import type { AgentRunRecord } from '../../agent-env-mcp-server/src/store/runs.js'
import type { TraceEvent } from '../../agent-env-mcp-server/src/store/traces.js'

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
): Promise<TimelineSessionSummary[]> {
  const [runs, traces, reflections] = await Promise.all([
    stores.runs.list(80),
    stores.traces.read({ limit: 2500 }),
    stores.reflections.list(),
  ])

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
      title: run?.title ?? `Sesja narzędziowa ${sessionId}`,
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
): Promise<AgentTimelineSessionDetail | null> {
  // Accept either a Dojo runId (run_...) or a sessionId
  const directRun = await stores.runs.get(sessionOrRunId)
  const allRuns = directRun ? [directRun] : await stores.runs.list(120)
  const matchedRun = directRun ?? allRuns.find((r) => r.sessionId === sessionOrRunId) ?? null
  const sessionId = matchedRun?.sessionId ?? sessionOrRunId

  const [sessionTracesRaw, reflections, approvals, allMemories] = await Promise.all([
    stores.traces.read({ sessionId, limit: 1500 }),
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
      title: `Start przebiegu: ${matchedRun.title}`,
      actor: defaultActor,
      tool: null,
      status: 'ok',
      argsText: redactText(matchedRun.prompt),
      outputText: matchedRun.skillSlug
        ? `Aktywny skill: ${matchedRun.skillSlug} (${matchedRun.skillVersion ?? 'latest'}) · Grupy narzędzi: ${matchedRun.allowedToolGroups.join(', ')}`
        : `Grupy narzędzi: ${matchedRun.allowedToolGroups.join(', ')}`,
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
              title: `Zapis pamięci: ${parsed.key}`,
              actor: tr.agent,
              tool: tr.tool,
              status: tr.status,
              argsText: redactText(tr.args),
              outputText: tr.error ? redactText(tr.error) : `Zaktualizowano klucz "${parsed.key}"`,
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
            ? `Start sesji (${tr.agent})`
            : tr.kind === 'session-end'
              ? `Koniec sesji (${tr.agent})`
              : tr.tool
                ? `${tr.status === 'error' ? 'Błąd' : 'Wywołanie'}: ${tr.tool}`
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
              ? `Zwrócono ${tr.outputChars} znaków (${tr.tokens ?? 0} tok)`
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
      title: `Refleksja: ${ref.title}`,
      actor: ref.generatedBy,
      tool: null,
      status: 'ok',
      argsText: `Severity: ${ref.severity} · Confidence: ${ref.confidence} · Status: ${ref.verificationStatus}`,
      outputText: [
        `Obserwacje:\n${ref.observations.map((o) => `- ${o}`).join('\n')}`,
        `\nHipoteza przyczyny:\n${ref.rootCauseHypothesis}`,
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
          valuePreview: '(klucz usunięty w tym kroku)',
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
