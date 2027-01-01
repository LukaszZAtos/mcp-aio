#!/usr/bin/env tsx
/**
 * R599: rerun the same R593/R598 frozen 24-task benchmark after the R599
 * token-boundary + IDF ranking fix in the R592 context pack.
 *
 * Before rows come from console/docs/proof/R593-token-savings.json and
 * console/docs/proof/R598-token-savings.json (same task set and corpus).
 * After rows are measured now with the same deterministic corpus, same task
 * file, same tokenizer and same deterministic rubric reader. No model key is
 * present, so model answer quality, model billing tokens and model latency
 * remain explicitly unmeasured.
 *
 * Outputs:
 *   src/context-pack-benchmark-r599.generated.json
 *   console/docs/proof/R599-token-savings.json
 *   console/docs/proof/R599-token-savings.csv (round column: R593 + R598 + R599)
 *
 * Run from console/:
 *   npx tsx scripts/r599-context-pack-bench.mts
 */
import { createHash } from 'node:crypto'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import {
  CONTEXT_PACK_MAX_SINGLE_SOURCE_SHARE,
  CONTEXT_PACK_SECTION_MIN_SHARE,
  buildContextPack,
  type ContextPackSectionId,
  type ContextPackSourceItem,
} from '../agent-env-mcp-server/src/lib/context-pack.js'
import { measureTokens } from '../agent-env-mcp-server/src/lib/token-count.js'

const consoleRoot = join(dirname(fileURLToPath(import.meta.url)), '..')
const repoRoot = join(consoleRoot, '..')
const LIMIT = 900
const CLIP_TOKENS = 900
const REPS = 7

interface R593Task {
  id: string
  toolGroup: string
  prompt: string
  expectedResult: { answer: string; requiredFacts: string[]; criticalSources: string[] }
}
interface TaskFile {
  round: string
  tasks: R593Task[]
}
interface Row {
  round?: 'R593' | 'R598' | 'R599'
  taskId: string
  toolGroup: string
  prompt: string
  variant: 'full' | 'clipped' | 'pack'
  inputTokens: number
  outputTokens: number
  timeMs: number
  relevance: number
  missedCriticalSections: number
  passed: boolean
  contextTokens: number
  contextChars: number
  contextSha256: string
  matchedFacts: string[]
  requiredFacts: string[]
  criticalSourcesPresent: string[]
  criticalSourcesMissing: string[]
  answer: string
}

function sha256(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex')
}
function cleanLine(text: string, max = 800): string {
  return text.replace(/\s+/g, ' ').trim().slice(0, max)
}
function summarize(values: number[], digits = 4) {
  if (values.length === 0) throw new Error('cannot summarize an empty list')
  const sorted = [...values].sort((a, b) => a - b)
  const round = (value: number) => Math.round(value * 10 ** digits) / 10 ** digits
  const mean = sorted.reduce((sum, value) => sum + value, 0) / sorted.length
  const middle = Math.floor(sorted.length / 2)
  const median = sorted.length % 2 === 1 ? sorted[middle]! : (sorted[middle - 1]! + sorted[middle]!) / 2
  const p95 = sorted[Math.max(0, Math.ceil(0.95 * sorted.length) - 1)]!
  return {
    mean: round(mean),
    median: round(median),
    p95: round(p95),
    min: round(sorted[0]!),
    max: round(sorted[sorted.length - 1]!),
  }
}

