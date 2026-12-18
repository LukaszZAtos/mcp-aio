import { createHash } from 'node:crypto'

import { slugify } from './fsx.js'
import { redactText } from './redact.js'
import type { GraphStore } from '../store/graph.js'
import type { MemoryStore } from '../store/memory.js'
import type { OwnerAccess } from '../store/access.js'
import type { AgentRunRecord, RunStore } from '../store/runs.js'
import type { SkillMeta, SkillStore } from '../store/skills.js'
import type { TraceEvent, TraceStore } from '../store/traces.js'

export type ProfilerPatternKind = 'duplicate_call' | 'repeated_sequence' | 'retry_loop' | 'latency_bottleneck'

export type ProfilerSeverity = 'low' | 'medium' | 'high'

export interface ProfilerPattern {
  id: string
  kind: ProfilerPatternKind
  severity: ProfilerSeverity
  title: string
  description: string
  occurrences: number
  wastedTokens: number
  wastedDurationMs: number
  tools: string[]
  affectedRunIds: string[]
  affectedSessionIds: string[]
  evidenceSample: string
}

export type ProfilerSuggestionKind = 'extract_skill' | 'refactor_skill' | 'cache_memory_rule' | 'retry_guard'

export interface ProfilerSuggestion {
  id: string
  kind: ProfilerSuggestionKind
  impact: ProfilerSeverity
  title: string
  rationale: string
  estimatedTokenSavings: number
  targetName: string
  proposedDescription: string
  proposedContent: string
  sourcePatternId: string
  alreadyExists: boolean
}

export interface ProfilerRunOption {
  id: string
  sessionId: string
  title: string
  status: string
  skillSlug: string | null
  stepsUsed: number
  tokensUsed: number
  createdAt: string
}

export interface AgentProfilerReport {
  generatedAt: string
  scope: {
    runId: string | null
    sessionId: string | null
  }
  summary: {
    runsAnalyzed: number
    sessionsAnalyzed: number
    totalToolCalls: number
    redundantCalls: number
    wastedTokens: number
    wastedDurationMs: number
    efficiencyScore: number | null
    repeatedSequencesCount: number
    retryLoopsCount: number
    activeRunsCount: number
  }
  patterns: ProfilerPattern[]
  suggestions: ProfilerSuggestion[]
  recentRuns: ProfilerRunOption[]
}

export interface ApplyProfilerSuggestionInput {
  kind: ProfilerSuggestionKind
  targetName: string
  title: string
  rationale: string
  proposedDescription?: string
  proposedContent: string
  sourcePatternId?: string
  affectedRunIds?: string[]
}

export interface ApplyProfilerSuggestionResult {
  appliedKind: 'skill' | 'memory'
  target: string
  created: boolean
  versionId: string | null
  message: string
}

function stableId(prefix: string, raw: string): string {
  return `${prefix}_${createHash('sha1').update(raw).digest('hex').slice(0, 10)}`
}

function normalizeArgs(args: string | undefined): string {
  if (!args) return '{}'
  const clean = redactText(args).trim()
  if (!clean) return '{}'
  try {
    const parsed = JSON.parse(clean) as Record<string, unknown>
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      const sorted = Object.keys(parsed)
        .sort()
        .reduce<Record<string, unknown>>((acc, k) => {
          acc[k] = parsed[k]
          return acc
        }, {})
      return JSON.stringify(sorted)
    }
    return JSON.stringify(parsed)
  } catch {
    return clean.replace(/\s+/g, ' ').slice(0, 260)
  }
}

function percentile(values: number[], p: number): number {
  if (values.length === 0) return 0
  const sorted = [...values].sort((a, b) => a - b)
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1))
  return Math.round(sorted[idx] ?? 0)
}

function buildSkillSlugFromChain(tools: string[]): string {
  const unique = [...new Set(tools)].slice(0, 3)
  const parts = unique.map((t) => t.replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, ''))
  return slugify(`workflow-${parts.join('-')}`, 'workflow-routine')
}

function buildExtractedSkillMarkdown(tools: string[], occurrences: number, affectedSessions: number): string {
  const steps = tools
    .map(
      (tool, idx) =>
        `${idx + 1}. Call \`${tool}\` with the minimal parameter set (avoid re-reading the same data within the session).`,
    )
    .join('\n')

  return [
    `# Skonsolidowana procedura: ${tools.join(' -> ')}`,
    '',
    '## Cel',
    `Automates the repeated tool sequence detected ${occurrences} times across ${affectedSessions} Dojo sessions, reducing planning steps and token usage.`,
    '',
    '## Steps',
    steps,
    '',
    '## Optimisation rules',
    '- Before the first call check working memory (`memory_get` / `memory_search`) to see whether the result is already current.',
    '- If any step returns a validation or permission error, stop the sequence instead of repeating the identical call.',
    '- Store the condensed final result in memory or pass it straight to the final report.',
  ].join('\n')
}

