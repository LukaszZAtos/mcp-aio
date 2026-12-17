#!/usr/bin/env tsx
/**
 * R63 proof: next-step hints from learned tool-to-tool transitions.
 *
 * Simulates 200 evaluation tasks (200 tool_search queries, four tool steps each)
 * plus 72 warmup tasks in a temporary AGENT_ENV_HOME. Every task repeats a
 * workflow; the agent receives no hints in the baseline run and follows the
 * learned next_likely hint in the hint run. Both runs use the same seeded guess
 * model when no hint is present. Writes docs/proof-agent-ux/next-step.md and
 * next-step.json, and checks that control1-control10, the hard set and the scale
 * benchmark do not drop when the learned state is active.
 *
 * Run from console/:
 *   npx tsx scripts/next-step-sim.mts
 */
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { UsageLearningStore, type NextHint, type UsageLearningSettings } from '../agent-env-mcp-server/src/store/usage-learning.js'
import { estimateTokens } from '../agent-env-mcp-server/src/lib/token-count.js'
import { attachNextLikelyHint } from '../agent-env-mcp-server/src/lib/next-step.js'
import { searchToolCatalog, type SearchableTool, type UsageRankingProvider } from '../agent-env-mcp-server/src/tools/tool-search.js'
import { loadControlQueries, verifyControlFileChecksum, type ControlQueryFile, type ControlSetRole } from './lib/agent-ux-control.mts'
import { loadHardQueries, type HardQueryFile } from './lib/agent-ux-hard.mts'
import { buildScaledCatalog, loadSnapshotCatalog, type ScaleQuery } from './lib/agent-ux-scale.mts'

const consoleRoot = join(dirname(fileURLToPath(import.meta.url)), '..')
const proofDir = join(consoleRoot, 'docs/proof-agent-ux')
const snapshotPath = join(proofDir, 'tools-snapshot.json')
const configPath = join(consoleRoot, 'scripts/agent-ux-eval-config.json')
const hardQueriesPath = join(consoleRoot, 'scripts/agent-ux-hard-queries.json')
const benchQueriesPath = join(consoleRoot, 'scripts/agent-ux-bench-queries.json')

const MIN_OBSERVATIONS = 5
const LEAD_RATIO = 1.5
const TASK_GAP_MS = 5 * 60_000
const STEP_GAP_MS = 20_000
const TASK_PAUSE_MS = 6 * 60_000
const SUCCESS_STEP_TOKENS = 120
const WRONG_STEP_TOKENS = 478 // R54 measured average result of one tool_search
const GUESS_CORRECT_RATE = 0.5
const WARMUP_REPEATS = 6
const EVAL_TASKS = 200
const CHUNKS = 10
const CHUNK_SIZE = EVAL_TASKS / CHUNKS

interface Workflow {
  id: string
  label: string
  query: string
  tools: [string, string, string, string]
  seen: boolean
}

const SEEN_WORKFLOWS: Workflow[] = [
  { id: 'memory', label: 'save a note and read it back', query: 'save memory note', tools: ['memory_set', 'memory_get', 'memory_list', 'memory_search'], seen: true },
  { id: 'tasks', label: 'add a task and update it', query: 'add task update task', tools: ['task_add', 'task_update', 'task_list', 'task_update'], seen: true },
  { id: 'handover', label: 'write a handover and read it', query: 'save handover read', tools: ['handover_save', 'handover_list', 'handover_read', 'handover_list'], seen: true },
  { id: 'goals', label: 'create and update a goal', query: 'create goal update goal', tools: ['goal_create', 'goal_list', 'goal_get', 'goal_update'], seen: true },
  { id: 'skills', label: 'create and search a skill', query: 'create skill read skill', tools: ['skill_create', 'skill_list', 'skill_read', 'skill_semantic_search'], seen: true },
  { id: 'sources', label: 'add and remove a source', query: 'add source list source', tools: ['source_add', 'source_list', 'source_remove', 'source_list'], seen: true },
  { id: 'sandbox', label: 'create a sandbox and run a command', query: 'create sandbox run command', tools: ['sandbox_create', 'sandbox_list', 'sandbox_info', 'sandbox_exec'], seen: true },
  { id: 'workflows', label: 'save a workflow and run it', query: 'save workflow run', tools: ['workflow_save', 'workflow_list', 'workflow_run', 'workflow_runs'], seen: true },
  { id: 'prompts', label: 'save a prompt and render it', query: 'save prompt render', tools: ['prompt_save', 'prompt_list', 'prompt_get', 'prompt_render'], seen: true },
  { id: 'secrets', label: 'set and remove a secret', query: 'set secret list secret', tools: ['secret_set', 'secret_list', 'secret_remove', 'secret_list'], seen: true },
  { id: 'agents', label: 'create an agent and update it', query: 'create agent update agent', tools: ['agent_create', 'agent_list', 'agent_get', 'agent_update'], seen: true },
  { id: 'traces', label: 'record and analyze a trace', query: 'record trace analyze', tools: ['trace_record', 'trace_query', 'trace_analyze', 'usage_report'], seen: true },
]

