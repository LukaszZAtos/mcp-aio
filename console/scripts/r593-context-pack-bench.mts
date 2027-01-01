#!/usr/bin/env tsx
/**
 * R593: measure the R592 context pack on a frozen 24-task set.
 *
 * Real data: handovers come from the current `console/CHANGELOG.md`, prompt
 * history entries come from the real evaluation prompts in
 * `console/scripts/real-model-eval-tasks.json`, and traces come from the real
 * measured tool-call steps in `console/docs/proof-agent-ux/tasks.json`. Files,
 * line counts and SHA-256 digests are recorded in the generated result.
 *
 * Without a model key (`EVAL_MODEL_API_KEY` or `OPENAI_API_KEY`) no model
 * call is made and no model number is invented. The script still measures what
 * is local and real: input tokens with the repository tokenizer
 * (`gpt-tokenizer` r50k_base), output tokens of a deterministic rubric reader,
 * wall-clock local pipeline time and rubric relevance. The missing model
 * fields are written explicitly into the result.
 *
 * Run from the repository root or console/:
 *   npx tsx console/scripts/r593-context-pack-bench.mts
 */
import { createHash } from 'node:crypto'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

import { buildContextPack, type ContextPackSectionId, type ContextPackSourceItem } from '../agent-env-mcp-server/src/lib/context-pack.js'
import { measureTokens } from '../agent-env-mcp-server/src/lib/token-count.js'

const consoleRoot = join(dirname(fileURLToPath(import.meta.url)), '..')
const repoRoot = join(consoleRoot, '..')
const LIMIT = 900
const CLIP_TOKENS = 900
const REPS = 7

export interface R593Task {
  id: string
  toolGroup: string
  prompt: string
  expectedResult: {
    answer: string
    requiredFacts: string[]
    criticalSources: string[]
  }
}

export interface R593TaskFile {
  version: number
  round: string
  frozenAt: string
  method: string
  rubric: Record<string, string>
  tasks: R593Task[]
}