function buildRefactoredSkillPatch(
  existingSkill: SkillMeta,
  existingInstructions: string,
  patternSummary: string,
  tools: string[],
): string {
  const guardSection = [
    '',
    '## Optimisation from the Agent Profiler',
    `- Wykryty wzorzec: ${patternSummary}`,
    `- Protected tools: ${tools.map((t) => `\`${t}\``).join(', ')}`,
    '- Do not repeat identical read calls with the same parameters within one session: use the result from the previous step.',
    '- After a tool error change the arguments or switch to the diagnostic path before retrying.',
  ].join('\n')

  if (existingInstructions.includes('## Optimisation from the Agent Profiler')) {
    return `${existingInstructions.trim()}\n- Dodatkowa obserwacja: ${patternSummary}`
  }
  return `${existingInstructions.trim() || `# ${existingSkill.name}`}\n${guardSection}`
}

export async function analyzeAgentExecutionPatterns(
  deps: {
    traces: TraceStore
    runs: RunStore
    skills: SkillStore
  },
  options?: {
    runId?: string | null
    sessionId?: string | null
    limitRuns?: number
    access?: OwnerAccess
  },
): Promise<AgentProfilerReport> {
  const [allRuns, allSkills] = await Promise.all([
    deps.runs.list(Math.max(10, Math.min(options?.limitRuns ?? 80, 200)), options?.access),
    deps.skills.list(),
  ])

  const targetRun: AgentRunRecord | null = options?.runId
    ? (allRuns.find((r) => r.id === options.runId) ?? (await deps.runs.get(options.runId, options.access)))
    : null
  const scopedSessionId = options?.sessionId?.trim() || targetRun?.sessionId || null

  const allTraces = await deps.traces.read({
    ...(scopedSessionId ? { sessionId: scopedSessionId } : {}),
    limit: 2500,
    access: options?.access,
  })

  // Oldest first for sequence and retry-loop detection
  const toolEvents = allTraces
    .filter((ev) => ev.kind === 'tool' && typeof ev.tool === 'string' && ev.tool.length > 0)
    .sort((a, b) => a.ts.localeCompare(b.ts))

  const runsBySession = new Map<string, AgentRunRecord[]>()
  for (const run of allRuns) {
    const list = runsBySession.get(run.sessionId) ?? []
    list.push(run)
    runsBySession.set(run.sessionId, list)
  }

  const eventsBySession = new Map<string, TraceEvent[]>()
  for (const ev of toolEvents) {
    const list = eventsBySession.get(ev.sessionId) ?? []
    list.push(ev)
    eventsBySession.set(ev.sessionId, list)
  }

  const patterns: ProfilerPattern[] = []
  let redundantCalls = 0
  let totalWastedTokens = 0
  let totalWastedDurationMs = 0

  // 1. Duplicate tool calls (same tool + normalized args within a session)
  const dupGroups = new Map<
    string,
    {
      tool: string
      args: string
      extraCalls: number
      totalCalls: number
      wastedTokens: number
      wastedMs: number
      sessions: Set<string>
      runs: Set<string>
    }
  >()

  for (const [sessionId, sessionEvents] of eventsBySession.entries()) {
    const seenInSession = new Map<string, TraceEvent[]>()
    for (const ev of sessionEvents) {
      const tool = ev.tool ?? 'unknown'
      const normArgs = normalizeArgs(ev.args)
      const key = `${tool}\0${normArgs}`
      const bucket = seenInSession.get(key) ?? []
      bucket.push(ev)
      seenInSession.set(key, bucket)
    }

    const linkedRuns = runsBySession.get(sessionId) ?? []
    for (const [key, calls] of seenInSession.entries()) {
      if (calls.length < 2) continue
      const [tool, args] = key.split('\0')
      const extras = calls.slice(1)
      const extraTokens = extras.reduce((sum, e) => sum + (e.tokens ?? 0), 0)
      const extraMs = extras.reduce((sum, e) => sum + (e.durationMs ?? 0), 0)

      const agg = dupGroups.get(key) ?? {
        tool,
        args,
        extraCalls: 0,
        totalCalls: 0,
        wastedTokens: 0,
        wastedMs: 0,
        sessions: new Set<string>(),
        runs: new Set<string>(),
      }
      agg.extraCalls += extras.length
      agg.totalCalls += calls.length
      agg.wastedTokens += extraTokens
      agg.wastedMs += extraMs
      agg.sessions.add(sessionId)
      for (const r of linkedRuns) agg.runs.add(r.id)
      dupGroups.set(key, agg)
    }
  }

  const sortedDups = [...dupGroups.values()].sort(
    (a, b) => b.wastedTokens - a.wastedTokens || b.extraCalls - a.extraCalls,
  )
  for (const dup of sortedDups.slice(0, 10)) {
    redundantCalls += dup.extraCalls
    totalWastedTokens += dup.wastedTokens
    totalWastedDurationMs += dup.wastedMs
    const severity: ProfilerSeverity =
      dup.extraCalls >= 3 || dup.wastedTokens >= 800
        ? 'high'
        : dup.extraCalls >= 2 || dup.wastedTokens >= 250
          ? 'medium'
          : 'low'
    patterns.push({
      id: stableId('pat_dup', `${dup.tool}:${dup.args}`),
      kind: 'duplicate_call',
      severity,
      title: `Duplicated calls: ${dup.tool}`,
      description: `Tool "${dup.tool}" was called ${dup.totalCalls} times with identical parameters (${dup.extraCalls} redundant repeats in ${dup.sessions.size} ${dup.sessions.size === 1 ? 'session' : 'sessions'}).`,
      occurrences: dup.totalCalls,
      wastedTokens: dup.wastedTokens,
      wastedDurationMs: dup.wastedMs,
      tools: [dup.tool],
      affectedRunIds: [...dup.runs].slice(0, 8),
      affectedSessionIds: [...dup.sessions].slice(0, 8),
      evidenceSample: `${dup.tool}(${dup.args.slice(0, 140)})`,
    })
  }

  // 2. Retry loops (same failing tool called >= 2 times consecutively in a session)
  let retryLoopsCount = 0
  const retryAgg = new Map<
    string,
    {
      tool: string
      loopCount: number
      failedCalls: number
      wastedTokens: number
      wastedMs: number
      lastError: string
      sessions: Set<string>
      runs: Set<string>
    }
  >()

  for (const [sessionId, sessionEvents] of eventsBySession.entries()) {
    const linkedRuns = runsBySession.get(sessionId) ?? []
    let i = 0
    while (i < sessionEvents.length) {
      const ev = sessionEvents[i]
      if (ev.status !== 'error') {
        i += 1
        continue
      }
      let j = i + 1
      while (j < sessionEvents.length && sessionEvents[j].status === 'error' && sessionEvents[j].tool === ev.tool) {
        j += 1
      }
      const streak = j - i
      if (streak >= 2) {
        retryLoopsCount += 1
        const tool = ev.tool ?? 'unknown'
        const slice = sessionEvents.slice(i, j)
        const retries = slice.slice(1)
        const wastedTok = retries.reduce((s, e) => s + (e.tokens ?? 0), 0)
        const wastedMs = retries.reduce((s, e) => s + (e.durationMs ?? 0), 0)
        const entry = retryAgg.get(tool) ?? {
          tool,
          loopCount: 0,
          failedCalls: 0,
          wastedTokens: 0,
          wastedMs: 0,
          lastError: redactText(ev.error ?? 'Tool execution error').slice(0, 180),
          sessions: new Set<string>(),
          runs: new Set<string>(),
        }
        entry.loopCount += 1
        entry.failedCalls += streak
        entry.wastedTokens += wastedTok
        entry.wastedMs += wastedMs
        if (slice[slice.length - 1]?.error) {
          entry.lastError = redactText(slice[slice.length - 1].error!).slice(0, 180)
        }
        entry.sessions.add(sessionId)
        for (const r of linkedRuns) entry.runs.add(r.id)
        retryAgg.set(tool, entry)
      }
      i = j
    }
  }

  for (const retry of [...retryAgg.values()].sort((a, b) => b.failedCalls - a.failedCalls).slice(0, 6)) {
    const extraRetries = Math.max(1, retry.failedCalls - retry.loopCount)
    redundantCalls += extraRetries
    totalWastedTokens += retry.wastedTokens
    totalWastedDurationMs += retry.wastedMs
    patterns.push({
      id: stableId('pat_retry', retry.tool),
      kind: 'retry_loop',
      severity: retry.failedCalls >= 3 ? 'high' : 'medium',
      title: `Retry loop after an error: ${retry.tool}`,
      description: `Detected ${retry.loopCount} consecutive failed "${retry.tool}" ${retry.loopCount === 1 ? 'sequence' : 'sequences'} (${retry.failedCalls} errors in total with no strategy change).`,
      occurrences: retry.failedCalls,
      wastedTokens: retry.wastedTokens,
      wastedDurationMs: retry.wastedMs,
      tools: [retry.tool],
      affectedRunIds: [...retry.runs].slice(0, 8),
      affectedSessionIds: [...retry.sessions].slice(0, 8),
      evidenceSample: retry.lastError,
    })
  }

  // 3. Repeated multi-step tool sequences (2-3 step N-grams with >= 2 distinct tools)
  const ngramMap = new Map<
    string,
    {
      tools: string[]
      occurrences: number
      sessions: Set<string>
      runs: Set<string>
      totalTokens: number
      totalMs: number
    }
  >()

  for (const [sessionId, sessionEvents] of eventsBySession.entries()) {
    const linkedRuns = runsBySession.get(sessionId) ?? []
    // Collapse immediate identical duplicates so N-grams reflect multi-step workflows
    const collapsed: TraceEvent[] = []
    for (const ev of sessionEvents) {
      if (collapsed.length === 0 || collapsed[collapsed.length - 1].tool !== ev.tool) {
        collapsed.push(ev)
      }
    }
    for (const n of [3, 2]) {
      for (let i = 0; i <= collapsed.length - n; i += 1) {
        const window = collapsed.slice(i, i + n)
        const tools = window.map((e) => e.tool ?? 'unknown')
        if (new Set(tools).size < 2) continue
        const key = tools.join(' -> ')
        const entry = ngramMap.get(key) ?? {
          tools,
          occurrences: 0,
          sessions: new Set<string>(),
          runs: new Set<string>(),
          totalTokens: 0,
          totalMs: 0,
        }
        entry.occurrences += 1
        entry.sessions.add(sessionId)
        for (const r of linkedRuns) entry.runs.add(r.id)
        entry.totalTokens += window.reduce((s, e) => s + (e.tokens ?? 0), 0)
        entry.totalMs += window.reduce((s, e) => s + (e.durationMs ?? 0), 0)
        ngramMap.set(key, entry)
      }
    }
  }

  // Prefer multi-session or >=2 occurrences; suppress 2-gram if strictly covered by an equally frequent 3-gram
  const repeatedChains = [...ngramMap.values()]
    .filter((entry) => entry.occurrences >= 2)
    .sort(
      (a, b) => b.sessions.size - a.sessions.size || b.occurrences - a.occurrences || b.tools.length - a.tools.length,
    )

  const selectedChains: typeof repeatedChains = []
  for (const candidate of repeatedChains) {
    const candidateKey = candidate.tools.join(' -> ')
    const subsumed = selectedChains.some(
      (chosen) =>
        chosen.tools.length > candidate.tools.length &&
        chosen.tools.join(' -> ').includes(candidateKey) &&
        chosen.occurrences >= candidate.occurrences,
    )
    if (!subsumed) {
      selectedChains.push(candidate)
    }
    if (selectedChains.length >= 6) break
  }

  for (const chain of selectedChains) {
    const avgTokensPerSeq = Math.round(chain.totalTokens / Math.max(1, chain.occurrences))
    const estOverheadTokens = Math.round(avgTokensPerSeq * 0.25 * Math.max(1, chain.occurrences - 1))
    patterns.push({
      id: stableId('pat_seq', chain.tools.join('>')),
      kind: 'repeated_sequence',
      severity: chain.sessions.size >= 2 || chain.occurrences >= 3 ? 'medium' : 'low',
      title: `Repeated sequence (${chain.tools.length} steps): ${chain.tools.join(' -> ')}`,
      description: `The sequence ${chain.tools.join(' -> ')} repeated ${chain.occurrences} times (${chain.sessions.size} ${chain.sessions.size === 1 ? 'session' : 'sessions'}). It can be extracted as a reusable skill.`,
      occurrences: chain.occurrences,
      wastedTokens: estOverheadTokens,
      wastedDurationMs: Math.round((chain.totalMs / Math.max(1, chain.occurrences)) * 0.15),
      tools: chain.tools,
      affectedRunIds: [...chain.runs].slice(0, 8),
      affectedSessionIds: [...chain.sessions].slice(0, 8),
      evidenceSample: chain.tools.join(' -> '),
    })
  }

  // 4. Latency / Token bottlenecks (tools with p95 >= 1500ms or avgTokens >= 900)
  const toolStats = new Map<
    string,
    {
      durations: number[]
      tokens: number[]
      sessions: Set<string>
      runs: Set<string>
    }
  >()
  for (const ev of toolEvents) {
    const tool = ev.tool ?? 'unknown'
    const st = toolStats.get(tool) ?? {
      durations: [],
      tokens: [],
      sessions: new Set(),
      runs: new Set(),
    }
    if (typeof ev.durationMs === 'number') st.durations.push(ev.durationMs)
    if (typeof ev.tokens === 'number') st.tokens.push(ev.tokens)
    st.sessions.add(ev.sessionId)
    for (const r of runsBySession.get(ev.sessionId) ?? []) st.runs.add(r.id)
    toolStats.set(tool, st)
  }

  for (const [tool, st] of toolStats.entries()) {
    const p95 = percentile(st.durations, 95)
    const avgTok = st.tokens.length > 0 ? Math.round(st.tokens.reduce((a, b) => a + b, 0) / st.tokens.length) : 0
    if (p95 >= 1500 || avgTok >= 900) {
      patterns.push({
        id: stableId('pat_bot', tool),
        kind: 'latency_bottleneck',
        severity: p95 >= 4000 || avgTok >= 2000 ? 'high' : 'medium',
        title: `Performance bottleneck: ${tool}`,
        description: `Tool "${tool}" reaches p95=${p95} ms and an average of ${avgTok} tok per call (${st.durations.length || st.tokens.length} calls).`,
        occurrences: Math.max(st.durations.length, st.tokens.length),
        wastedTokens: Math.round(avgTok * 0.3 * Math.max(1, st.tokens.length)),
        wastedDurationMs: Math.round(p95 * 0.3),
        tools: [tool],
        affectedRunIds: [...st.runs].slice(0, 8),
        affectedSessionIds: [...st.sessions].slice(0, 8),
        evidenceSample: `p95=${p95}ms · avg ${avgTok} tok`,
      })
    }
  }

  // 5. Build concrete Optimization & Skill Refactoring Proposals from detected patterns
  const suggestions: ProfilerSuggestion[] = []
  const skillBySlug = new Map(allSkills.map((s) => [s.slug, s]))
  const usedTargets = new Set<string>()

  // 5a. Skill extraction from repeated multi-step tool chains
  for (const chainPattern of patterns.filter((p) => p.kind === 'repeated_sequence').slice(0, 3)) {
    const slug = buildSkillSlugFromChain(chainPattern.tools)
    if (usedTargets.has(slug)) continue
    usedTargets.add(slug)
    const exists = skillBySlug.has(slug)
    suggestions.push({
      id: stableId('sug_ext', `${slug}:${chainPattern.id}`),
      kind: 'extract_skill',
      impact: chainPattern.occurrences >= 3 ? 'high' : 'medium',
      title: exists ? `Update skill "${slug}" for the tool sequence` : `Extract a new skill: ${slug}`,
      rationale: `The sequence ${chainPattern.tools.join(' -> ')} appeared ${chainPattern.occurrences} times in the observed sessions. Standardizing it in SKILL.md removes repeated planning steps.`,
      estimatedTokenSavings: Math.max(120, chainPattern.wastedTokens),
      targetName: slug,
      proposedDescription: `Standardized procedure joining ${chainPattern.tools.join(', ')} with no redundant calls.`,
      proposedContent: buildExtractedSkillMarkdown(
        chainPattern.tools,
        chainPattern.occurrences,
        chainPattern.affectedSessionIds.length,
      ),
      sourcePatternId: chainPattern.id,
      alreadyExists: exists,
    })
  }

  // 5b. Refactor existing skill if affected runs used a specific skillSlug and had duplicates or retry loops
  const skillHotspots = new Map<string, { skill: SkillMeta; patterns: ProfilerPattern[] }>()
  for (const pat of patterns) {
    if (pat.kind !== 'duplicate_call' && pat.kind !== 'retry_loop') continue
    for (const runId of pat.affectedRunIds) {
      const run = allRuns.find((r) => r.id === runId)
      if (!run?.skillSlug) continue
      const skill = skillBySlug.get(run.skillSlug)
      if (!skill) continue
      const entry = skillHotspots.get(skill.slug) ?? { skill, patterns: [] }
      if (!entry.patterns.some((p) => p.id === pat.id)) entry.patterns.push(pat)
      skillHotspots.set(skill.slug, entry)
    }
  }

  for (const { skill, patterns: hotPatterns } of [...skillHotspots.values()].slice(0, 2)) {
    if (usedTargets.has(skill.slug)) continue
    usedTargets.add(skill.slug)
    const full = await deps.skills.read(skill.slug)
    const tools = [...new Set(hotPatterns.flatMap((p) => p.tools))]
    const estSavings = hotPatterns.reduce((s, p) => s + p.wastedTokens, 0)
    const summaryText = hotPatterns.map((p) => p.title).join('; ')
    suggestions.push({
      id: stableId('sug_ref', `${skill.slug}:${hotPatterns.map((p) => p.id).join(',')}`),
      kind: 'refactor_skill',
      impact: hotPatterns.some((p) => p.severity === 'high') ? 'high' : 'medium',
      title: `Refaktoryzuj skill "${skill.slug}"`,
      rationale: `Runs that use skill "${skill.slug}" produced ${hotPatterns.length} redundancy or error patterns (${summaryText}). Adding guards to SKILL.md will cut the repeats.`,
      estimatedTokenSavings: Math.max(150, estSavings),
      targetName: skill.slug,
      proposedDescription: skill.description || `Zoptymalizowana procedura ${skill.name}`,
      proposedContent: buildRefactoredSkillPatch(skill, full?.instructions ?? '', summaryText, tools),
      sourcePatternId: hotPatterns[0].id,
      alreadyExists: true,
    })
  }

  // 5c. Memory / caching rule for duplicate calls
  for (const dupPattern of patterns.filter((p) => p.kind === 'duplicate_call').slice(0, 2)) {
    const tool = dupPattern.tools[0] ?? 'tool'
    const memKey = `rules/dedupe-${slugify(tool, 'tool')}`
    if (usedTargets.has(memKey)) continue
    usedTargets.add(memKey)
    suggestions.push({
      id: stableId('sug_cache', dupPattern.id),
      kind: 'cache_memory_rule',
      impact: dupPattern.severity,
      title: `Cache and deduplication rule for ${tool}`,
      rationale: `Repeated "${tool}" calls with the same parameters wasted ${dupPattern.wastedTokens} tok and ${dupPattern.wastedDurationMs} ms.`,
      estimatedTokenSavings: Math.max(80, dupPattern.wastedTokens),
      targetName: memKey,
      proposedDescription: `Duplicate avoidance rule for tool ${tool}.`,
      proposedContent: [
        `Optimization rule (agent profiler):`,
        `- Tool: ${tool}`,
        `- Wzorzec: ${dupPattern.description}`,
        `- Recommendation: store the first read result in session working memory (or reuse the result from an earlier step) instead of calling ${dupPattern.evidenceSample} again.`,
      ].join('\n'),
      sourcePatternId: dupPattern.id,
      alreadyExists: false,
    })
  }

  // 5d. Retry guard for error loops
  for (const retryPattern of patterns.filter((p) => p.kind === 'retry_loop').slice(0, 2)) {
    const tool = retryPattern.tools[0] ?? 'tool'
    const memKey = `rules/retry-guard-${slugify(tool, 'tool')}`
    if (usedTargets.has(memKey)) continue
    usedTargets.add(memKey)
    suggestions.push({
      id: stableId('sug_guard', retryPattern.id),
      kind: 'retry_guard',
      impact: retryPattern.severity,
      title: `Error guard and backoff for ${tool}`,
      rationale: `Detected a retry loop for "${tool}" (${retryPattern.occurrences} errors). A pre-check will stop the unproductive attempts.`,
      estimatedTokenSavings: Math.max(100, retryPattern.wastedTokens),
      targetName: memKey,
      proposedDescription: `Error handling principle for tool ${tool}.`,
      proposedContent: [
        `Error guard rule (agent profiler):`,
        `- Tool: ${tool}`,
        `- Last error: ${retryPattern.evidenceSample}`,
        `- Procedure: after the first error do not repeat the same call. Verify the input parameters and permissions or secrets, or switch to the diagnostic tool.`,
      ].join('\n'),
      sourcePatternId: retryPattern.id,
      alreadyExists: false,
    })
  }

  const totalToolCalls = toolEvents.length
  const effectiveRedundant = Math.min(totalToolCalls, redundantCalls)
  const efficiencyScore =
    totalToolCalls > 0
      ? Math.max(0, Math.min(100, Math.round(((totalToolCalls - effectiveRedundant) / totalToolCalls) * 100)))
      : null

  const scopedRunsCount = targetRun
    ? 1
    : scopedSessionId
      ? (runsBySession.get(scopedSessionId)?.length ?? 0)
      : allRuns.length

  const activeRunsCount = allRuns.filter(
    (r) => r.status === 'running' || r.status === 'awaiting_approval' || r.status === 'queued',
  ).length

  return {
    generatedAt: new Date().toISOString(),
    scope: {
      runId: targetRun?.id ?? (options?.runId || null),
      sessionId: scopedSessionId,
    },
    summary: {
      runsAnalyzed: scopedRunsCount,
      sessionsAnalyzed: eventsBySession.size,
      totalToolCalls,
      redundantCalls: effectiveRedundant,
      wastedTokens: totalWastedTokens,
      wastedDurationMs: totalWastedDurationMs,
      efficiencyScore,
      repeatedSequencesCount: selectedChains.length,
      retryLoopsCount,
      activeRunsCount,
    },
    patterns: patterns.sort((a, b) => {
      const rank = { high: 3, medium: 2, low: 1 }
      return rank[b.severity] - rank[a.severity] || b.wastedTokens - a.wastedTokens
    }),
    suggestions: suggestions.sort((a, b) => {
      const rank = { high: 3, medium: 2, low: 1 }
      return rank[b.impact] - rank[a.impact] || b.estimatedTokenSavings - a.estimatedTokenSavings
    }),
    recentRuns: allRuns.slice(0, 25).map((r) => ({
      id: r.id,
      sessionId: r.sessionId,
      title: r.title,
      status: r.status,
      skillSlug: r.skillSlug,
      stepsUsed: r.stepsUsed,
      tokensUsed: r.tokensUsed,
      createdAt: r.createdAt,
    })),
  }
}

export async function applyProfilerSuggestion(
  deps: {
    skills: SkillStore
    memory: MemoryStore
    graph: GraphStore
  },
  input: ApplyProfilerSuggestionInput,
  author: string,
): Promise<ApplyProfilerSuggestionResult> {
  if (input.kind === 'extract_skill' || input.kind === 'refactor_skill') {
    const cleanName = slugify(input.targetName, 'profiler-skill')
    const saved = await deps.skills.save({
      name: cleanName,
      description: redactText(input.proposedDescription?.trim() || input.title).slice(0, 400),
      instructions: redactText(input.proposedContent),
      overwrite: true,
      author,
      reason: `Agent Profiler (${input.kind}): ${redactText(input.rationale).slice(0, 240)}`,
    })

    for (const runId of (input.affectedRunIds ?? []).slice(0, 6)) {
      await deps.graph.addEdge({
        fromKind: 'run',
        fromId: runId,
        toKind: 'skill',
        toId: saved.record.slug,
        relation: 'improves_skill',
        note: `Refaktoryzacja z Agent Profilera (${saved.version.versionId})`,
        author,
      })
    }

    return {
      appliedKind: 'skill',
      target: saved.record.slug,
      created: saved.created,
      versionId: saved.version.versionId,
      message: saved.created
        ? `Utworzono nowy skill "${saved.record.slug}" (${saved.version.versionId}).`
        : `Updated the skill "${saved.record.slug}" to version ${saved.version.versionId}.`,
    }
  }

  const cleanKey =
    input.targetName
      .trim()
      .replace(/[^a-zA-Z0-9/_.-]/g, '-')
      .replace(/^\/+|\/+$/g, '') || `rules/profiler-${Date.now()}`

  await deps.memory.set(
    cleanKey,
    redactText(input.proposedContent),
    ['profiler', input.kind === 'retry_guard' ? 'retry-guard' : 'dedupe-rule'],
    'overwrite',
    { author },
  )

  for (const runId of (input.affectedRunIds ?? []).slice(0, 6)) {
    await deps.graph.addEdge({
      fromKind: 'run',
      fromId: runId,
      toKind: 'memory',
      toId: cleanKey,
      relation: 'relates_to',
      note: `Optimization rule from the agent profiler (${input.kind})`,
      author,
    })
  }

  return {
    appliedKind: 'memory',
    target: cleanKey,
    created: true,
    versionId: null,
    message: `Saved the optimization rule in memory "${cleanKey}".`,
  }
}

export interface ModelPricingSpec {
  model: string
  label: string
  providerFamily: string
  inputUsdPer1M: number
  outputUsdPer1M: number
}

export const MODEL_PRICING_CATALOG: ModelPricingSpec[] = [
  {
    model: 'gemini-3.1-flash-lite',
    label: 'Gemini 3.1 Flash Lite',
    providerFamily: 'gemini',
    inputUsdPer1M: 0.075,
    outputUsdPer1M: 0.3,
  },
  {
    model: 'gemini-4-hydrogen',
    label: 'Gemini 4 Hydrogen (Flash)',
    providerFamily: 'gemini',
    inputUsdPer1M: 0.15,
    outputUsdPer1M: 0.6,
  },
  {
    model: 'gemini-4-neon',
    label: 'Gemini 4 Neon (Pro)',
    providerFamily: 'gemini',
    inputUsdPer1M: 1.25,
    outputUsdPer1M: 5.0,
  },
  {
    model: 'gemini-4-carbon',
    label: 'Gemini 4 Carbon (Deep Reasoning)',
    providerFamily: 'gemini',
    inputUsdPer1M: 2.5,
    outputUsdPer1M: 10.0,
  },
  {
    model: 'gpt-4.1',
    label: 'OpenAI GPT-4.1',
    providerFamily: 'openai',
    inputUsdPer1M: 2.0,
    outputUsdPer1M: 8.0,
  },
  {
    model: 'gpt-4.1-mini',
    label: 'OpenAI GPT-4.1 Mini',
    providerFamily: 'openai',
    inputUsdPer1M: 0.4,
    outputUsdPer1M: 1.6,
  },
  {
    model: 'anthropic/claude-sonnet-4',
    label: 'Claude Sonnet 4',
    providerFamily: 'anthropic',
    inputUsdPer1M: 3.0,
    outputUsdPer1M: 15.0,
  },
  {
    model: 'Hermes-4-70B',
    label: 'Nous Hermes 4 70B',
    providerFamily: 'nous',
    inputUsdPer1M: 0.4,
    outputUsdPer1M: 0.8,
  },
  {
    model: 'mistral-large-latest',
    label: 'Mistral Large',
    providerFamily: 'mistral',
    inputUsdPer1M: 2.0,
    outputUsdPer1M: 6.0,
  },
]

export function resolveModelPricing(modelId?: string | null): ModelPricingSpec {
  const clean = (modelId ?? '').trim().toLowerCase()
  if (!clean) return MODEL_PRICING_CATALOG[1]!
  const exact = MODEL_PRICING_CATALOG.find((m) => m.model.toLowerCase() === clean)
  if (exact) return exact
  if (clean.includes('flash-lite') || clean.includes('mini') || clean.includes('small'))
    return MODEL_PRICING_CATALOG[0]!
  if (clean.includes('hydrogen') || clean.includes('flash')) return MODEL_PRICING_CATALOG[1]!
  if (clean.includes('carbon') || clean.includes('opus')) return MODEL_PRICING_CATALOG[3]!
  if (clean.includes('claude') || clean.includes('sonnet')) return MODEL_PRICING_CATALOG[6]!
  if (clean.includes('hermes') || clean.includes('llama') || clean.includes('deepseek'))
    return MODEL_PRICING_CATALOG[7]!
  if (clean.includes('mistral') || clean.includes('codestral')) return MODEL_PRICING_CATALOG[8]!
  if (clean.includes('gpt')) return MODEL_PRICING_CATALOG[4]!
  return MODEL_PRICING_CATALOG[2]!
}

export interface CostEstimateInput {
  prompt: string
  skillSlug?: string | null
  allowedToolGroups?: string[]
  maxSteps?: number
  maxTokenBudget?: number
  model?: string | null
  toolSchemaCount?: number
}

export interface CostEstimateTier {
  steps: number
  inputTokens: number
  outputTokens: number
  toolResultTokens: number
  redundancyOverheadTokens: number
  totalTokens: number
  estimatedCostUsd: number
  estimatedDurationMs: number
}

export interface TaskCostEstimateReport {
  generatedAt: string
  selectedPricing: ModelPricingSpec
  historicalBasis: {
    matchedRunsCount: number
    totalRunsCount: number
    historicalRedundancyRate: number
    avgToolTokensPerStep: number
    avgStepDurationMs: number
    confidence: 'low' | 'medium' | 'high'
  }
  staticContextBreakdown: {
    promptTokens: number
    skillTokens: number
    systemAndSchemaTokens: number
    perTurnBaseInputTokens: number
  }
  expected: CostEstimateTier
  conservativeP90: CostEstimateTier
  worstCaseCeiling: CostEstimateTier
  budgetAssessment: {
    maxTokenBudget: number
    fitsExpected: boolean
    fitsP90: boolean
    utilizationExpectedPct: number
  }
  modelComparison: Array<{
    model: string
    label: string
    inputUsdPer1M: number
    outputUsdPer1M: number
    expectedCostUsd: number
    p90CostUsd: number
  }>
  optimizationHints: string[]
}

function calcUsd(inputTokens: number, outputTokens: number, pricing: ModelPricingSpec): number {
  const usd = (inputTokens / 1_000_000) * pricing.inputUsdPer1M + (outputTokens / 1_000_000) * pricing.outputUsdPer1M
  return Number(usd.toFixed(6))
}

function buildTierEstimate(params: {
  steps: number
  perTurnBaseInputTokens: number
  avgToolTokensPerStep: number
  avgAssistantOutputPerStep: number
  redundancyRate: number
  avgStepDurationMs: number
  pricing: ModelPricingSpec
}): CostEstimateTier {
  const steps = Math.max(1, Math.round(params.steps))
  // Each subsequent turn re-sends prior assistant thoughts + tool outputs (triangular accumulation)
  let cumulativeInput = 0
  for (let s = 0; s < steps; s += 1) {
    cumulativeInput +=
      params.perTurnBaseInputTokens + s * (params.avgToolTokensPerStep + params.avgAssistantOutputPerStep)
  }
  const outputTokens = Math.round(steps * params.avgAssistantOutputPerStep + 260)
  const toolResultTokens = Math.round(Math.max(0, steps - 1) * params.avgToolTokensPerStep)
  const redundancyOverheadTokens = Math.round((cumulativeInput + outputTokens) * params.redundancyRate)
  const totalInputWithOverhead = cumulativeInput + Math.round(redundancyOverheadTokens * 0.75)
  const totalOutputWithOverhead = outputTokens + Math.round(redundancyOverheadTokens * 0.25)
  const totalTokens = totalInputWithOverhead + totalOutputWithOverhead

  return {
    steps,
    inputTokens: totalInputWithOverhead,
    outputTokens: totalOutputWithOverhead,
    toolResultTokens,
    redundancyOverheadTokens,
    totalTokens,
    estimatedCostUsd: calcUsd(totalInputWithOverhead, totalOutputWithOverhead, params.pricing),
    estimatedDurationMs: Math.round(steps * params.avgStepDurationMs),
  }
}

export async function estimateTaskCost(
  deps: {
    runs: RunStore
    traces: TraceStore
    skills: SkillStore
  },
  input: CostEstimateInput,
  access?: OwnerAccess,
): Promise<TaskCostEstimateReport> {
  const [allRuns, allTraces, skillRecord] = await Promise.all([
    deps.runs.list(120, access),
    deps.traces.read({ limit: 1500, access }),
    input.skillSlug ? deps.skills.read(input.skillSlug) : Promise.resolve(null),
  ])

  const pricing = resolveModelPricing(input.model)
  const maxSteps = Math.max(1, Math.min(input.maxSteps ?? 8, 30))
  const maxTokenBudget = Math.max(1000, input.maxTokenBudget ?? 24_000)

  const promptTokens = Math.max(8, Math.ceil(input.prompt.trim().length / 4))
  const skillTokens = skillRecord
    ? Math.ceil((skillRecord.instructions.length + skillRecord.description.length) / 4)
    : 0
  const requestedGroups = input.allowedToolGroups ?? ['environment', 'files', 'memory', 'skills', 'graph', 'tasks']
  const estToolsExposed = input.toolSchemaCount ?? Math.max(4, requestedGroups.length * 4)
  // Each MCP tool schema adds ~85 tokens + ~180 tokens base system instruction
  const systemAndSchemaTokens = 180 + estToolsExposed * 85
  const perTurnBaseInputTokens = promptTokens + skillTokens + systemAndSchemaTokens

  // Filter completed/historical runs with matching skillSlug or overlapping allowedToolGroups
  const completedRuns = allRuns.filter((r) => r.stepsUsed > 0)
  const matchedRuns = completedRuns.filter((r) => {
    if (input.skillSlug && r.skillSlug === input.skillSlug) return true
    const overlap = r.allowedToolGroups.filter((g) => requestedGroups.includes(g)).length
    return overlap >= Math.min(2, requestedGroups.length)
  })
  const sampleRuns = matchedRuns.length >= 2 ? matchedRuns : completedRuns

  // Estimate complexity heuristic from prompt clauses/conjunctions when historical runs are sparse
  const promptComplexitySteps = Math.min(
    maxSteps,
    Math.max(
      2,
      1 +
        Math.ceil(
          input.prompt
            .trim()
            .split(/[,.;\n]| oraz | i | and | then /i)
            .filter((s) => s.trim().length > 10).length * 0.9,
        ),
    ),
  )

  const stepSamples = sampleRuns.map((r) => r.stepsUsed)
  const p50HistSteps = stepSamples.length > 0 ? percentile(stepSamples, 50) : promptComplexitySteps
  const p90HistSteps =
    stepSamples.length > 0 ? percentile(stepSamples, 90) : Math.min(maxSteps, promptComplexitySteps + 2)

  const expectedSteps = Math.min(maxSteps, Math.max(1, Math.round((p50HistSteps + promptComplexitySteps) / 2)))
  const p90Steps = Math.min(maxSteps, Math.max(expectedSteps, Math.max(p90HistSteps, expectedSteps + 1)))

  // Measure real tool output tokens & duration + redundancy rate from traces
  const toolTraces = allTraces.filter((t) => t.kind === 'tool')
  const avgToolTokensPerStep =
    toolTraces.length > 0
      ? Math.max(
          90,
          Math.min(
            1800,
            Math.round(
              toolTraces.reduce((s, t) => s + (t.tokens ?? Math.ceil((t.outputChars ?? 360) / 4)), 0) /
                toolTraces.length,
            ),
          ),
        )
      : 220

  const avgStepDurationMs =
    toolTraces.length > 0
      ? Math.max(450, Math.round(toolTraces.reduce((s, t) => s + (t.durationMs ?? 300), 0) / toolTraces.length + 950))
      : 1450

  // Compute real duplicate call ratio across recent sessions
  const seenSessionToolArgs = new Set<string>()
  let dupCount = 0
  for (const t of toolTraces) {
    const key = `${t.sessionId}:${t.tool ?? ''}:${normalizeArgs(t.args)}`
    if (seenSessionToolArgs.has(key)) dupCount += 1
    else seenSessionToolArgs.add(key)
  }
  const historicalRedundancyRate =
    toolTraces.length >= 4 ? Number(Math.min(0.45, dupCount / toolTraces.length).toFixed(3)) : 0.08

  const avgAssistantOutputPerStep = 190

  const expected = buildTierEstimate({
    steps: expectedSteps,
    perTurnBaseInputTokens,
    avgToolTokensPerStep,
    avgAssistantOutputPerStep,
    redundancyRate: historicalRedundancyRate,
    avgStepDurationMs,
    pricing,
  })

  const conservativeP90 = buildTierEstimate({
    steps: p90Steps,
    perTurnBaseInputTokens,
    avgToolTokensPerStep: Math.round(avgToolTokensPerStep * 1.25),
    avgAssistantOutputPerStep: Math.round(avgAssistantOutputPerStep * 1.2),
    redundancyRate: Math.min(0.5, historicalRedundancyRate * 1.35),
    avgStepDurationMs: Math.round(avgStepDurationMs * 1.2),
    pricing,
  })

  const worstCaseCeiling = buildTierEstimate({
    steps: maxSteps,
    perTurnBaseInputTokens,
    avgToolTokensPerStep: Math.round(avgToolTokensPerStep * 1.4),
    avgAssistantOutputPerStep: Math.round(avgAssistantOutputPerStep * 1.3),
    redundancyRate: Math.min(0.55, historicalRedundancyRate * 1.5),
    avgStepDurationMs: Math.round(avgStepDurationMs * 1.35),
    pricing,
  })

  const modelComparison = MODEL_PRICING_CATALOG.slice(0, 6).map((spec) => ({
    model: spec.model,
    label: spec.label,
    inputUsdPer1M: spec.inputUsdPer1M,
    outputUsdPer1M: spec.outputUsdPer1M,
    expectedCostUsd: calcUsd(expected.inputTokens, expected.outputTokens, spec),
    p90CostUsd: calcUsd(conservativeP90.inputTokens, conservativeP90.outputTokens, spec),
  }))

  const hints: string[] = []
  if (requestedGroups.length > 6) {
    hints.push(
      `Selected ${requestedGroups.length} MCP tool groups (~${systemAndSchemaTokens} schema tokens per turn). Narrowing to 3-4 groups cuts the input cost by about ${Math.round(((requestedGroups.length - 4) * 4 * 85 * expectedSteps) / 100) * 100} tok.`,
    )
  }
  if (skillTokens > 1200) {
    hints.push(
      `The attached skill "${input.skillSlug}" adds ~${skillTokens} tok of instructions per step. Consider condensing the examples in SKILL.md.`,
    )
  }
  if (historicalRedundancyRate >= 0.15) {
    hints.push(
      `The historical duplicate rate is ${Math.round(historicalRedundancyRate * 100)}%. Apply the deduplication rules in the agent profiler to avoid redundant calls.`,
    )
  }
  if (conservativeP90.totalTokens > maxTokenBudget) {
    hints.push(
      `The p90 variant (${conservativeP90.totalTokens.toLocaleString('en-US')} tok) exceeds the set budget (${maxTokenBudget.toLocaleString('en-US')} tok): raise the budget or split the task in the batch runner.`,
    )
  }
  if (hints.length === 0) {
    hints.push('The task configuration fits safely within the token budget at a low MCP schema overhead.')
  }

  const confidence: 'low' | 'medium' | 'high' =
    matchedRuns.length >= 5 ? 'high' : sampleRuns.length >= 2 || toolTraces.length >= 8 ? 'medium' : 'low'

  return {
    generatedAt: new Date().toISOString(),
    selectedPricing: pricing,
    historicalBasis: {
      matchedRunsCount: matchedRuns.length,
      totalRunsCount: completedRuns.length,
      historicalRedundancyRate,
      avgToolTokensPerStep,
      avgStepDurationMs,
      confidence,
    },
    staticContextBreakdown: {
      promptTokens,
      skillTokens,
      systemAndSchemaTokens,
      perTurnBaseInputTokens,
    },
    expected,
    conservativeP90,
    worstCaseCeiling,
    budgetAssessment: {
      maxTokenBudget,
      fitsExpected: expected.totalTokens <= maxTokenBudget,
      fitsP90: conservativeP90.totalTokens <= maxTokenBudget,
      utilizationExpectedPct: Math.min(999, Math.round((expected.totalTokens / maxTokenBudget) * 100)),
    },
    modelComparison,
    optimizationHints: hints,
  }
}
