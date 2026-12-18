import type { OwnerAccess } from '../../agent-env-mcp-server/src/store/access.js'
import type { UnifiedStores } from '../../agent-env-mcp-server/src/runtime.js'

export interface AgentHealthDailyPoint {
  date: string
  totalCalls: number
  okCalls: number
  errorCount: number
  successRate: number | null
  skillUsageCount: number
  skillBreakdown: Record<string, number>
  avgLatencyMs: number
  tokens: number
}

export interface AgentSkillUsageStat {
  skill: string
  count: number
  successCount: number
  errorCount: number
  lastUsedAt: string
}

export interface AgentErrorCluster {
  tool: string
  message: string
  count: number
  lastAt: string
}

export interface AgentHealthProfile {
  agent: string
  status: 'healthy' | 'degraded' | 'critical' | 'idle'
  totalCalls: number
  okCalls: number
  errorCount: number
  successRate: number | null
  errorRate: number
  errorsPerDay: number
  skillUsageTotal: number
  uniqueSkillsUsed: number
  avgLatencyMs: number
  p95LatencyMs: number
  totalTokens: number
  sessionsCount: number
  runsCount: number
  lastActiveAt: string | null
  daily: AgentHealthDailyPoint[]
  skillUsage: AgentSkillUsageStat[]
  topSkillNames: string[]
  topErrors: AgentErrorCluster[]
}

export interface AgentHealthResponse {
  generatedAt: string
  days: number
  selectedAgent: string | null
  agents: Array<{
    agent: string
    status: 'healthy' | 'degraded' | 'critical' | 'idle'
    totalCalls: number
    errorCount: number
    successRate: number | null
    skillUsageTotal: number
    lastActiveAt: string | null
  }>
  profile: AgentHealthProfile
}

function toUtcDayKey(tsMs: number): string {
  return new Date(tsMs).toISOString().slice(0, 10)
}

function buildDayKeys(days: number, nowMs: number): string[] {
  const keys: string[] = []
  const todayUtc = new Date(Date.UTC(
    new Date(nowMs).getUTCFullYear(),
    new Date(nowMs).getUTCMonth(),
    new Date(nowMs).getUTCDate(),
  ))
  for (let i = days - 1; i >= 0; i -= 1) {
    const d = new Date(todayUtc.getTime() - i * 86_400_000)
    keys.push(d.toISOString().slice(0, 10))
  }
  return keys
}

function percentile(values: number[], p: number): number {
  if (values.length === 0) return 0
  const sorted = [...values].sort((a, b) => a - b)
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1))
  return Math.round(sorted[idx] ?? 0)
}

function extractSkillNameFromArgs(argsText?: string): string | null {
  if (!argsText) return null
  try {
    const parsed = JSON.parse(argsText) as Record<string, unknown>
    for (const key of ['name', 'slug', 'skill', 'skillSlug', 'targetName']) {
      const val = parsed[key]
      if (typeof val === 'string' && val.trim()) {
        return val.trim()
      }
    }
  } catch {
    const match = argsText.match(/"(?:name|slug|skill|skillSlug)"\s*:\s*"([^"]+)"/)
    if (match?.[1]) return match[1].trim()
  }
  return null
}

function deriveStatus(totalCalls: number, successRate: number | null): 'healthy' | 'degraded' | 'critical' | 'idle' {
  if (totalCalls === 0 || successRate === null) return 'idle'
  if (successRate >= 90) return 'healthy'
  if (successRate >= 70) return 'degraded'
  return 'critical'
}

interface DayBucket {
  totalCalls: number
  okCalls: number
  errorCount: number
  skillUsageCount: number
  skillBreakdown: Record<string, number>
  latencySum: number
  latencyCount: number
  tokens: number
}

interface AgentAccumulator {
  agent: string
  daysMap: Map<string, DayBucket>
  durations: number[]
  sessions: Set<string>
  runsCount: number
  lastActiveAt: string | null
  skills: Map<string, AgentSkillUsageStat>
  errors: Map<string, AgentErrorCluster>
}

