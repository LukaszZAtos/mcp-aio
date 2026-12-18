import { redactText } from '../../agent-env-mcp-server/src/lib/redact.js'
import type { OwnerAccess } from '../../agent-env-mcp-server/src/store/access.js'
import type { UnifiedStores } from '../../agent-env-mcp-server/src/runtime.js'
import { TOOL_GROUPS } from '../../agent-env-mcp-server/src/tools/env.js'

export type LogicFlowStageId =
  | 'orientation'
  | 'memory_graph'
  | 'exploration_io'
  | 'execution_mutation'
  | 'governance_evolution'

export interface LogicFlowStageMeta {
  id: LogicFlowStageId
  order: number
  shortLabel: string
  label: string
  description: string
  groups: string[]
}

export const LOGIC_FLOW_STAGES: LogicFlowStageMeta[] = [
  {
    id: 'orientation',
    order: 1,
    shortLabel: '01 · Orientation',
    label: '01 · Orientation and Context',
    description: 'Reads the environment, the skills, the prompt templates, the sources and the RAG index.',
    groups: ['environment', 'skills', 'prompts', 'sources', 'rag'],
  },
  {
    id: 'memory_graph',
    order: 2,
    shortLabel: '02 · Memory and Graph',
    label: '02 · Memory and Knowledge Graph',
    description: 'Reads and writes facts in durable memory and builds relations in the knowledge graph.',
    groups: ['memory', 'graph'],
  },
  {
    id: 'exploration_io',
    order: 3,
    shortLabel: '03 · I/O exploration',
    label: '03 · Files, Database and Network',
    description: 'Workspace file operations, SQLite queries, web page fetches, HTTP requests and MCP bridges.',
    groups: ['files', 'sqlite', 'web', 'http', 'mcp_bridge'],
  },
  {
    id: 'execution_mutation',
    order: 4,
    shortLabel: '04 · Execution',
    label: '04 · Execution and Deployments',
    description: 'Shell sandbox, processes, Git, workflows, containers, Cloudflare Pages, the CDP browser and tasks.',
    groups: ['sandbox', 'processes', 'git', 'workflows', 'apps', 'cloudflare', 'browser', 'tasks', 'automations'],
  },
  {
    id: 'governance_evolution',
    order: 5,
    shortLabel: '05 · Verification',
    label: '05 · Policies, Telemetry and Evolution',
    description: 'Consent gates, profiling, reflections, evaluations, execution traces, secrets and AI models.',
    groups: ['governance', 'evolution', 'traces', 'handovers', 'inference', 'secrets', 'tokens'],
  },
]

export interface HeatmapTraceSample {
  traceId: string
  sessionId: string
  ts: string
  tool: string
  status: 'ok' | 'error'
  durationMs: number
  tokens: number
  excerpt: string
}

export interface HeatmapCellRecord {
  cellKey: string
  skillSlug: string
  skillName: string
  columnId: string
  columnLabel: string
  columnKind: 'stage' | 'tool'
  callCount: number
  okCount: number
  errorCount: number
  errorRate: number
  avgLatencyMs: number
  p50LatencyMs: number
  p95LatencyMs: number
  maxLatencyMs: number
  totalTokens: number
  hotspotScore: number
  topTools: Array<{ tool: string; calls: number; errors: number; avgLatencyMs: number; p95LatencyMs: number }>
  samples: HeatmapTraceSample[]
}

export interface HeatmapSkillSummary {
  skillSlug: string
  skillName: string
  isUnassigned: boolean
  runsCount: number
  sessionsCount: number
  totalCalls: number
  errorCount: number
  errorRate: number
  avgLatencyMs: number
  p50LatencyMs: number
  p95LatencyMs: number
  maxLatencyMs: number
  totalTokens: number
  hotspotScore: number
  dominantStageId: LogicFlowStageId | null
}

export interface LogicFlowTransitionHotspot {
  fromStageId: LogicFlowStageId
  fromStageLabel: string
  toStageId: LogicFlowStageId
  toStageLabel: string
  transitionCount: number
  errorAfterTransitionCount: number
  errorRate: number
  avgNextLatencyMs: number
  p95NextLatencyMs: number
}