function parseChangelogHandovers(changelog: string): ContextPackSourceItem[] {
  const wanted = ['R592', 'R590', 'R591', 'R589', 'R588', 'R587', 'R585', 'R584', 'R582']
  const parts = changelog.split(/\n### /).slice(1)
  const items: ContextPackSourceItem[] = []
  for (const part of parts) {
    const lines = part.split('\n')
    const heading = (lines[0] ?? '').trim()
    const round = heading.split(' ')[0] ?? ''
    if (!wanted.includes(round)) continue
    const firstBullet = lines.slice(1).find((line) => line.startsWith('- ')) ?? ''
    items.push({
      id: `hnd_${round.toLowerCase()}`,
      section: 'handovers',
      timestamp: '2026-12-31T12:00:00.000Z',
      title: `Handover: ${heading}`,
      body: cleanLine(firstBullet.replace(/^- /, ''), 240),
      projectId: 'mcp-aio',
      importance: 1.2,
    })
  }
  return items
}

function parsePromptHistory(evalTasks: { tasks: Array<{ id: string; goal: string; expected?: { calls?: Array<{ tool?: string }> } }> }): ContextPackSourceItem[] {
  return evalTasks.tasks.slice(0, 5).map((task, index) => {
    const snippet = cleanLine(task.goal, 200)
    const tool = task.expected?.calls?.[0]?.tool ?? 'unknown'
    return {
      id: `ph_eval_${String(index + 1).padStart(2, '0')}`,
      section: 'prompts',
      timestamp: `2026-12-30T10:00:${String(index).padStart(2, '0')}.000Z`,
      title: `Prompt: ${snippet.slice(0, 60)}`,
      body: `"${snippet}" | profile gateway | tool ${tool} | outcome unknown | tokens 0/0`,
      projectId: 'mcp-aio',
      importance: 0.6,
    }
  })
}

function parseTraces(tasksJson: {
  generatedAt?: string
  tasks?: Array<{ id: string; profiles?: Record<string, { steps?: Array<Record<string, unknown>> }> }>
}): ContextPackSourceItem[] {
  const baseTime = Date.parse(tasksJson.generatedAt ?? '2026-12-31T17:00:35.387Z')
  const items: ContextPackSourceItem[] = []
  let offset = 0
  for (const task of tasksJson.tasks ?? []) {
    for (const [profile, data] of Object.entries(task.profiles ?? {})) {
      const steps = data.steps ?? []
      steps.forEach((step, index) => {
        offset += 1
        const tool = String(step.tool ?? 'unknown')
        const logical = String(step.logicalTool ?? 'n/a')
        const phase = String(step.phase ?? 'direct')
        const duration = typeof step.durationMs === 'number' ? step.durationMs : 0
        const input = typeof step.inputTokens === 'number' ? step.inputTokens : 0
        const output = typeof step.outputTokens === 'number' ? step.outputTokens : 0
        const ok = step.ok === true
        items.push({
          id: `trace_${task.id}_${profile}_${index}`,
          section: 'traces',
          timestamp: new Date(baseTime + offset * 1000).toISOString(),
          title: `Trace: ${tool} (${task.id}/${profile})`,
          body: `task ${task.id} profile ${profile} | tool ${tool} | logical ${logical} | phase ${phase} | duration ${duration}ms | tokens ${input}/${output} | ok ${ok}`,
          projectId: 'mcp-aio',
          importance: ok ? 0.5 : 0.8,
        })
      })
    }
  }
  return items
}

function formatSourceLine(source: ContextPackSourceItem): string {
  return `- [${source.section}:${source.id}] ${source.timestamp ?? 'unknown-time'} | ${source.title}: ${source.body}`
}
function buildFullContext(sources: ContextPackSourceItem[]): string {
  const sections: Array<[ContextPackSectionId, string]> = [
    ['handovers', 'Handovers'],
    ['prompts', 'Prompts'],
    ['traces', 'Traces'],
  ]
  let text = '# Full context dump\nProject: mcp-aio\nPeriod: all\n'
  for (const [id, label] of sections) {
    const items = sources.filter((source) => source.section === id)
    if (items.length === 0) continue
    text += `\n## ${label}\n`
    for (const item of items) text += `${formatSourceLine(item)}\n`
  }
  return text.trimEnd()
}

const traceTaskIds = new Set<string>()
function isTraceTask(task: R593Task): boolean {
  return task.expectedResult.criticalSources.some((id) => id.startsWith('trace_'))
}

function aggregateRows(rows: Row[], traceIds: Set<string>, digitsTime = 3) {
  return (['full', 'clipped', 'pack'] as const).map((variant) => {
    const variantRows = rows.filter((row) => row.variant === variant)
    const savings = (metric: 'inputTokens' | 'outputTokens') =>
      summarize(
        variantRows.map((row) => {
          const reference = rows.find((candidate) => candidate.taskId === row.taskId && candidate.variant === 'full')!
          const base = reference[metric]
          return base === 0 ? 0 : ((base - row[metric]) / base) * 100
        }),
        2,
      )
    const traceRows = variantRows.filter((row) => traceIds.has(row.taskId))
    const tracePassed = traceRows.filter((row) => row.passed).length
    return {
      id: variant,
      tasks: variantRows.length,
      inputTokens: summarize(variantRows.map((row) => row.inputTokens), 2),
      outputTokens: summarize(variantRows.map((row) => row.outputTokens), 2),
      timeMs: summarize(variantRows.map((row) => row.timeMs), digitsTime),
      relevance: summarize(variantRows.map((row) => row.relevance), 4),
      passRatePct: Math.round((variantRows.filter((row) => row.passed).length / variantRows.length) * 10000) / 100,
      missedCriticalSections: variantRows.reduce((sum, row) => sum + row.missedCriticalSections, 0),
      traceCoverage: {
        passed: tracePassed,
        total: traceRows.length,
        pct: traceRows.length > 0 ? Math.round((tracePassed / traceRows.length) * 10000) / 100 : 0,
      },
      savingsPct: { inputTokens: savings('inputTokens'), outputTokens: savings('outputTokens') },
    }
  })
}

type Aggregate = ReturnType<typeof aggregateRows>[number]
function packMetrics(variant: Aggregate) {
  return {
    inputMean: variant.inputTokens.mean,
    inputMedian: variant.inputTokens.median,
    inputP95: variant.inputTokens.p95,
    outputMean: variant.outputTokens.mean,
    timeMean: variant.timeMs.mean,
    savingsMean: variant.savingsPct.inputTokens.mean,
    savingsMedian: variant.savingsPct.inputTokens.median,
    savingsP95: variant.savingsPct.inputTokens.p95,
    relevancePct: Math.round(variant.relevance.mean * 10000) / 100,
    passRatePct: variant.passRatePct,
    missedCriticalSections: variant.missedCriticalSections,
    tracePassed: variant.traceCoverage.passed,
    traceTotal: variant.traceCoverage.total,
    tracePct: variant.traceCoverage.pct,
  }
}

function csvEscape(value: unknown): string {
  const text = String(value ?? '')
  return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text
}

async function main(): Promise<void> {
  const taskFile = JSON.parse(await readFile(join(consoleRoot, 'scripts', 'r593-context-pack-tasks.json'), 'utf8')) as TaskFile
  if (taskFile.tasks.length !== 24) throw new Error(`R598 expects the same 24 tasks, got ${taskFile.tasks.length}`)
  for (const task of taskFile.tasks) if (isTraceTask(task)) traceTaskIds.add(task.id)

  const [changelog, evalRaw, tasksRaw, beforeRaw, before2Raw] = await Promise.all([
    readFile(join(consoleRoot, 'CHANGELOG.md'), 'utf8'),
    readFile(join(consoleRoot, 'scripts', 'real-model-eval-tasks.json'), 'utf8'),
    readFile(join(consoleRoot, 'docs', 'proof-agent-ux', 'tasks.json'), 'utf8'),
    readFile(join(consoleRoot, 'docs', 'proof', 'R593-token-savings.json'), 'utf8'),
    readFile(join(consoleRoot, 'docs', 'proof', 'R598-token-savings.json'), 'utf8'),
  ])
  const evalTasks = JSON.parse(evalRaw) as { tasks: Array<{ id: string; goal: string; expected?: { calls?: Array<{ tool?: string }> } }> }
  const tasksJson = JSON.parse(tasksRaw) as { generatedAt?: string; tasks?: Array<{ id: string; profiles?: Record<string, { steps?: Array<Record<string, unknown>> }> }> }
  const before = JSON.parse(beforeRaw) as {
    tasks: Array<{ id: string; toolGroup: string; prompt: string; expectedResult: R593Task['expectedResult']; variants: Record<string, any> }>
    rawRows: Row[]
    variants: Aggregate[]
    corpus: Record<string, unknown>
  }
  const before2 = JSON.parse(before2Raw) as {
    tasks: Array<{ id: string; toolGroup: string; prompt: string; expectedResult: R593Task['expectedResult']; before?: Record<string, any>; after: Record<string, any>; variants?: Record<string, any> }>
    rawRows: Row[]
    after: { variants: Aggregate[] }
    corpus: Record<string, unknown>
  }

  const handovers = parseChangelogHandovers(changelog)
  const prompts = parsePromptHistory(evalTasks)
  const traces = parseTraces(tasksJson)
  const sources = [...handovers, ...prompts, ...traces]
  const sourceById = new Map(sources.map((source) => [source.id, source]))
  const fullContext = buildFullContext(sources)

  const mod = await import('gpt-tokenizer/encoding/r50k_base')
  const encode = (mod as { encode: (text: string) => number[] }).encode
  const decode = (mod as { decode: (tokens: number[]) => string }).decode
  const fullTokenIds = encode(fullContext)
  const primitiveContext = decode(fullTokenIds.slice(0, CLIP_TOKENS))
  const fullMeasure = await measureTokens(fullContext)
  const primitiveMeasure = await measureTokens(primitiveContext)
  if (!fullMeasure.measured || !primitiveMeasure.measured) throw new Error('gpt-tokenizer r50k_base unavailable; refusing to invent counts')

  for (const task of taskFile.tasks) {
    for (const fact of task.expectedResult.requiredFacts) {
      if (task.prompt.includes(fact)) throw new Error(`${task.id}: prompt contains required fact "${fact}"`)
      if (!fullContext.includes(fact)) throw new Error(`${task.id}: full context does not contain required fact "${fact}"`)
    }
    for (const id of task.expectedResult.criticalSources) {
      const source = sourceById.get(id)
      if (!source) throw new Error(`${task.id}: unknown critical source "${id}"`)
      const line = formatSourceLine(source)
      for (const fact of task.expectedResult.requiredFacts) {
        if (!line.includes(fact)) throw new Error(`${task.id}: critical source ${id} does not contain required fact "${fact}"`)
      }
    }
  }

  const rows: Row[] = []
  const perTask: Array<Record<string, unknown>> = []
  for (const task of taskFile.tasks) {
    const facts = task.expectedResult.requiredFacts
    const critical = task.expectedResult.criticalSources
    const contextBuilders: Record<'full' | 'clipped' | 'pack', () => string | Promise<string>> = {
      full: () => fullContext,
      clipped: () => primitiveContext,
      pack: async () =>
        (
          await buildContextPack({
            query: task.prompt,
            limitTokens: LIMIT,
            projectId: 'mcp-aio',
            period: 'all',
            sources,
          })
        ).package,
    }
    const taskVariants: Record<string, Record<string, unknown>> = {}
    for (const variant of ['full', 'clipped', 'pack'] as const) {
      let contextText = ''
      let answer = ''
      const times: number[] = []
      let inputCount = 0
      let outputCount = 0
      let contextCount = 0
      for (let rep = 0; rep < REPS; rep += 1) {
        const started = performance.now()
        contextText = await contextBuilders[variant]()
        const matchedNow = facts.filter((fact) => contextText.includes(fact))
        answer = matchedNow.length > 0 ? `Answer: ${matchedNow.join('; ')}` : 'Answer: not found in context.'
        const out = await measureTokens(answer)
        if (rep === 0) {
          const input = await measureTokens(`${task.prompt}\n\n${contextText}`)
          const ctx = await measureTokens(contextText)
          if (!input.measured || !out.measured || !ctx.measured) throw new Error('tokenizer unavailable')
          inputCount = input.tokens
          outputCount = out.tokens
          contextCount = ctx.tokens
        }
        times.push(performance.now() - started)
      }
      const matched = facts.filter((fact) => contextText.includes(fact))
      const present = critical.filter((id) => {
        const source = sourceById.get(id)!
        const marker = `[${source.section}:${id}]`
        return contextText.includes(marker) && facts.every((fact) => contextText.includes(fact))
      })
      const missing = critical.filter((id) => !present.includes(id))
      const sortedTimes = [...times].sort((a, b) => a - b)
      const middle = Math.floor(sortedTimes.length / 2)
      const timeMs = sortedTimes.length % 2 === 1 ? sortedTimes[middle]! : (sortedTimes[middle - 1]! + sortedTimes[middle]!) / 2
      const row: Row = {
        round: 'R599',
        taskId: task.id,
        toolGroup: task.toolGroup,
        prompt: task.prompt,
        variant,
        inputTokens: inputCount,
        outputTokens: outputCount,
        timeMs: Math.round(timeMs * 1000) / 1000,
        relevance: facts.length === 0 ? 1 : Math.round((matched.length / facts.length) * 10000) / 10000,
        missedCriticalSections: missing.length,
        passed: matched.length === facts.length,
        contextTokens: contextCount,
        contextChars: contextText.length,
        contextSha256: sha256(contextText),
        matchedFacts: matched,
        requiredFacts: facts,
        criticalSourcesPresent: present,
        criticalSourcesMissing: missing,
        answer,
      }
      rows.push(row)
      taskVariants[variant] = {
        inputTokens: row.inputTokens,
        outputTokens: row.outputTokens,
        timeMs: row.timeMs,
        relevance: row.relevance,
        missedCriticalSections: row.missedCriticalSections,
        passed: row.passed,
        contextTokens: row.contextTokens,
        contextSha256: row.contextSha256,
        answer: row.answer,
      }
    }
    perTask.push({
      id: task.id,
      toolGroup: task.toolGroup,
      prompt: task.prompt,
      expectedResult: task.expectedResult,
      variants: taskVariants,
    })
  }

  const beforeRows = before.rawRows.map((row) => ({ ...row, round: 'R593' as const }))
  const before2Rows = before2.rawRows.map((row) => ({ ...row, round: 'R598' as const }))
  const afterAggregate = aggregateRows(rows, traceTaskIds)
  const beforeAggregate = aggregateRows(beforeRows, traceTaskIds)
  for (const variant of beforeAggregate) {
    const original = before.variants.find((entry) => entry.id === variant.id)
    if (original) {
      // Keep R593 recorded means/medians/p95 exactly; only traceCoverage is new.
      variant.inputTokens = original.inputTokens
      variant.outputTokens = original.outputTokens
      variant.timeMs = original.timeMs
      variant.relevance = original.relevance
      variant.passRatePct = original.passRatePct
      variant.missedCriticalSections = original.missedCriticalSections
      variant.savingsPct = original.savingsPct
    }
  }
  const midAggregate = aggregateRows(before2Rows, traceTaskIds)
  for (const variant of midAggregate) {
    const original = before2.after.variants.find((entry) => entry.id === variant.id)
    if (original) {
      variant.inputTokens = original.inputTokens
      variant.outputTokens = original.outputTokens
      variant.timeMs = original.timeMs
      variant.relevance = original.relevance
      variant.passRatePct = original.passRatePct
      variant.missedCriticalSections = original.missedCriticalSections
      variant.savingsPct = original.savingsPct
    }
  }

  const beforePack = beforeAggregate.find((variant) => variant.id === 'pack')!
  const midPack = midAggregate.find((variant) => variant.id === 'pack')!
  const afterPack = afterAggregate.find((variant) => variant.id === 'pack')!
  const bp = packMetrics(beforePack)
  const mp = packMetrics(midPack)
  const ap = packMetrics(afterPack)
  const delta = (left: ReturnType<typeof packMetrics>, right: ReturnType<typeof packMetrics>) => ({
    inputMean: Math.round((right.inputMean - left.inputMean) * 100) / 100,
    savingsMean: Math.round((right.savingsMean - left.savingsMean) * 100) / 100,
    relevancePct: Math.round((right.relevancePct - left.relevancePct) * 100) / 100,
    missedCriticalSections: right.missedCriticalSections - left.missedCriticalSections,
    tracePassed: right.tracePassed - left.tracePassed,
    tracePct: Math.round((right.tracePct - left.tracePct) * 100) / 100,
  })
  const comparison = {
    pack: {
      before: bp,
      afterR598: mp,
      after: ap,
      delta: delta(bp, ap),
      deltaFromR598: delta(mp, ap),
    },
    variants: beforeAggregate.map((beforeVariant) => {
      const midVariant = midAggregate.find((variant) => variant.id === beforeVariant.id)!
      const afterVariant = afterAggregate.find((variant) => variant.id === beforeVariant.id)!
      return {
        id: beforeVariant.id,
        before: packMetrics(beforeVariant),
        afterR598: packMetrics(midVariant),
        after: packMetrics(afterVariant),
      }
    }),
  }

  const modelMissing = !process.env.EVAL_MODEL_API_KEY && !process.env.OPENAI_API_KEY
  const result = {
    round: 'R599',
    baselineRounds: ['R593', 'R598'],
    tool: 'console/scripts/r599-context-pack-bench.mts',
    measuredAt: new Date().toISOString(),
    method:
      'Same frozen 24 tasks, same corpus and same three variants as R593 and R598. R599 fixes item ranking: query terms match whole tokens split on camel-case and plural suffixes (and numeric values at digit boundaries), weighted by inverse document frequency inside the section, so generic words in unrelated items no longer outrank the item containing the query terms. At small limits, spare budget above each source minimum moves to the highest-demand unmet section when its top item is trimmed or dropped, while a single item stays capped at 50% of the limit. It reruns full context, primitive first-900-token clip and context pack at limit 900; input tokens, deterministic-reader output tokens, local time and rubric relevance are measured locally. Hard limit 900 and POST /api/context-packs/build are unchanged.',
    modelMeasurement: {
      modelMeasured: false,
      missingKey: modelMissing ? 'EVAL_MODEL_API_KEY (or OPENAI_API_KEY)' : null,
      missing: [
        'model input and output token billing from a provider',
        'model answer latency',
        'model answer relevance judged by a model or a human on the same rubric',
      ],
      measuredInstead: [
        'input tokens with gpt-tokenizer r50k_base for prompt + context',
        'output tokens of a deterministic rubric extractor with the same tokenizer',
        'median wall-clock local pipeline time over 7 runs (context build + extraction + token count)',
        'rubric relevance = required facts found in context / required facts',
        'missed critical sections = critical source records whose marker and facts are absent',
        'trace task coverage = trace-based tasks passed / 6 trace tasks',
      ],
    },
    tokenizer: {
      name: fullMeasure.tokenizer,
      encoding: fullMeasure.encoding,
      version: fullMeasure.tokenizerVersion,
    },
    builder: {
      hardLimitTokens: LIMIT,
      apiUnchanged: 'POST /api/context-packs/build',
      adaptive: true,
      tokenCounting: 'gpt-tokenizer r50k_base',
      minShare: { ...CONTEXT_PACK_SECTION_MIN_SHARE },
      maxSingleSourceShare: CONTEXT_PACK_MAX_SINGLE_SOURCE_SHARE,
      ranking: 'whole-token match with camel-case/plural splitting and section-local IDF weights; numeric query values matched at digit boundaries',
      allocation: 'minimum share per non-empty source (handovers 15%, prompts 24%, traces 24%); remainder split by query overlap, available data and importance; empty sources return budget; top-item protection transfers spare above minimums to the highest-demand unmet section at small limits; single source cap 50%',
    },
    corpus: {
      handovers: handovers.length,
      prompts: prompts.length,
      traces: traces.length,
      totalSources: sources.length,
      fullTokens: fullMeasure.tokens,
      fullChars: fullContext.length,
      fullSha256: sha256(fullContext),
      primitiveTokens: primitiveMeasure.tokens,
      provenance: [
        { path: 'console/CHANGELOG.md', sha256: sha256(changelog) },
        { path: 'console/scripts/real-model-eval-tasks.json', sha256: sha256(evalRaw) },
        { path: 'console/docs/proof-agent-ux/tasks.json', sha256: sha256(tasksRaw) },
        { path: 'console/scripts/r593-context-pack-tasks.json', sha256: sha256(await readFile(join(consoleRoot, 'scripts', 'r593-context-pack-tasks.json'), 'utf8')) },
      ],
    },
    traceTaskIds: [...traceTaskIds],
    before: {
      round: 'R593',
      variants: beforeAggregate,
      traceCoveragePack: bp.tracePassed + '/' + bp.traceTotal,
    },
    afterR598: {
      round: 'R598',
      variants: midAggregate,
      traceCoveragePack: mp.tracePassed + '/' + mp.traceTotal,
    },
    after: {
      round: 'R599',
      variants: afterAggregate,
      tasks: perTask,
      traceCoveragePack: ap.tracePassed + '/' + ap.traceTotal,
    },
    comparison,
    tasks: taskFile.tasks.map((task) => {
      const bTask = before.tasks.find((entry) => entry.id === task.id)!
      const mTask = before2.tasks.find((entry) => entry.id === task.id)!
      const aTask = perTask.find((entry) => entry.id === task.id) as any
      return {
        id: task.id,
        toolGroup: task.toolGroup,
        prompt: task.prompt,
        isTraceTask: traceTaskIds.has(task.id),
        expectedResult: task.expectedResult,
        before: bTask.variants.pack,
        afterR598: mTask.after,
        after: aTask.variants.pack,
      }
    }),
  }

  const csvHeader = [
    'round', 'task_id', 'tool_group', 'prompt', 'variant', 'input_tokens', 'output_tokens', 'time_ms',
    'relevance', 'missed_critical_sections', 'passed', 'context_tokens', 'context_chars',
    'context_sha256', 'matched_facts', 'required_facts', 'critical_sources_present',
    'critical_sources_missing', 'answer',
  ]
  const allRows = [...beforeRows, ...before2Rows, ...rows]
  const csv = [
    csvHeader.join(','),
    ...allRows.map((row) =>
      [
        row.round ?? '', row.taskId, row.toolGroup, row.prompt, row.variant, row.inputTokens, row.outputTokens,
        row.timeMs, row.relevance, row.missedCriticalSections, row.passed, row.contextTokens,
        row.contextChars, row.contextSha256, row.matchedFacts.join(';'), row.requiredFacts.join(';'),
        row.criticalSourcesPresent.join(';'), row.criticalSourcesMissing.join(';'), row.answer,
      ]
        .map(csvEscape)
        .join(','),
    ),
  ].join('\n') + '\n'

  const outDir = join(consoleRoot, 'docs', 'proof')
  await mkdir(outDir, { recursive: true })
  const siteJson = { ...result, rawRows: undefined, rawRowsBefore: undefined, rawRowsR598: undefined }
  await writeFile(join(repoRoot, 'src', 'context-pack-benchmark-r599.generated.json'), `${JSON.stringify(siteJson, null, 2)}\n`, 'utf8')
  await writeFile(join(outDir, 'R599-token-savings.csv'), csv, 'utf8')
  await writeFile(
    join(outDir, 'R599-token-savings.json'),
    `${JSON.stringify({ ...result, rawRowsBefore: beforeRows, rawRowsR598: before2Rows, rawRows: rows }, null, 2)}\n`,
    'utf8',
  )

  console.log(`R599 tasks=${taskFile.tasks.length} variants=${afterAggregate.length} rows=${rows.length} (CSV rows=${allRows.length})`)
  for (const entry of afterAggregate) {
    console.log(
      `${entry.id.padEnd(7)} input mean=${entry.inputTokens.mean} savings mean=${entry.savingsPct.inputTokens.mean}% median=${entry.savingsPct.inputTokens.median}% p95=${entry.savingsPct.inputTokens.p95}% | relevance=${entry.relevance.mean} pass=${entry.passRatePct}% | missed=${entry.missedCriticalSections} | traces=${entry.traceCoverage.passed}/${entry.traceCoverage.total}`,
    )
  }
  console.log(`comparison pack R593 before: ${JSON.stringify(bp)}`)
  console.log(`comparison pack R598 after:  ${JSON.stringify(mp)}`)
  console.log(`comparison pack R599 after:  ${JSON.stringify(ap)}`)
  console.log(`trace tasks: ${[...traceTaskIds].join(', ')}`)
  console.log(`model key present: ${modelMissing ? 'no (model fields missing, local fields measured)' : 'yes (model measurement not implemented by this local script)'}`)
}

await main().catch((error) => {
  console.error(`R599 benchmark failed: ${error instanceof Error ? error.message : String(error)}`)
  process.exitCode = 1
})