const UNSEEN_WORKFLOWS: Workflow[] = [
  { id: 'files', label: 'write, read and grep a file', query: 'write file read file', tools: ['fs_write', 'fs_read', 'fs_grep', 'fs_list'], seen: false },
  { id: 'inbox', label: 'read an agent inbox and ack a command', query: 'agent inbox ack command', tools: ['agent_inbox', 'agent_command_ack', 'agent_command_result', 'agent_inbox'], seen: false },
  { id: 'swarm', label: 'create a swarm and check its status', query: 'create swarm status', tools: ['swarm_create', 'swarm_list', 'swarm_run', 'swarm_status'], seen: false },
  { id: 'orchestrator', label: 'sync the orchestrator and check status', query: 'orchestrator sync status', tools: ['orchestrator_status', 'orchestrator_sync', 'orchestrator_status', 'orchestrator_sync'], seen: false },
]

const ALL_WORKFLOWS = [...SEEN_WORKFLOWS, ...UNSEEN_WORKFLOWS]

function round(value: number, digits = 4): number {
  const factor = 10 ** digits
  return Math.round(value * factor) / factor
}

function seededRandom(seed: number): () => number {
  let state = seed >>> 0
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0
    return state / 0x1_0000_0000
  }
}

function hintTokenCost(hint: NextHint): number {
  const base = { ok: true, result: 'sample' }
  const attached = attachNextLikelyHint({ content: [{ type: 'text', text: JSON.stringify(base, null, 2) }], structuredContent: base }, hint)
  return estimateTokens(JSON.stringify({ _meta: attached._meta }))
}

function evaluateQueries(
  entries: SearchableTool[],
  queries: Array<{ query: string; expected: string[]; alternatives?: string[] }>,
  usage: UsageRankingProvider | null,
): { total: number; top1: number; top3: number; mrr: number } {
  let top1 = 0
  let top3 = 0
  let mrr = 0
  for (const entry of queries) {
    const result = searchToolCatalog(entries, { query: entry.query, limit: 8, usage })
    const ranked = result.matches.map((match) => match.name)
    const accepted = [...entry.expected, ...(entry.alternatives ?? [])]
    if (accepted.length === 0) {
      if (result.count === 0) {
        top1 += 1
        top3 += 1
        mrr += 1
      }
      continue
    }
    const index = ranked.findIndex((name) => accepted.includes(name))
    const rank = index >= 0 ? index + 1 : null
    if (rank === 1) top1 += 1
    if (rank !== null && rank <= 3) top3 += 1
    if (rank !== null) mrr += 1 / rank
  }
  const total = Math.max(queries.length, 1)
  return { total: queries.length, top1: round(top1 / total), top3: round(top3 / total), mrr: round(mrr / total) }
}

function hardQueries(file: HardQueryFile): Array<{ query: string; expected: string[]; alternatives?: string[]; kind?: string }> {
  return (file.queries ?? []).map((q) => ({ query: q.query, expected: q.expected ?? [], alternatives: q.alternatives ?? [], kind: q.kind }))
}