function createAccumulator(agent: string, dayKeys: string[]): AgentAccumulator {
  const daysMap = new Map<string, DayBucket>()
  for (const key of dayKeys) {
    daysMap.set(key, {
      totalCalls: 0,
      okCalls: 0,
      errorCount: 0,
      skillUsageCount: 0,
      skillBreakdown: {},
      latencySum: 0,
      latencyCount: 0,
      tokens: 0,
    })
  }
  return {
    agent,
    daysMap,
    durations: [],
    sessions: new Set<string>(),
    runsCount: 0,
    lastActiveAt: null,
    skills: new Map<string, AgentSkillUsageStat>(),
    errors: new Map<string, AgentErrorCluster>(),
  }
}

function recordSkillHit(
  acc: AgentAccumulator,
  bucket: DayBucket,
  skillName: string,
  ok: boolean,
  ts: string,
): void {
  const clean = skillName.trim()
  if (!clean) return
  bucket.skillUsageCount += 1
  bucket.skillBreakdown[clean] = (bucket.skillBreakdown[clean] ?? 0) + 1

  const existing = acc.skills.get(clean) ?? {
    skill: clean,
    count: 0,
    successCount: 0,
    errorCount: 0,
    lastUsedAt: ts,
  }
  existing.count += 1
  if (ok) existing.successCount += 1
  else existing.errorCount += 1
  if (ts > existing.lastUsedAt) existing.lastUsedAt = ts
  acc.skills.set(clean, existing)
}

function finalizeProfile(acc: AgentAccumulator, dayKeys: string[]): AgentHealthProfile {
  let totalCalls = 0
  let okCalls = 0
  let errorCount = 0
  let skillUsageTotal = 0
  let totalTokens = 0
  let latencySum = 0
  let latencyCount = 0

  const daily: AgentHealthDailyPoint[] = dayKeys.map((date) => {
    const b = acc.daysMap.get(date)!
    totalCalls += b.totalCalls
    okCalls += b.okCalls
    errorCount += b.errorCount
    skillUsageTotal += b.skillUsageCount
    totalTokens += b.tokens
    latencySum += b.latencySum
    latencyCount += b.latencyCount

    return {
      date,
      totalCalls: b.totalCalls,
      okCalls: b.okCalls,
      errorCount: b.errorCount,
      successRate: b.totalCalls > 0 ? Number(((b.okCalls / b.totalCalls) * 100).toFixed(1)) : null,
      skillUsageCount: b.skillUsageCount,
      skillBreakdown: b.skillBreakdown,
      avgLatencyMs: b.latencyCount > 0 ? Math.round(b.latencySum / b.latencyCount) : 0,
      tokens: b.tokens,
    }
  })

  const successRate = totalCalls > 0 ? Number(((okCalls / totalCalls) * 100).toFixed(1)) : null
  const errorRate = totalCalls > 0 ? Number(((errorCount / totalCalls) * 100).toFixed(1)) : 0
  const skillUsage = Array.from(acc.skills.values()).sort(
    (a, b) => b.count - a.count || b.lastUsedAt.localeCompare(a.lastUsedAt),
  )
  const topErrors = Array.from(acc.errors.values())
    .sort((a, b) => b.count - a.count || b.lastAt.localeCompare(a.lastAt))
    .slice(0, 10)

  return {
    agent: acc.agent,
    status: deriveStatus(totalCalls, successRate),
    totalCalls,
    okCalls,
    errorCount,
    successRate,
    errorRate,
    errorsPerDay: Number((errorCount / Math.max(1, dayKeys.length)).toFixed(2)),
    skillUsageTotal,
    uniqueSkillsUsed: skillUsage.length,
    avgLatencyMs: latencyCount > 0 ? Math.round(latencySum / latencyCount) : 0,
    p95LatencyMs: percentile(acc.durations, 95),
    totalTokens,
    sessionsCount: acc.sessions.size,
    runsCount: acc.runsCount,
    lastActiveAt: acc.lastActiveAt,
    daily,
    skillUsage,
    topSkillNames: skillUsage.slice(0, 4).map((s) => s.skill),
    topErrors,
  }
}