export interface VariantRow {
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

export interface StatSummary {
  mean: number
  median: number
  p95: number
  min: number
  max: number
}

export function summarize(values: number[], digits = 4): StatSummary {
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

function sha256(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex')
}

function cleanLine(text: string, max = 800): string {
  return text.replace(/\s+/g, ' ').trim().slice(0, max)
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
    const body = cleanLine(firstBullet.replace(/^- /, ''), 240)
    items.push({
      id: `hnd_${round.toLowerCase()}`,
      section: 'handovers',
      timestamp: '2026-12-31T12:00:00.000Z',
      title: `Handover: ${heading}`,
      body,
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
  tasks?: Array<{
    id: string
    profiles?: Record<string, { steps?: Array<Record<string, unknown>> }>
  }>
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

async function main(): Promise<void> {
  const tasksPath = join(consoleRoot, 'scripts', 'r593-context-pack-tasks.json')
  const taskFile = JSON.parse(await readFile(tasksPath, 'utf8')) as R593TaskFile
  const changelogPath = join(consoleRoot, 'CHANGELOG.md')
  const evalTasksPath = join(consoleRoot, 'scripts', 'real-model-eval-tasks.json')
  const tasksJsonPath = join(consoleRoot, 'docs', 'proof-agent-ux', 'tasks.json')
  const [changelog, evalRaw, tasksRaw] = await Promise.all([
    readFile(changelogPath, 'utf8'),
    readFile(evalTasksPath, 'utf8'),
    readFile(tasksJsonPath, 'utf8'),
  ])
  const evalTasks = JSON.parse(evalRaw) as { tasks: Array<{ id: string; goal: string; expected?: { calls?: Array<{ tool?: string }> } }> }
  const tasksJson = JSON.parse(tasksRaw) as { generatedAt?: string; tasks?: Array<{ id: string; profiles?: Record<string, { steps?: Array<Record<string, unknown>> }> }> }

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
  if (!fullMeasure.measured || !primitiveMeasure.measured) {
    throw new Error('gpt-tokenizer r50k_base did not measure tokens; refusing to invent counts')
  }

  if (taskFile.tasks.length < 20) throw new Error(`R593 needs at least 20 tasks, got ${taskFile.tasks.length}`)
  for (const task of taskFile.tasks) {
    for (const fact of task.expectedResult.requiredFacts) {
      if (task.prompt.includes(fact)) throw new Error(`${task.id}: prompt contains required fact "${fact}"`)
      if (!fullContext.includes(fact)) throw new Error(`${task.id}: full context does not contain required fact "${fact}"`)
    }
    for (const id of task.expectedResult.criticalSources) {
      const source = sourceById.get(id)
      if (!source) throw new Error(`${task.id}: unknown critical source "${id}"`)
      const line = `${formatSourceLine(source)}`
      for (const fact of task.expectedResult.requiredFacts) {
        if (!line.includes(fact)) throw new Error(`${task.id}: critical source ${id} does not contain required fact "${fact}"`)
      }
    }
  }

  const rows: VariantRow[] = []
  const perTask: Array<Record<string, unknown>> = []

  for (const task of taskFile.tasks) {
    const facts = task.expectedResult.requiredFacts
    const critical = task.expectedResult.criticalSources
    const contextBuilders: Record<'full' | 'clipped' | 'pack', () => string | Promise<string>> = {
      full: () => fullContext,
      clipped: () => primitiveContext,
      pack: async () =>
        (await buildContextPack({
          query: task.prompt,
          limitTokens: LIMIT,
          projectId: 'mcp-aio',
          period: 'all',
          sources,
        })).package,
    }
    const taskVariants: Record<string, Record<string, unknown>> = {}
    for (const variant of ['full', 'clipped', 'pack'] as const) {
      let contextText = ''
      let answer = ''
      let times: number[] = []
      let inputCount = 0
      let outputCount = 0
      let contextCount = 0
      for (let rep = 0; rep < REPS; rep += 1) {
        const started = performance.now()
        contextText = await contextBuilders[variant]()
        const matched = facts.filter((fact) => contextText.includes(fact))
        answer = matched.length > 0 ? `Answer: ${matched.join('; ')}` : 'Answer: not found in context.'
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
      const row: VariantRow = {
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

  const variantIds = ['full', 'clipped', 'pack'] as const
  const aggregate = variantIds.map((variant) => {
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
    return {
      id: variant,
      tasks: variantRows.length,
      inputTokens: summarize(variantRows.map((row) => row.inputTokens), 2),
      outputTokens: summarize(variantRows.map((row) => row.outputTokens), 2),
      timeMs: summarize(variantRows.map((row) => row.timeMs), 3),
      relevance: summarize(variantRows.map((row) => row.relevance), 4),
      passRatePct: Math.round((variantRows.filter((row) => row.passed).length / variantRows.length) * 10000) / 100,
      missedCriticalSections: variantRows.reduce((sum, row) => sum + row.missedCriticalSections, 0),
      savingsPct: {
        inputTokens: savings('inputTokens'),
        outputTokens: savings('outputTokens'),
      },
    }
  })

  const modelMissing = !process.env.EVAL_MODEL_API_KEY && !process.env.OPENAI_API_KEY
  const result = {
    round: 'R593',
    tool: 'console/scripts/r593-context-pack-bench.mts',
    measuredAt: new Date().toISOString(),
    method:
      '24 frozen tasks; three variants per task (full context dump, primitive first-900-token clip, R592 context pack at limit 900). Input tokens measured with gpt-tokenizer r50k_base. Output tokens, relevance and time come from a deterministic rubric reader because no model key is present.',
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
      ],
    },
    tokenizer: {
      name: fullMeasure.tokenizer,
      encoding: fullMeasure.encoding,
      version: fullMeasure.tokenizerVersion,
    },
    limitTokens: LIMIT,
    clipTokens: CLIP_TOKENS,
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
        { path: 'console/scripts/r593-context-pack-tasks.json', sha256: sha256(await readFile(tasksPath, 'utf8')) },
      ],
    },
    variants: aggregate,
    tasks: perTask,
    rawRows: rows,
  }

  const csvHeader = [
    'task_id', 'tool_group', 'prompt', 'variant', 'input_tokens', 'output_tokens', 'time_ms',
    'relevance', 'missed_critical_sections', 'passed', 'context_tokens', 'context_chars',
    'context_sha256', 'matched_facts', 'required_facts', 'critical_sources_present',
    'critical_sources_missing', 'answer',
  ]
  const esc = (value: unknown) => {
    const text = String(value ?? '')
    return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text
  }
  const csv = [
    csvHeader.join(','),
    ...rows.map((row) =>
      [
        row.taskId, row.toolGroup, row.prompt, row.variant, row.inputTokens, row.outputTokens,
        row.timeMs, row.relevance, row.missedCriticalSections, row.passed, row.contextTokens,
        row.contextChars, row.contextSha256, row.matchedFacts.join(';'), row.requiredFacts.join(';'),
        row.criticalSourcesPresent.join(';'), row.criticalSourcesMissing.join(';'), row.answer,
      ]
        .map(esc)
        .join(','),
    ),
  ].join('\n') + '\n'

  const outDir = join(repoRoot, 'console', 'docs', 'proof')
  await mkdir(outDir, { recursive: true })
  const jsonPath = join(repoRoot, 'src', 'context-pack-benchmark.generated.json')
  const siteResult = { ...result, rawRows: undefined }
  await writeFile(jsonPath, `${JSON.stringify(siteResult, null, 2)}\n`, 'utf8')
  const csvPath = join(outDir, 'R593-token-savings.csv')
  await writeFile(csvPath, csv, 'utf8')
  await writeFile(
    join(outDir, 'R593-token-savings.json'),
    `${JSON.stringify(result, null, 2)}\n`,
    'utf8',
  )
  console.log(`R593 tasks=${taskFile.tasks.length} variants=${aggregate.length} rows=${rows.length}`)
  console.log(`corpus handovers=${handovers.length} prompts=${prompts.length} traces=${traces.length} fullTokens=${fullMeasure.tokens}`)
  for (const entry of aggregate) {
    console.log(
      `${entry.id.padEnd(7)} input mean=${entry.inputTokens.mean} median=${entry.inputTokens.median} p95=${entry.inputTokens.p95} | output mean=${entry.outputTokens.mean} | time mean=${entry.timeMs.mean}ms | relevance mean=${entry.relevance.mean} pass=${entry.passRatePct}% | missedCritical=${entry.missedCriticalSections} | savings input mean=${entry.savingsPct.inputTokens.mean}% median=${entry.savingsPct.inputTokens.median}% p95=${entry.savingsPct.inputTokens.p95}%`,
    )
  }
  console.log(`model key present: ${modelMissing ? 'no (model fields missing, local fields measured)' : 'yes (model measurement not implemented by this local script)'}`)
  console.log(`json=${jsonPath}`)
  console.log(`csv=${csvPath}`)
}

const isMain = process.argv[1] ? import.meta.url === pathToFileURL(process.argv[1]).href : false
if (isMain) {
  await main().catch((error) => {
    console.error(`R593 benchmark failed: ${error instanceof Error ? error.message : String(error)}`)
    process.exitCode = 1
  })
}