function baseSettings(hints: boolean): UsageLearningSettings {
  return {
    enabled: true,
    ranking: true,
    rankingWeight: 4,
    decayHalfLifeMs: 7 * 24 * 3600_000,
    ttlMs: 30 * 24 * 3600_000,
    maxBytes: 262_144,
    pinLimit: 5,
    hints,
    hintMinObservations: MIN_OBSERVATIONS,
    hintLeadRatio: LEAD_RATIO,
    taskGapMs: TASK_GAP_MS,
  }
}

interface RunStats {
  queries: number
  successfulSteps: number
  wrongSteps: number
  hintShown: number
  hintOpportunities: number
  hintFollowed: number
  hintTokens: number
  wrongTokens: number
  hintPerChunk: number[]
  wrongPerChunk: number[]
  followedPerChunk: number[]
}

interface StreamOptions {
  useHints: boolean
  startNow: number
  seed: number
  clock: { now: number }
}

async function warmup(store: UsageLearningStore, options: StreamOptions): Promise<void> {
  let now = options.startNow
  for (let round = 0; round < WARMUP_REPEATS; round += 1) {
    for (let index = 0; index < SEEN_WORKFLOWS.length; index += 1) {
      const workflow = SEEN_WORKFLOWS[index]!
      if (round > 0 || index > 0) now += TASK_PAUSE_MS
      for (let step = 0; step < workflow.tools.length; step += 1) {
        now += STEP_GAP_MS
        // Warmup only teaches pairs; no hints and no token accounting. This
        // proof records the R63 state only, not R54 tool-usage ranking weights.
        store.nextStep({ tool: workflow.tools[step], isError: false, showHint: false, now })
      }
    }
  }
  options.clock.now = now
}

async function runStream(store: UsageLearningStore, options: StreamOptions): Promise<RunStats> {
  let now = options.startNow
  const random = seededRandom(options.seed)
  const stats: RunStats = {
    queries: 0,
    successfulSteps: 0,
    wrongSteps: 0,
    hintShown: 0,
    hintOpportunities: 0,
    hintFollowed: 0,
    hintTokens: 0,
    wrongTokens: 0,
    hintPerChunk: Array(CHUNKS).fill(0) as number[],
    wrongPerChunk: Array(CHUNKS).fill(0) as number[],
    followedPerChunk: Array(CHUNKS).fill(0) as number[],
  }

  const recordSuccess = (tool: string, showHint: boolean): NextHint | null => {
    now += STEP_GAP_MS
    stats.successfulSteps += 1
    return store.nextStep({ tool, isError: false, showHint, now })
  }
  const recordWrong = (): void => {
    now += STEP_GAP_MS
    stats.wrongSteps += 1
    stats.wrongTokens += WRONG_STEP_TOKENS
    store.nextStep({ tool: 'wrong_call', isError: true, showHint: false, now })
  }

  for (let taskIndex = 0; taskIndex < EVAL_TASKS; taskIndex += 1) {
    const chunk = Math.floor(taskIndex / CHUNK_SIZE)
    const workflow = ALL_WORKFLOWS[taskIndex % ALL_WORKFLOWS.length]!
    if (taskIndex > 0) now += TASK_PAUSE_MS
    stats.queries += 1
    // The first tool comes from the task query; no transition hint before it.
    let hint = recordSuccess(workflow.tools[0], options.useHints)
    for (let step = 1; step < workflow.tools.length; step += 1) {
      const intended = workflow.tools[step]!
      let chosen = intended
      if (options.useHints) {
        if (hint) {
          stats.hintShown += 1
          stats.hintOpportunities += 1
          stats.hintTokens += hintTokenCost(hint)
          stats.hintPerChunk[chunk]! += 1
          chosen = hint.next_likely[0]!.tool
          if (chosen === intended) {
            stats.hintFollowed += 1
            stats.followedPerChunk[chunk]! += 1
          }
        } else {
          chosen = random() < GUESS_CORRECT_RATE ? intended : '__wrong__'
        }
      } else {
        chosen = random() < GUESS_CORRECT_RATE ? intended : '__wrong__'
      }
      if (chosen !== intended) {
        stats.wrongPerChunk[chunk]! += 1
        recordWrong()
      }
      hint = recordSuccess(intended, options.useHints)
    }
    // The hint attached to the last tool result of the task is still shown and
    // paid for; it expires at the next task because of the task gap.
    if (options.useHints && hint) {
      stats.hintShown += 1
      stats.hintTokens += hintTokenCost(hint)
      stats.hintPerChunk[chunk]! += 1
    }
  }
  options.clock.now = now
  return stats
}