export async function buildAgentHealthReport(
  stores: UnifiedStores,
  options: { agent?: string; days?: number; nowMs?: number; access?: OwnerAccess } = {},
): Promise<AgentHealthResponse> {
  const days = Math.min(Math.max(options.days ?? 30, 7), 90)
  const nowMs = options.nowMs ?? Date.now()
  const dayKeys = buildDayKeys(days, nowMs)
  const dayKeySet = new Set(dayKeys)

  const [allTraces, runs, allEvalResults, allHandovers] = await Promise.all([
    stores.traces.read({ limit: 4000, access: options.access }),
    stores.runs.list(500, options.access),
    stores.evals.listResults({ limit: 300 }),
    stores.handovers.list(200),
  ])
  const access = options.access
  const visibleSessions = new Set<string>([
    ...runs.map((r) => r.sessionId),
    ...allTraces.map((t) => t.sessionId),
  ])
  const scoped = Boolean(access && !access.operator)
  const traces = scoped ? allTraces.filter((t) => visibleSessions.has(t.sessionId)) : allTraces
  const evalResults = scoped
    ? allEvalResults.filter((r) => visibleSessions.has(r.sessionId))
    : allEvalResults
  const handovers = scoped
    ? allHandovers.filter((h) => visibleSessions.has(h.sessionId))
    : allHandovers

  const accumulators = new Map<string, AgentAccumulator>()
  const allAccumulator = createAccumulator('all', dayKeys)

  function getAcc(agentName: string): AgentAccumulator {
    const clean = agentName.trim() || 'agent'
    let acc = accumulators.get(clean)
    if (!acc) {
      acc = createAccumulator(clean, dayKeys)
      accumulators.set(clean, acc)
    }
    return acc
  }

  // Map sessionId -> skillSlug from runs so trace events in a skill-guided run attribute skill usage
  const sessionSkillMap = new Map<string, string>()
  const sessionAgentMap = new Map<string, string>()
  for (const run of runs) {
    const agentLabel = run.providerId ? `runner:${run.providerId}` : 'ai-runner'
    sessionAgentMap.set(run.sessionId, agentLabel)
    if (run.skillSlug) {
      sessionSkillMap.set(run.sessionId, run.skillSlug)
    }
  }

  // 1. Ingest trace events
  for (const ev of traces) {
    const tsMs = Date.parse(ev.ts)
    if (!Number.isFinite(tsMs)) continue
    const dayKey = toUtcDayKey(tsMs)
    const agentName = ev.agent?.trim() || sessionAgentMap.get(ev.sessionId) || 'agent'
    const targets = [getAcc(agentName), allAccumulator]

    for (const acc of targets) {
      if (!acc.lastActiveAt || ev.ts > acc.lastActiveAt) {
        acc.lastActiveAt = ev.ts
      }
      if (!dayKeySet.has(dayKey)) continue
      acc.sessions.add(ev.sessionId)

      const bucket = acc.daysMap.get(dayKey)!
      if (ev.kind === 'tool' || ev.kind === 'custom') {
        bucket.totalCalls += 1
        if (ev.status === 'ok') {
          bucket.okCalls += 1
        } else {
          bucket.errorCount += 1
          const toolName = ev.tool ?? ev.kind
          const msg = (ev.error ?? 'Unknown tool error').slice(0, 180)
          const errKey = `${toolName}::${msg}`
          const existingErr = acc.errors.get(errKey) ?? {
            tool: toolName,
            message: msg,
            count: 0,
            lastAt: ev.ts,
          }
          existingErr.count += 1
          if (ev.ts > existingErr.lastAt) existingErr.lastAt = ev.ts
          acc.errors.set(errKey, existingErr)
        }

        if (typeof ev.durationMs === 'number' && Number.isFinite(ev.durationMs)) {
          bucket.latencySum += ev.durationMs
          bucket.latencyCount += 1
          acc.durations.push(ev.durationMs)
        }
        if (typeof ev.tokens === 'number' && Number.isFinite(ev.tokens)) {
          bucket.tokens += ev.tokens
        }

        // Skill usage attribution from skill_* tools
        if (ev.tool && ev.tool.startsWith('skill_')) {
          const parsedSkill = extractSkillNameFromArgs(ev.args) ?? ev.tool
          recordSkillHit(acc, bucket, parsedSkill, ev.status === 'ok', ev.ts)
        }
      }
    }
  }

  // 2. Ingest Agent Runner runs (including skillSlug usage and run-level outcomes if no traces were emitted)
  for (const run of runs) {
    const ts = run.finishedAt ?? run.updatedAt ?? run.createdAt
    const tsMs = Date.parse(ts)
    if (!Number.isFinite(tsMs)) continue
    const dayKey = toUtcDayKey(tsMs)
    const agentName = run.providerId ? `runner:${run.providerId}` : 'ai-runner'
    const targets = [getAcc(agentName), allAccumulator]

    for (const acc of targets) {
      if (!acc.lastActiveAt || ts > acc.lastActiveAt) {
        acc.lastActiveAt = ts
      }
      if (!dayKeySet.has(dayKey)) continue
      acc.runsCount += 1
      acc.sessions.add(run.sessionId)
      const bucket = acc.daysMap.get(dayKey)!

      const isTerminalOk = run.status === 'succeeded'
      const isTerminalFail = run.status === 'failed' || run.status === 'timed_out'
      if (run.stepsUsed === 0 && (isTerminalOk || isTerminalFail)) {
        bucket.totalCalls += 1
        if (isTerminalOk) bucket.okCalls += 1
        else {
          bucket.errorCount += 1
          const msg = (run.errorReason ?? `Run ${run.status}`).slice(0, 180)
          const errKey = `agent_run::${msg}`
          const existingErr = acc.errors.get(errKey) ?? {
            tool: 'agent_run',
            message: msg,
            count: 0,
            lastAt: ts,
          }
          existingErr.count += 1
          if (ts > existingErr.lastAt) existingErr.lastAt = ts
          acc.errors.set(errKey, existingErr)
        }
      }

      if (run.skillSlug) {
        recordSkillHit(acc, bucket, run.skillSlug, !isTerminalFail, ts)
      }
    }
  }

  // 3. Ingest Eval runs referencing a skill
  for (const evRun of evalResults) {
    if (!evRun.skillSlug) continue
    const tsMs = Date.parse(evRun.createdAt)
    if (!Number.isFinite(tsMs)) continue
    const dayKey = toUtcDayKey(tsMs)
    if (!dayKeySet.has(dayKey)) continue
    const agentName = sessionAgentMap.get(evRun.sessionId) ?? 'eval-runner'
    for (const acc of [getAcc(agentName), allAccumulator]) {
      const bucket = acc.daysMap.get(dayKey)!
      recordSkillHit(acc, bucket, evRun.skillSlug, evRun.passed, evRun.createdAt)
    }
  }

  // 4. Register agents discovered via handovers even if idle in traces
  for (const h of handovers) {
    const acc = getAcc(h.agent)
    if (!acc.lastActiveAt || h.updatedAt > acc.lastActiveAt) {
      acc.lastActiveAt = h.updatedAt
    }
  }

  const individualProfiles = Array.from(accumulators.values())
    .map((acc) => finalizeProfile(acc, dayKeys))
    .sort((a, b) => b.totalCalls - a.totalCalls || (b.lastActiveAt ?? '').localeCompare(a.lastActiveAt ?? ''))

  const agentsSummary = individualProfiles.map((p) => ({
    agent: p.agent,
    status: p.status,
    totalCalls: p.totalCalls,
    errorCount: p.errorCount,
    successRate: p.successRate,
    skillUsageTotal: p.skillUsageTotal,
    lastActiveAt: p.lastActiveAt,
  }))

  const requested = options.agent?.trim() || ''
  let selectedProfile: AgentHealthProfile
  let selectedAgent: string | null = null

  if (requested === 'all') {
    selectedProfile = finalizeProfile(allAccumulator, dayKeys)
    selectedAgent = 'all'
  } else if (requested && accumulators.has(requested)) {
    selectedProfile = individualProfiles.find((p) => p.agent === requested)!
    selectedAgent = requested
  } else if (individualProfiles.length > 0) {
    selectedProfile = individualProfiles[0]!
    selectedAgent = selectedProfile.agent
  } else {
    selectedProfile = finalizeProfile(allAccumulator, dayKeys)
    selectedAgent = null
  }

  return {
    generatedAt: new Date(nowMs).toISOString(),
    days,
    selectedAgent,
    agents: agentsSummary,
    profile: selectedProfile,
  }
}