export interface PerformanceHeatmapResponse {
  generatedAt: string
  days: number
  filterSkill: string | null
  totals: {
    skillsActive: number
    totalCalls: number
    totalErrors: number
    overallErrorRate: number
    avgLatencyMs: number
    p50LatencyMs: number
    p95LatencyMs: number
    totalTokens: number
  }
  stages: LogicFlowStageMeta[]
  topToolColumns: Array<{ id: string; label: string; group: string; totalCalls: number }>
  skills: HeatmapSkillSummary[]
  stageCells: HeatmapCellRecord[]
  toolCells: HeatmapCellRecord[]
  flowTransitions: LogicFlowTransitionHotspot[]
}

const TOOL_TO_GROUP: Map<string, string> = (() => {
  const map = new Map<string, string>()
  for (const g of TOOL_GROUPS) {
    for (const t of g.tools) {
      map.set(t, g.group)
    }
  }
  return map
})()

const GROUP_TO_STAGE: Map<string, LogicFlowStageMeta> = (() => {
  const map = new Map<string, LogicFlowStageMeta>()
  for (const st of LOGIC_FLOW_STAGES) {
    for (const g of st.groups) {
      map.set(g, st)
    }
  }
  return map
})()

function resolveStageForTool(toolName: string): { group: string; stage: LogicFlowStageMeta } {
  const directGroup = TOOL_TO_GROUP.get(toolName)
  if (directGroup) {
    const stage = GROUP_TO_STAGE.get(directGroup) ?? LOGIC_FLOW_STAGES[2]!
    return { group: directGroup, stage }
  }
  if (toolName.startsWith('memory_')) return { group: 'memory', stage: LOGIC_FLOW_STAGES[1]! }
  if (toolName.startsWith('graph_') || toolName === 'knowledge_context') return { group: 'graph', stage: LOGIC_FLOW_STAGES[1]! }
  if (toolName.startsWith('skill_') || toolName.startsWith('prompt_') || toolName.startsWith('env_')) {
    return { group: 'skills', stage: LOGIC_FLOW_STAGES[0]! }
  }
  if (toolName.startsWith('fs_') || toolName.startsWith('db_') || toolName.startsWith('http_') || toolName.startsWith('web_')) {
    return { group: 'files', stage: LOGIC_FLOW_STAGES[2]! }
  }
  if (
    toolName.startsWith('sandbox_') ||
    toolName.startsWith('git_') ||
    toolName.startsWith('process_') ||
    toolName.startsWith('workflow_') ||
    toolName.startsWith('browser_')
  ) {
    return { group: 'sandbox', stage: LOGIC_FLOW_STAGES[3]! }
  }
  return { group: 'evolution', stage: LOGIC_FLOW_STAGES[4]! }
}

function percentile(values: number[], p: number): number {
  if (values.length === 0) return 0
  const sorted = [...values].sort((a, b) => a - b)
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1))
  return Math.round(sorted[idx] ?? 0)
}

function computeHotspotScore(calls: number, errorRate: number, p95LatencyMs: number): number {
  if (calls <= 0) return 0
  // Combines p95 latency pressure (normalized vs 1200ms reference) + error rate % + log volume factor
  const latencyNorm = Math.min(1, p95LatencyMs / 1200)
  const errorNorm = Math.min(1, errorRate / 50)
  const volumeWeight = Math.min(1.25, 0.45 + Math.log10(calls + 1) * 0.55)
  const raw = (latencyNorm * 52 + errorNorm * 48) * volumeWeight
  return Math.min(100, Math.round(raw * 10) / 10)
}

function extractSkillFromArgs(argsRaw?: string): string | null {
  if (!argsRaw) return null
  try {
    const parsed = JSON.parse(argsRaw) as Record<string, unknown>
    for (const k of ['slug', 'skillSlug', 'skill', 'name', 'targetName']) {
      const val = parsed[k]
      if (typeof val === 'string' && val.trim()) return val.trim()
    }
  } catch {
    // ignore non-json
  }
  return null
}

interface RawCellBucket {
  skillSlug: string
  skillName: string
  columnId: string
  columnLabel: string
  columnKind: 'stage' | 'tool'
  callCount: number
  okCount: number
  errorCount: number
  durations: number[]
  totalTokens: number
  toolsMap: Map<string, { calls: number; errors: number; durations: number[] }>
  samples: HeatmapTraceSample[]
}

