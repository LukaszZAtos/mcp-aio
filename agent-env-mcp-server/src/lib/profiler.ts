import { createHash } from 'node:crypto'

import { slugify } from './fsx.js'
import { redactText } from './redact.js'
import type { GraphStore } from '../store/graph.js'
import type { MemoryStore } from '../store/memory.js'
import type { AgentRunRecord, RunStore } from '../store/runs.js'
import type { SkillMeta, SkillStore } from '../store/skills.js'
import type { TraceEvent, TraceStore } from '../store/traces.js'

export type ProfilerPatternKind =
  | 'duplicate_call'
  | 'repeated_sequence'
  | 'retry_loop'
  | 'latency_bottleneck'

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

export type ProfilerSuggestionKind =
  | 'extract_skill'
  | 'refactor_skill'
  | 'cache_memory_rule'
  | 'retry_guard'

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
        `${idx + 1}. Wywołaj \`${tool}\` z minimalnym zestawem parametrów (unikaj ponownego odczytu tych samych danych w obrębie sesji).`,
    )
    .join('\n')

  return [
    `# Skonsolidowana procedura: ${tools.join(' -> ')}`,
    '',
    '## Cel',
    `Automatyzuje powtarzalną sekwencję narzędzi wykrytą ${occurrences} razy w ${affectedSessions} sesjach Dojo, redukując liczbę kroków planowania i zużycie tokenów.`,
    '',
    '## Kroki wykonania',
    steps,
    '',
    '## Zasady optymalizacji',
    '- Przed pierwszym wywołaniem sprawdź pamięć roboczą (`memory_get` / `memory_search`), czy wynik jest już aktualny.',
    '- Jeśli którykolwiek krok zwróci błąd walidacji lub uprawnień, przerwij sekwencję zamiast ponawiać identyczne wywołanie.',
    '- Zapisz skondensowany wynik końcowy w pamięci lub przekaż go bezpośrednio do raportu końcowego.',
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
    '## Optymalizacja z Agent Profilera',
    `- Wykryty wzorzec: ${patternSummary}`,
    `- Zabezpieczone narzędzia: ${tools.map((t) => `\`${t}\``).join(', ')}`,
    '- Nie powtarzaj identycznych wywołań odczytowych z tymi samymi parametrami w ramach jednej sesji — użyj wyniku z poprzedniego kroku.',
    '- Po błędzie narzędzia zmień argumenty lub przejdź do ścieżki diagnostycznej przed ponowieniem próby.',
  ].join('\n')

  if (existingInstructions.includes('## Optymalizacja z Agent Profilera')) {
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
  },
): Promise<AgentProfilerReport> {
  const [allRuns, allSkills] = await Promise.all([
    deps.runs.list(Math.max(10, Math.min(options?.limitRuns ?? 80, 200))),
    deps.skills.list(),
  ])

  const targetRun: AgentRunRecord | null = options?.runId
    ? allRuns.find((r) => r.id === options.runId) ?? (await deps.runs.get(options.runId))
    : null
  const scopedSessionId = options?.sessionId?.trim() || targetRun?.sessionId || null

  const allTraces = await deps.traces.read({
    ...(scopedSessionId ? { sessionId: scopedSessionId } : {}),
    limit: 2500,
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
      dup.extraCalls >= 3 || dup.wastedTokens >= 800 ? 'high' : dup.extraCalls >= 2 || dup.wastedTokens >= 250 ? 'medium' : 'low'
    patterns.push({
      id: stableId('pat_dup', `${dup.tool}:${dup.args}`),
      kind: 'duplicate_call',
      severity,
      title: `Zduplikowane wywołania: ${dup.tool}`,
      description: `Narzędzie "${dup.tool}" zostało wywołane ${dup.totalCalls} razy z identycznymi parametrami (${dup.extraCalls} nadmiarowych powtórzeń w ${dup.sessions.size} ${dup.sessions.size === 1 ? 'sesji' : 'sesjach'}).`,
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
          lastError: redactText(ev.error ?? 'Błąd wykonania narzędzia').slice(0, 180),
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
      title: `Pętla ponowień po błędzie: ${retry.tool}`,
      description: `Wykryto ${retry.loopCount} ${retry.loopCount === 1 ? 'sekwencję' : 'sekwencje'} kolejnych nieudanych wywołań "${retry.tool}" (${retry.failedCalls} błędów łącznie bez zmiany strategii).`,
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
    .sort((a, b) => b.sessions.size - a.sessions.size || b.occurrences - a.occurrences || b.tools.length - a.tools.length)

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
      title: `Powtarzalna sekwencja (${chain.tools.length} kroki): ${chain.tools.join(' -> ')}`,
      description: `Sekwencja ${chain.tools.join(' -> ')} powtórzyła się ${chain.occurrences} razy (${chain.sessions.size} ${chain.sessions.size === 1 ? 'sesja' : 'sesje'}). Nadaje się do wydzielenia jako reużywalny skill.`,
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
  const toolStats = new Map<string, { durations: number[]; tokens: number[]; sessions: Set<string>; runs: Set<string> }>()
  for (const ev of toolEvents) {
    const tool = ev.tool ?? 'unknown'
    const st = toolStats.get(tool) ?? { durations: [], tokens: [], sessions: new Set(), runs: new Set() }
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
        title: `Wąskie gardło wydajności: ${tool}`,
        description: `Narzędzie "${tool}" osiąga p95=${p95} ms i średnio ${avgTok} tok/wywołanie (${st.durations.length || st.tokens.length} wywołań).`,
        occurrences: Math.max(st.durations.length, st.tokens.length),
        wastedTokens: Math.round(avgTok * 0.3 * Math.max(1, st.tokens.length)),
        wastedDurationMs: Math.round(p95 * 0.3),
        tools: [tool],
        affectedRunIds: [...st.runs].slice(0, 8),
        affectedSessionIds: [...st.sessions].slice(0, 8),
        evidenceSample: `p95=${p95}ms · śr. ${avgTok} tok`,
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
      title: exists ? `Zaktualizuj skill "${slug}" dla sekwencji narzędzi` : `Wydziel nowy skill: ${slug}`,
      rationale: `Sekwencja ${chainPattern.tools.join(' -> ')} pojawiła się ${chainPattern.occurrences}× w obserwowanych sesjach. Ustandaryzowanie jej w SKILL.md eliminuje powtarzalne kroki planowania.`,
      estimatedTokenSavings: Math.max(120, chainPattern.wastedTokens),
      targetName: slug,
      proposedDescription: `Ustandaryzowana procedura łącząca ${chainPattern.tools.join(', ')} bez redundantnych wywołań.`,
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
      rationale: `Przebiegi korzystające ze skilla "${skill.slug}" wygenerowały ${hotPatterns.length} wzorce redundancji/błędów (${summaryText}). Dodanie strażników do SKILL.md ograniczy powtórzenia.`,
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
      title: `Reguła cache i deduplikacji dla ${tool}`,
      rationale: `Powtarzane wywołania "${tool}" z tymi samymi parametrami zmarnowały ${dupPattern.wastedTokens} tok i ${dupPattern.wastedDurationMs} ms.`,
      estimatedTokenSavings: Math.max(80, dupPattern.wastedTokens),
      targetName: memKey,
      proposedDescription: `Reguła unikania duplikatów dla narzędzia ${tool}.`,
      proposedContent: [
        `Reguła optymalizacji (Agent Profiler):`,
        `- Narzędzie: ${tool}`,
        `- Wzorzec: ${dupPattern.description}`,
        `- Zalecenie: Zapisz wynik pierwszego odczytu w pamięci roboczej sesji (lub użyj wyniku z wcześniejszego kroku) zamiast ponownie wywoływać ${dupPattern.evidenceSample}.`,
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
      title: `Strażnik błędów i backoff dla ${tool}`,
      rationale: `Wykryto pętlę ponowień dla "${tool}" (${retryPattern.occurrences} błędów). Wprowadzenie weryfikacji wstępnej przerwie bezproduktywne próby.`,
      estimatedTokenSavings: Math.max(100, retryPattern.wastedTokens),
      targetName: memKey,
      proposedDescription: `Zasada obsługi błędów dla narzędzia ${tool}.`,
      proposedContent: [
        `Reguła strażnika błędów (Agent Profiler):`,
        `- Narzędzie: ${tool}`,
        `- Ostatni błąd: ${retryPattern.evidenceSample}`,
        `- Procedura: Po pierwszym błędzie nie ponawiaj tego samego wywołania. Zweryfikuj parametry wejściowe, uprawnienia/sekrety lub przejdź do narzędzia diagnostycznego.`,
      ].join('\n'),
      sourcePatternId: retryPattern.id,
      alreadyExists: false,
    })
  }

  const totalToolCalls = toolEvents.length
  const effectiveRedundant = Math.min(totalToolCalls, redundantCalls)
  const efficiencyScore =
    totalToolCalls > 0 ? Math.max(0, Math.min(100, Math.round(((totalToolCalls - effectiveRedundant) / totalToolCalls) * 100))) : null

  const scopedRunsCount = targetRun
    ? 1
    : scopedSessionId
      ? (runsBySession.get(scopedSessionId)?.length ?? 0)
      : allRuns.length

  const activeRunsCount = allRuns.filter((r) => r.status === 'running' || r.status === 'awaiting_approval' || r.status === 'queued').length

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
        : `Zaktualizowano skill "${saved.record.slug}" do wersji ${saved.version.versionId}.`,
    }
  }

  const cleanKey = input.targetName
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
      note: `Reguła optymalizacji z Agent Profilera (${input.kind})`,
      author,
    })
  }

  return {
    appliedKind: 'memory',
    target: cleanKey,
    created: true,
    versionId: null,
    message: `Zapisano regułę optymalizacji w pamięci "${cleanKey}".`,
  }
}