async function main(): Promise<void> {
  const entries = await loadSnapshotCatalog(snapshotPath)
  const entryNames = new Set(entries.map((entry) => entry.name))
  for (const workflow of ALL_WORKFLOWS) {
    for (const tool of workflow.tools) {
      if (!entryNames.has(tool)) throw new Error(`workflow ${workflow.id} uses unknown tool ${tool}`)
    }
  }
  const config = JSON.parse(await readFile(configPath, 'utf8')) as {
    controlSets: Array<{ id: string; label: string; file: string; role?: ControlSetRole; sha256?: string }>
  }
  const controlFiles: Array<{ id: string; label: string; role: ControlSetRole; file: ControlQueryFile }> = []
  for (const setDef of config.controlSets) {
    const path = join(consoleRoot, setDef.file)
    const sha = await verifyControlFileChecksum(path, setDef.sha256)
    if (setDef.sha256 && sha !== setDef.sha256) throw new Error(`checksum mismatch for ${setDef.id}`)
    controlFiles.push({
      id: setDef.id,
      label: setDef.label,
      role: setDef.role ?? 'tuning',
      file: await loadControlQueries(path),
    })
  }
  const hardFile = await loadHardQueries(hardQueriesPath)
  const hard = hardQueries(hardFile)
  const benchFile = JSON.parse(await readFile(benchQueriesPath, 'utf8')) as {
    queries: Array<{ id: string; query: string; expected: string[] }>
  }
  const scaleQueries: ScaleQuery[] = benchFile.queries.map((query) => ({
    id: query.id,
    query: query.query,
    expected: query.expected,
  }))

  const tempHome = await mkdtemp(join(tmpdir(), 'next-step-sim-'))
  const startNow = Date.parse('2026-12-16T12:00:00.000Z')
  const clock = { now: startNow }
  const hintedStore = new UsageLearningStore(join(tempHome, 'hinted.json'), baseSettings(true), { now: () => clock.now })
  const baselineStore = new UsageLearningStore(join(tempHome, 'baseline.json'), baseSettings(false), { now: () => clock.now })
  await hintedStore.init()
  await baselineStore.init()
  await hintedStore.flush()
  await baselineStore.flush()

  await warmup(baselineStore, { useHints: false, startNow, seed: 1, clock })
  clock.now = startNow
  await warmup(hintedStore, { useHints: false, startNow, seed: 1, clock })
  clock.now = startNow
  const baseline = await runStream(baselineStore, { useHints: false, startNow, seed: 20261216, clock })
  clock.now = startNow
  const hinted = await runStream(hintedStore, { useHints: true, startNow, seed: 20261216, clock })

  const queryTokensList = ALL_WORKFLOWS.map((workflow) => {
    const result = searchToolCatalog(entries, { query: workflow.query, limit: 8 })
    return estimateTokens(JSON.stringify(result))
  })
  const avgQueryTokens = Math.round(queryTokensList.reduce((sum, value) => sum + value, 0) / queryTokensList.length)
  const queryTokens = baseline.queries * avgQueryTokens
  const stepTokens = baseline.successfulSteps * SUCCESS_STEP_TOKENS
  const baselineTotalTokens = queryTokens + stepTokens + baseline.wrongTokens
  const hintedTotalTokens = queryTokens + stepTokens + hinted.wrongTokens + hinted.hintTokens
  const tokensSaved = baselineTotalTokens - hintedTotalTokens

  const learnedProvider = hintedStore.rankingProvider({ pin: true })
  const controlRows: Array<{
    id: string
    role: ControlSetRole
    before: { top1: number; top3: number; mrr: number }
    after: { top1: number; top3: number; mrr: number }
    deltaTop1: number
    deltaTop3: number
    deltaMrr: number
    dropped: boolean
  }> = []
  for (const set of controlFiles) {
    const before = evaluateQueries(entries, set.file.queries, null)
    const after = evaluateQueries(entries, set.file.queries, learnedProvider)
    controlRows.push({
      id: set.id,
      role: set.role,
      before,
      after,
      deltaTop1: round(after.top1 - before.top1),
      deltaTop3: round(after.top3 - before.top3),
      deltaMrr: round(after.mrr - before.mrr),
      dropped: after.top1 < before.top1 || after.top3 < before.top3 || after.mrr < before.mrr,
    })
  }
  const hardBefore = evaluateQueries(entries, hard, null)
  const hardAfter = evaluateQueries(entries, hard, learnedProvider)
  const hardDropped =
    hardAfter.top1 < hardBefore.top1 || hardAfter.top3 < hardBefore.top3 || hardAfter.mrr < hardBefore.mrr

  const scaleRows: Array<{
    multiplier: number
    tools: number
    before: { top1: number; top3: number; mrr: number }
    after: { top1: number; top3: number; mrr: number }
    dropped: boolean
  }> = []
  for (const multiplier of [1, 3, 5]) {
    const catalog = buildScaledCatalog(entries, multiplier)
    const before = evaluateQueries(catalog, scaleQueries, null)
    const after = evaluateQueries(catalog, scaleQueries, learnedProvider)
    scaleRows.push({
      multiplier,
      tools: catalog.length,
      before,
      after,
      dropped: after.top1 < before.top1 || after.top3 < before.top3 || after.mrr < before.mrr,
    })
  }
  const scaleDropped = scaleRows.some((row) => row.dropped)
  const noDropOnExisting = controlRows.every((row) => !row.dropped) && !hardDropped && !scaleDropped

  const report = hintedStore.report({ limit: 10, catalogTools: entries.map((entry) => entry.name), now: clock.now })
  await hintedStore.flush()
  const savedRaw = await readFile(join(tempHome, 'hinted.json'), 'utf8')
  const savedBytes = Buffer.byteLength(savedRaw, 'utf8')
  await rm(tempHome, { recursive: true, force: true })

  const chunkRows = Array.from({ length: CHUNKS }, (_, index) => {
    const baseWrong = baseline.wrongPerChunk[index]!
    const hintWrong = hinted.wrongPerChunk[index]!
    const hintShown = hinted.hintPerChunk[index]!
    const hintFollowed = hinted.followedPerChunk[index]!
    const hintTokensChunk = hintShown * (hinted.hintTokens / Math.max(1, hinted.hintShown))
    return {
      chunk: index + 1,
      tasks: CHUNK_SIZE,
      baselineWrong: baseWrong,
      hintedWrong: hintWrong,
      removed: baseWrong - hintWrong,
      hintShown,
      hintFollowed,
      hintTokens: Math.round(hintTokensChunk),
      tokensSaved: Math.round((baseWrong - hintWrong) * WRONG_STEP_TOKENS - hintTokensChunk),
    }
  })

  const result = {
    generatedAt: new Date().toISOString(),
    definition: {
      taskBoundary: 'same process, consecutive successful calls no more than 5 minutes apart',
      onlySuccessful: true,
      metaToolsSkipped: true,
      minObservations: MIN_OBSERVATIONS,
      leadRatio: LEAD_RATIO,
      decayHalfLifeMs: 7 * 24 * 3600_000,
      maxHintTools: 2,
    },
    stream: {
      warmupTasks: WARMUP_REPEATS * SEEN_WORKFLOWS.length,
      warmupRepeats: WARMUP_REPEATS,
      evaluationTasks: EVAL_TASKS,
      queries: baseline.queries,
      successfulSteps: baseline.successfulSteps,
      chunks: CHUNKS,
      tasksPerChunk: CHUNK_SIZE,
      seenWorkflows: SEEN_WORKFLOWS.length,
      unseenWorkflows: UNSEEN_WORKFLOWS.length,
    },
    tokenModel: {
      queryResultTokensAverage: avgQueryTokens,
      successStepTokens: SUCCESS_STEP_TOKENS,
      wrongStepTokens: WRONG_STEP_TOKENS,
      wrongStepTokensSource: 'R54 measured average tool_search result tokens',
      guessCorrectRate: GUESS_CORRECT_RATE,
      hintTokensObserved: hinted.hintTokens,
    },
    comparison: {
      baseline: {
        wrongSteps: baseline.wrongSteps,
        tokens: baselineTotalTokens,
        queryTokens,
        stepTokens,
        wrongTokens: baseline.wrongTokens,
        hintTokens: 0,
      },
      hints: {
        wrongSteps: hinted.wrongSteps,
        tokens: hintedTotalTokens,
        queryTokens,
        stepTokens,
        wrongTokens: hinted.wrongTokens,
        hintTokens: hinted.hintTokens,
        hintsShown: hinted.hintShown,
        hintsFollowed: hinted.hintFollowed,
      },
      wrongStepsRemoved: baseline.wrongSteps - hinted.wrongSteps,
      wrongStepReductionPct: round(((baseline.wrongSteps - hinted.wrongSteps) / Math.max(1, baseline.wrongSteps)) * 100, 2),
      wrongTokensAvoided: baseline.wrongTokens - hinted.wrongTokens,
      hintOverheadTokens: hinted.hintTokens,
      tokensSaved,
      tokensSavedPct: round((tokensSaved / Math.max(1, baselineTotalTokens)) * 100, 2),
      hintPrecision: hinted.hintOpportunities > 0 ? round(hinted.hintFollowed / hinted.hintOpportunities) : 0,
    },
    chunks: chunkRows,
    workflows: ALL_WORKFLOWS.map((workflow) => ({
      id: workflow.id,
      label: workflow.label,
      seenInWarmup: workflow.seen,
      tools: workflow.tools,
    })),
    controlSets: controlRows,
    hard: { before: hardBefore, after: hardAfter, dropped: hardDropped },
    scale: { rows: scaleRows, dropped: scaleDropped },
    noDropOnExisting,
    report: {
      transitions: report.transitions,
      storeBytes: savedBytes,
      maxBytes: 262_144,
    },
  }
  await writeFile(join(proofDir, 'next-step.json'), `${JSON.stringify(result, null, 2)}\n`)

  const pct = (value: number): string => `${(value * 100).toFixed(1)}%`
  const lines: string[] = [
    '# R63 next-step hints proof',
    '',
    `Generated: ${result.generatedAt}`,
    '',
    `The stream runs ${EVAL_TASKS} evaluation tasks in a temporary \`AGENT_ENV_HOME\`. Every task is one \`tool_search\` query (${baseline.queries} queries) followed by four tool steps (${baseline.successfulSteps} successful calls). ${WARMUP_REPEATS} rounds of ${SEEN_WORKFLOWS.length} workflows (${WARMUP_REPEATS * SEEN_WORKFLOWS.length} warmup tasks) teach the pairs; the evaluation stream mixes ${SEEN_WORKFLOWS.length} seen workflows and ${UNSEEN_WORKFLOWS.length} unseen workflows (each unseen workflow repeats during the stream). Nothing reads user data or touches the network.`,
    '',
    '## Task boundary and thresholds',
    '',
    `A transition pair is two consecutive successful calls in the same process, at most ${TASK_GAP_MS / 60_000} minutes apart. An error breaks the pair, gateway meta-tools are skipped, and the sequence state is process memory only. A hint is returned only when the leading pair has at least ${MIN_OBSERVATIONS} observations within the TTL and leads the next candidate by at least ${LEAD_RATIO}x on decayed weight; at most two names are shown, as \`_meta.next_likely: [{ tool, p, n }]\` in the tool result metadata. The state uses a 7-day decay half-life and the same 30-day TTL and 256 KB cap as R54.`,
    '',
    '## Wrong steps and tokens: baseline without hints vs hints',
    '',
    'Both runs use the same seeded guess model (50% correct next tool when no hint is shown). The hint run follows a shown hint; when the hint is absent it uses the same guess model. Deterministic seeds make the comparison repeatable.',
    '',
    '| Metric | Without hints | With hints | Difference |',
    '| --- | --- | --- | --- |',
    `| Wrong next steps | ${baseline.wrongSteps} | ${hinted.wrongSteps} | -${baseline.wrongSteps - hinted.wrongSteps} |`,
    `| Wrong-step tokens | ${baseline.wrongTokens} | ${hinted.wrongTokens} | -${baseline.wrongTokens - hinted.wrongTokens} |`,
    `| Hint overhead tokens | 0 | ${hinted.hintTokens} | +${hinted.hintTokens} |`,
    `| Total task tokens (queries + steps + wrong steps + hints) | ${baselineTotalTokens} | ${hintedTotalTokens} | -${tokensSaved} |`,
    '',
    `Wrong steps fall by ${baseline.wrongSteps - hinted.wrongSteps} (${result.comparison.wrongStepReductionPct}%). Net tokens saved: ${tokensSaved} (${result.comparison.tokensSavedPct}% of the baseline total). One wrong step is charged at ${WRONG_STEP_TOKENS} result tokens (the R54 measured average \`tool_search\` result); a successful step is ${SUCCESS_STEP_TOKENS} tokens and the average task query result is ${avgQueryTokens} tokens. Hint precision on transition hints: ${pct(result.comparison.hintPrecision)} (${hinted.hintFollowed}/${hinted.hintOpportunities}); hints attached to the last tool of a task are billed and then expire at the task gap.`,
    '',
    '### Per chunk (20 tasks)',
    '',
    '| Chunk | Tasks | Wrong without | Wrong with | Removed | Hints shown | Followed | Hint tokens | Net tokens saved |',
    '| --- | --- | --- | --- | --- | --- | --- | --- | --- |',
    ...chunkRows.map(
      (row) =>
        `| ${row.chunk} | ${row.tasks} | ${row.baselineWrong} | ${row.hintedWrong} | ${row.removed} | ${row.hintShown} | ${row.hintFollowed} | ${row.hintTokens} | ${row.tokensSaved} |`,
    ),
    '',
    '## Learned transitions and saved steps in the report',
    '',
    `Store size after warmup and evaluation: ${savedBytes} bytes (cap 262144). Learned transition pairs: ${report.transitions.totalPairs}.`,
    '',
    `Hint stats in the report (evaluation only; warmup taught pairs without hints): shown ${report.transitions.hint.shown}, followed ${report.transitions.hint.followed}, missed ${report.transitions.hint.missed}, expired ${report.transitions.hint.expired}, followed rate ${pct(report.transitions.hint.followedRate)}, estimated steps saved ${report.transitions.hint.estimatedStepsSaved}. The report estimate is an upper bound: one followed hint is assumed to replace one wrong step, while the controlled comparison above measures the actual removed wrong steps against the no-hint run.`,
    '',
    'Top transitions (share is the decayed share from the previous tool):',
    '',
    '| From | To | Observations | Weight | Share |',
    '| --- | --- | --- | --- | --- |',
    ...report.transitions.pairs.slice(0, 10).map(
      (pair) => `| \`${pair.from}\` | \`${pair.to}\` | ${pair.count} | ${pair.weight} | ${pct(pair.share)} |`,
    ),
    '',
    `Workflows: ${ALL_WORKFLOWS.map((workflow) => `${workflow.id}${workflow.seen ? '' : ' (unseen)'}: ${workflow.tools.map((tool) => `\`${tool}\``).join(' -> ')}`).join('; ')}.`,
    '',
    '## Existing sets: control1-control10, hard and scale',
    '',
    'The R63 hint path does not change `tool_search` or the ranking bonus. The simulated stream records the R63 transition and hint state only (no R54 tool-usage ranking weights), so this comparison isolates the new feature; R54 already proved the ranking bonus separately. No metric may drop.',
    '',
    '| Set | Role | Top-1 before | Top-1 after | Top-3 before | Top-3 after | MRR before | MRR after | Drop |',
    '| --- | --- | --- | --- | --- | --- | --- | --- | --- |',
    ...controlRows.map(
      (row) =>
        `| ${row.id} | ${row.role} | ${pct(row.before.top1)} | ${pct(row.after.top1)} | ${pct(row.before.top3)} | ${pct(row.after.top3)} | ${row.before.mrr.toFixed(3)} | ${row.after.mrr.toFixed(3)} | ${row.dropped ? 'YES' : 'no'} |`,
    ),
    `| hard | hard | ${pct(hardBefore.top1)} | ${pct(hardAfter.top1)} | ${pct(hardBefore.top3)} | ${pct(hardAfter.top3)} | ${hardBefore.mrr.toFixed(3)} | ${hardAfter.mrr.toFixed(3)} | ${hardDropped ? 'YES' : 'no'} |`,
    '',
    'Scale benchmark (60 queries, x1/x3/x5):',
    '',
    '| Multiplier | Tools | Top-1 before | Top-1 after | Top-3 before | Top-3 after | MRR before | MRR after | Drop |',
    '| --- | --- | --- | --- | --- | --- | --- | --- | --- |',
    ...scaleRows.map(
      (row) =>
        `| x${row.multiplier} | ${row.tools} | ${pct(row.before.top1)} | ${pct(row.after.top1)} | ${pct(row.before.top3)} | ${pct(row.after.top3)} | ${row.before.mrr.toFixed(3)} | ${row.after.mrr.toFixed(3)} | ${row.dropped ? 'YES' : 'no'} |`,
    ),
    '',
    `No drop on existing sets: **${noDropOnExisting ? 'yes' : 'no'}**. Control files and checksums were verified unchanged.`,
    '',
    '## Where the hint lives and what it costs',
    '',
    'The hint is `_meta.next_likely: [{ "tool": "...", "p": 0.83, "n": 10 }]` in the MCP tool result. It was first tried in the JSON body and `structuredContent`, but a real client validates `structuredContent` against the declared `outputSchema` and rejects extra properties, so the field moved to `_meta`: the text body, `structuredContent` and every schema stay byte-for-byte unchanged. `tool_dispatch` forwards `_meta` from the inner tool, so the gateway profile receives the hint too. Error results, plain-text results, input requests and the other meta-tools keep their shape. `tools/list` does not change (gateway stays at 4 meta-tools) and `tool_search` results and ranking do not change. The simulation charges every shown hint in the token comparison above. `AGENT_ENV_USAGE_LEARNING=0` turns pairs and hints off; `AGENT_ENV_USAGE_HINTS=0` keeps counters, pairs and the report but stops attaching hints.',
    '',
  ]
  await writeFile(join(proofDir, 'next-step.md'), lines.join('\n'))

  console.log(
    `SIM tasks=${EVAL_TASKS} queries=${baseline.queries} steps=${baseline.successfulSteps} wrong=${baseline.wrongSteps}->${hinted.wrongSteps} removed=${baseline.wrongSteps - hinted.wrongSteps} tokens=${baselineTotalTokens}->${hintedTotalTokens} saved=${tokensSaved} hintTokens=${hinted.hintTokens}`,
  )
  console.log(`noDropOnExisting=${noDropOnExisting} controlSets=${controlRows.length} scaleDropped=${scaleDropped} storeBytes=${savedBytes}`)
  if (!noDropOnExisting) process.exitCode = 1
  if (hinted.wrongSteps >= baseline.wrongSteps) process.exitCode = 1
  if (tokensSaved <= 0) process.exitCode = 1
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