export async function buildPerformanceHeatmapReport(
  stores: UnifiedStores,
  options?: { days?: number; skill?: string | null; nowMs?: number; access?: OwnerAccess },
): Promise<PerformanceHeatmapResponse> {
  const days = Math.min(Math.max(options?.days ?? 30, 1), 90)
  const nowMs = options?.nowMs ?? Date.now()
  const cutoffMs = nowMs - days * 86_400_000
  const filterSkill = options?.skill?.trim() || null

  const [skillMetas, runs, allEvalResults, allTraces] = await Promise.all([
    stores.skills.list(),
    stores.runs.list(600, options?.access),
    stores.evals.listResults({ limit: 300 }),
    stores.traces.read({ limit: 4000, access: options?.access }),
  ])
  const access = options?.access
  const visibleSessions = new Set<string>([
    ...runs.map((r) => r.sessionId),
    ...allTraces.map((t) => t.sessionId),
  ])
  const scoped = Boolean(access && !access.operator)
  const traces = scoped ? allTraces.filter((t) => visibleSessions.has(t.sessionId)) : allTraces
  const evalResults = scoped
    ? allEvalResults.filter((r) => visibleSessions.has(r.sessionId))
    : allEvalResults

  const skillNameBySlug = new Map<string, string>()
  for (const sm of skillMetas) {
    skillNameBySlug.set(sm.slug, sm.name)
  }
  const UNASSIGNED_SLUG = '__unassigned__'
  skillNameBySlug.set(UNASSIGNED_SLUG, 'Ad-hoc sessions (no pinned skill)')

  // Map sessionId -> skillSlug from Dojo runs and Eval runs
  const sessionToSkill = new Map<string, string>()
  const skillRunsCount = new Map<string, number>()

  for (const run of runs) {
    const runMs = Date.parse(run.createdAt)
    const slug = run.skillSlug?.trim() || UNASSIGNED_SLUG
    if (run.skillSlug?.trim() && !skillNameBySlug.has(slug)) {
      skillNameBySlug.set(slug, slug)
    }
    sessionToSkill.set(run.sessionId, slug)
    if (Number.isFinite(runMs) && runMs >= cutoffMs) {
      skillRunsCount.set(slug, (skillRunsCount.get(slug) ?? 0) + 1)
    }
  }

  for (const evRun of evalResults) {
    if (evRun.skillSlug?.trim()) {
      const slug = evRun.skillSlug.trim()
      if (!skillNameBySlug.has(slug)) skillNameBySlug.set(slug, slug)
      if (!sessionToSkill.has(evRun.sessionId)) {
        sessionToSkill.set(evRun.sessionId, slug)
      }
    }
  }

  // Also scan session traces where skill_read / skill_create was called so MCP sessions attribute to that skill
  const sortedTraces = [...traces].sort((a, b) => a.ts.localeCompare(b.ts))
  for (const tr of sortedTraces) {
    if (!sessionToSkill.has(tr.sessionId) && tr.kind === 'tool' && tr.tool && tr.tool.startsWith('skill_')) {
      const candidate = extractSkillFromArgs(tr.args)
      if (candidate && skillNameBySlug.has(candidate)) {
        sessionToSkill.set(tr.sessionId, candidate)
      }
    }
  }

  interface NormalizedCallEvent {
    id: string
    sessionId: string
    ts: string
    skillSlug: string
    skillName: string
    tool: string
    group: string
    stage: LogicFlowStageMeta
    status: 'ok' | 'error'
    durationMs: number
    tokens: number
    excerpt: string
  }

  const events: NormalizedCallEvent[] = []
  const tracedSessionIds = new Set<string>()

  for (const tr of sortedTraces) {
    if (tr.kind !== 'tool') continue
    const tsMs = Date.parse(tr.ts)
    if (!Number.isFinite(tsMs) || tsMs < cutoffMs) continue

    const tool = tr.tool?.trim() || 'unknown_tool'
    let skillSlug = sessionToSkill.get(tr.sessionId) ?? UNASSIGNED_SLUG
    if (skillSlug === UNASSIGNED_SLUG && tool.startsWith('skill_')) {
      const argSkill = extractSkillFromArgs(tr.args)
      if (argSkill && skillNameBySlug.has(argSkill)) {
        skillSlug = argSkill
      }
    }
    if (filterSkill && skillSlug !== filterSkill) continue

    const skillName = skillNameBySlug.get(skillSlug) ?? skillSlug
    const { group, stage } = resolveStageForTool(tool)
    const durationMs = typeof tr.durationMs === 'number' && Number.isFinite(tr.durationMs) ? Math.max(0, Math.round(tr.durationMs)) : 0
    const tokens = typeof tr.tokens === 'number' && Number.isFinite(tr.tokens) ? Math.max(0, Math.round(tr.tokens)) : 0
    const rawDetail = tr.error ? `ERROR: ${tr.error}` : tr.args ?? 'Call finished with status ok'

    tracedSessionIds.add(tr.sessionId)
    events.push({
      id: tr.id,
      sessionId: tr.sessionId,
      ts: tr.ts,
      skillSlug,
      skillName,
      tool,
      group,
      stage,
      status: tr.status === 'error' ? 'error' : 'ok',
      durationMs,
      tokens,
      excerpt: redactText(rawDetail).slice(0, 260),
    })
  }

  // Fallback: if a Dojo run recorded tool_result / error steps directly in RunStore without TraceStore entries
  for (const run of runs) {
    if (tracedSessionIds.has(run.sessionId)) continue
    const slug = run.skillSlug?.trim() || UNASSIGNED_SLUG
    if (filterSkill && slug !== filterSkill) continue
    const skillName = skillNameBySlug.get(slug) ?? slug

    for (const st of run.steps) {
      if (st.kind !== 'tool_result' && st.kind !== 'error') continue
      const tsMs = Date.parse(st.ts)
      if (!Number.isFinite(tsMs) || tsMs < cutoffMs) continue
      const tool = st.tool?.trim() || 'agent_step'
      const { group, stage } = resolveStageForTool(tool)
      events.push({
        id: st.traceId ?? `${run.id}_step_${st.index}`,
        sessionId: run.sessionId,
        ts: st.ts,
        skillSlug: slug,
        skillName,
        tool,
        group,
        stage,
        status: st.kind === 'error' ? 'error' : 'ok',
        durationMs: typeof st.durationMs === 'number' ? Math.max(0, Math.round(st.durationMs)) : 0,
        tokens: typeof st.tokens === 'number' ? Math.max(0, Math.round(st.tokens)) : 0,
        excerpt: redactText(st.outputExcerpt ?? st.argsSummary ?? st.title).slice(0, 260),
      })
    }
  }

  // Determine top tools (up to 10) for granular tool-level heatmap mode
  const toolCounts = new Map<string, { group: string; calls: number }>()
  for (const ev of events) {
    const prev = toolCounts.get(ev.tool) ?? { group: ev.group, calls: 0 }
    prev.calls += 1
    toolCounts.set(ev.tool, prev)
  }
  const topToolColumns = [...toolCounts.entries()]
    .sort((a, b) => b[1].calls - a[1].calls || a[0].localeCompare(b[0]))
    .slice(0, 10)
    .map(([tool, info]) => ({
      id: tool,
      label: tool,
      group: info.group,
      totalCalls: info.calls,
    }))
  const topToolSet = new Set(topToolColumns.map((t) => t.id))

  // Build Skill summaries, Stage cells, Tool cells, and Logic-Flow Transitions
  const skillAccMap = new Map<
    string,
    {
      skillSlug: string
      skillName: string
      sessions: Set<string>
      calls: number
      errors: number
      durations: number[]
      tokens: number
      stageCallCounts: Map<LogicFlowStageId, number>
    }
  >()

  // Ensure registered workspace skills appear on the Y-axis even if 0 calls yet (unless filtered to another skill)
  for (const sm of skillMetas) {
    if (filterSkill && sm.slug !== filterSkill) continue
    skillAccMap.set(sm.slug, {
      skillSlug: sm.slug,
      skillName: sm.name,
      sessions: new Set<string>(),
      calls: 0,
      errors: 0,
      durations: [],
      tokens: 0,
      stageCallCounts: new Map(),
    })
  }

  const stageBuckets = new Map<string, RawCellBucket>()
  const toolBuckets = new Map<string, RawCellBucket>()

  function upsertBucket(
    map: Map<string, RawCellBucket>,
    ev: NormalizedCallEvent,
    columnId: string,
    columnLabel: string,
    columnKind: 'stage' | 'tool',
  ): void {
    const key = `${ev.skillSlug}::${columnId}`
    let bucket = map.get(key)
    if (!bucket) {
      bucket = {
        skillSlug: ev.skillSlug,
        skillName: ev.skillName,
        columnId,
        columnLabel,
        columnKind,
        callCount: 0,
        okCount: 0,
        errorCount: 0,
        durations: [],
        totalTokens: 0,
        toolsMap: new Map(),
        samples: [],
      }
      map.set(key, bucket)
    }
    bucket.callCount += 1
    if (ev.status === 'error') bucket.errorCount += 1
    else bucket.okCount += 1
    bucket.durations.push(ev.durationMs)
    bucket.totalTokens += ev.tokens

    const toolStat = bucket.toolsMap.get(ev.tool) ?? { calls: 0, errors: 0, durations: [] }
    toolStat.calls += 1
    if (ev.status === 'error') toolStat.errors += 1
    toolStat.durations.push(ev.durationMs)
    bucket.toolsMap.set(ev.tool, toolStat)

    // Prioritize keeping error or high-latency samples up to 8 entries
    if (bucket.samples.length < 8 || ev.status === 'error') {
      const sample: HeatmapTraceSample = {
        traceId: ev.id,
        sessionId: ev.sessionId,
        ts: ev.ts,
        tool: ev.tool,
        status: ev.status,
        durationMs: ev.durationMs,
        tokens: ev.tokens,
        excerpt: ev.excerpt,
      }
      if (bucket.samples.length >= 8) {
        const nonErrIdx = bucket.samples.findIndex((s) => s.status === 'ok')
        if (nonErrIdx >= 0) bucket.samples.splice(nonErrIdx, 1)
        else bucket.samples.shift()
      }
      bucket.samples.push(sample)
    }
  }

  const allDurations: number[] = []
  let totalErrors = 0
  let totalTokens = 0

  // Group events per session to compute stage-to-stage logic flow transitions
  const eventsBySession = new Map<string, NormalizedCallEvent[]>()

  for (const ev of events) {
    allDurations.push(ev.durationMs)
    if (ev.status === 'error') totalErrors += 1
    totalTokens += ev.tokens

    let sAcc = skillAccMap.get(ev.skillSlug)
    if (!sAcc) {
      sAcc = {
        skillSlug: ev.skillSlug,
        skillName: ev.skillName,
        sessions: new Set<string>(),
        calls: 0,
        errors: 0,
        durations: [],
        tokens: 0,
        stageCallCounts: new Map(),
      }
      skillAccMap.set(ev.skillSlug, sAcc)
    }
    sAcc.sessions.add(ev.sessionId)
    sAcc.calls += 1
    if (ev.status === 'error') sAcc.errors += 1
    sAcc.durations.push(ev.durationMs)
    sAcc.tokens += ev.tokens
    sAcc.stageCallCounts.set(ev.stage.id, (sAcc.stageCallCounts.get(ev.stage.id) ?? 0) + 1)

    upsertBucket(stageBuckets, ev, ev.stage.id, ev.stage.shortLabel, 'stage')
    if (topToolSet.has(ev.tool)) {
      upsertBucket(toolBuckets, ev, ev.tool, ev.tool, 'tool')
    }

    const sList = eventsBySession.get(ev.sessionId) ?? []
    sList.push(ev)
    eventsBySession.set(ev.sessionId, sList)
  }

  // Compute logic-flow transitions across sessions
  const transitionMap = new Map<
    string,
    {
      from: LogicFlowStageMeta
      to: LogicFlowStageMeta
      count: number
      errors: number
      durations: number[]
    }
  >()

  for (const sEvents of eventsBySession.values()) {
    sEvents.sort((a, b) => a.ts.localeCompare(b.ts))
    for (let i = 0; i < sEvents.length - 1; i += 1) {
      const prev = sEvents[i]!
      const next = sEvents[i + 1]!
      const key = `${prev.stage.id}->${next.stage.id}`
      const existing = transitionMap.get(key) ?? {
        from: prev.stage,
        to: next.stage,
        count: 0,
        errors: 0,
        durations: [],
      }
      existing.count += 1
      if (next.status === 'error') existing.errors += 1
      existing.durations.push(next.durationMs)
      transitionMap.set(key, existing)
    }
  }

  const flowTransitions: LogicFlowTransitionHotspot[] = [...transitionMap.values()]
    .map((tr) => {
      const avg = tr.durations.length > 0 ? Math.round(tr.durations.reduce((s, d) => s + d, 0) / tr.durations.length) : 0
      const p95 = percentile(tr.durations, 95)
      const errRate = tr.count > 0 ? Number(((tr.errors / tr.count) * 100).toFixed(1)) : 0
      return {
        fromStageId: tr.from.id,
        fromStageLabel: tr.from.shortLabel,
        toStageId: tr.to.id,
        toStageLabel: tr.to.shortLabel,
        transitionCount: tr.count,
        errorAfterTransitionCount: tr.errors,
        errorRate: errRate,
        avgNextLatencyMs: avg,
        p95NextLatencyMs: p95,
      }
    })
    .sort((a, b) => b.transitionCount - a.transitionCount || b.p95NextLatencyMs - a.p95NextLatencyMs)
    .slice(0, 12)

  function finalizeBucket(b: RawCellBucket): HeatmapCellRecord {
    const avg = b.durations.length > 0 ? Math.round(b.durations.reduce((s, d) => s + d, 0) / b.durations.length) : 0
    const p50 = percentile(b.durations, 50)
    const p95 = percentile(b.durations, 95)
    const max = b.durations.length > 0 ? Math.max(...b.durations) : 0
    const errRate = b.callCount > 0 ? Number(((b.errorCount / b.callCount) * 100).toFixed(1)) : 0
    const topTools = [...b.toolsMap.entries()]
      .map(([tool, st]) => ({
        tool,
        calls: st.calls,
        errors: st.errors,
        avgLatencyMs: st.durations.length > 0 ? Math.round(st.durations.reduce((s, d) => s + d, 0) / st.durations.length) : 0,
        p95LatencyMs: percentile(st.durations, 95),
      }))
      .sort((a, c) => c.calls - a.calls || c.p95LatencyMs - a.p95LatencyMs)
      .slice(0, 6)

    return {
      cellKey: `${b.skillSlug}::${b.columnId}`,
      skillSlug: b.skillSlug,
      skillName: b.skillName,
      columnId: b.columnId,
      columnLabel: b.columnLabel,
      columnKind: b.columnKind,
      callCount: b.callCount,
      okCount: b.okCount,
      errorCount: b.errorCount,
      errorRate: errRate,
      avgLatencyMs: avg,
      p50LatencyMs: p50,
      p95LatencyMs: p95,
      maxLatencyMs: max,
      totalTokens: b.totalTokens,
      hotspotScore: computeHotspotScore(b.callCount, errRate, p95),
      topTools,
      samples: [...b.samples].sort((a, c) => c.ts.localeCompare(a.ts)),
    }
  }

  const skills: HeatmapSkillSummary[] = [...skillAccMap.values()]
    .map((s) => {
      const avg = s.durations.length > 0 ? Math.round(s.durations.reduce((sum, d) => sum + d, 0) / s.durations.length) : 0
      const p50 = percentile(s.durations, 50)
      const p95 = percentile(s.durations, 95)
      const max = s.durations.length > 0 ? Math.max(...s.durations) : 0
      const errRate = s.calls > 0 ? Number(((s.errors / s.calls) * 100).toFixed(1)) : 0
      let dominantStageId: LogicFlowStageId | null = null
      let bestCount = 0
      for (const [stId, cnt] of s.stageCallCounts.entries()) {
        if (cnt > bestCount) {
          bestCount = cnt
          dominantStageId = stId
        }
      }
      return {
        skillSlug: s.skillSlug,
        skillName: s.skillName,
        isUnassigned: s.skillSlug === UNASSIGNED_SLUG,
        runsCount: skillRunsCount.get(s.skillSlug) ?? 0,
        sessionsCount: s.sessions.size,
        totalCalls: s.calls,
        errorCount: s.errors,
        errorRate: errRate,
        avgLatencyMs: avg,
        p50LatencyMs: p50,
        p95LatencyMs: p95,
        maxLatencyMs: max,
        totalTokens: s.tokens,
        hotspotScore: computeHotspotScore(s.calls, errRate, p95),
        dominantStageId,
      }
    })
    .sort((a, b) => {
      if (a.totalCalls !== b.totalCalls) return b.totalCalls - a.totalCalls
      if (a.isUnassigned !== b.isUnassigned) return a.isUnassigned ? 1 : -1
      return a.skillName.localeCompare(b.skillName)
    })

  const stageCells = [...stageBuckets.values()].map(finalizeBucket)
  const toolCells = [...toolBuckets.values()].map(finalizeBucket)

  const totalCalls = events.length
  const overallAvg = allDurations.length > 0 ? Math.round(allDurations.reduce((s, d) => s + d, 0) / allDurations.length) : 0

  return {
    generatedAt: new Date(nowMs).toISOString(),
    days,
    filterSkill,
    totals: {
      skillsActive: skills.filter((s) => s.totalCalls > 0).length,
      totalCalls,
      totalErrors,
      overallErrorRate: totalCalls > 0 ? Number(((totalErrors / totalCalls) * 100).toFixed(1)) : 0,
      avgLatencyMs: overallAvg,
      p50LatencyMs: percentile(allDurations, 50),
      p95LatencyMs: percentile(allDurations, 95),
      totalTokens,
    },
    stages: LOGIC_FLOW_STAGES,
    topToolColumns,
    skills,
    stageCells,
    toolCells,
    flowTransitions,
  }
}
