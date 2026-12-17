#!/usr/bin/env tsx
/**
 * R72 proof: next-step hints across process restarts.
 *
 * Runs 200 evaluation tasks in 4 processes (50 tasks each, a new store instance
 * per process reading the same usage-learning.json). Warmup is 72 tasks in 4
 * processes too. Baseline has hints off; the hint run follows learned hints.
 * Both runs use the same seeded guess model when no hint is shown. Writes
 * docs/proof-agent-ux/next-step-restart.md and next-step-restart.json, and
 * checks control1-control10, hard and scale against the current proof values
 * in control.json, hard.json and scale.json.
 *
 * Run from console/:
 *   npx tsx scripts/next-step-restart-sim.mts
 */
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { UsageLearningStore, type NextHint, type UsageLearningReport, type UsageLearningSettings } from '../agent-env-mcp-server/src/store/usage-learning.js'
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
const controlProofPath = join(proofDir, 'control.json')
const hardProofPath = join(proofDir, 'hard.json')
const scaleProofPath = join(proofDir, 'scale.json')

const MIN_OBSERVATIONS = 5
const LEAD_RATIO = 1.5
const TASK_GAP_MS = 5 * 60_000
const STEP_GAP_MS = 20_000
const TASK_PAUSE_MS = 6 * 60_000
const SUCCESS_STEP_TOKENS = 120
const WRONG_STEP_TOKENS = 478 // R54 measured average result of one tool_search
const GUESS_CORRECT_RATE = 0.5
const WARMUP_REPEATS = 6
const WARMUP_TASKS = WARMUP_REPEATS * 12
const EVAL_TASKS = 200
const PROCESSES = 4
const WARMUP_PER_PROCESS = WARMUP_TASKS / PROCESSES
const EVAL_PER_PROCESS = EVAL_TASKS / PROCESSES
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

function pct(value: number): string {
  return `${(value * 100).toFixed(1)}%`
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
  processes: number
  queries: number
  successfulSteps: number
  wrongSteps: number
  hintShown: number
  hintFollowed: number
  hintMisleading: number
  hintTokens: number
  wrongTokens: number
  wrongPerChunk: number[]
  hintPerChunk: number[]
  followedPerChunk: number[]
  finalReport: UsageLearningReport | null
  endNow: number
}

interface RunOptions {
  useHints: boolean
  startNow: number
  guesses: boolean[][]
}

async function runWarmup(file: string, startNow: number): Promise<number> {
  let now = startNow
  for (let processIndex = 0; processIndex < PROCESSES; processIndex += 1) {
    const store = new UsageLearningStore(file, baseSettings(true), { now: () => now })
    await store.init()
    const first = processIndex * WARMUP_PER_PROCESS
    for (let local = 0; local < WARMUP_PER_PROCESS; local += 1) {
      const taskIndex = first + local
      const workflow = ALL_WORKFLOWS[taskIndex % ALL_WORKFLOWS.length]!
      if (taskIndex > 0) now += TASK_PAUSE_MS
      for (const tool of workflow.tools) {
        now += STEP_GAP_MS
        store.nextStep({ tool, isError: false, showHint: false, now })
      }
    }
    await store.close()
  }
  return now
}

async function runEvaluation(file: string, options: RunOptions): Promise<RunStats> {
  let now = options.startNow
  const stats: RunStats = {
    processes: PROCESSES,
    queries: 0,
    successfulSteps: 0,
    wrongSteps: 0,
    hintShown: 0,
    hintFollowed: 0,
    hintMisleading: 0,
    hintTokens: 0,
    wrongTokens: 0,
    wrongPerChunk: Array(CHUNKS).fill(0) as number[],
    hintPerChunk: Array(CHUNKS).fill(0) as number[],
    followedPerChunk: Array(CHUNKS).fill(0) as number[],
    finalReport: null,
    endNow: options.startNow,
  }
  for (let processIndex = 0; processIndex < PROCESSES; processIndex += 1) {
    const store = new UsageLearningStore(file, baseSettings(options.useHints), { now: () => now })
    await store.init()
    const first = processIndex * EVAL_PER_PROCESS
    for (let local = 0; local < EVAL_PER_PROCESS; local += 1) {
      const taskIndex = first + local
      const chunk = Math.floor(taskIndex / CHUNK_SIZE)
      const workflow = ALL_WORKFLOWS[taskIndex % ALL_WORKFLOWS.length]!
      if (taskIndex > 0) now += TASK_PAUSE_MS
      stats.queries += 1
      const recordSuccess = (tool: string): NextHint | null => {
        now += STEP_GAP_MS
        stats.successfulSteps += 1
        return store.nextStep({ tool, isError: false, showHint: options.useHints, now })
      }
      const recordWrong = (): void => {
        now += STEP_GAP_MS
        stats.wrongSteps += 1
        stats.wrongTokens += WRONG_STEP_TOKENS
        stats.wrongPerChunk[chunk]! += 1
        store.nextStep({ tool: 'wrong_call', isError: true, showHint: false, now })
      }
      let hint = recordSuccess(workflow.tools[0])
      for (let step = 1; step < workflow.tools.length; step += 1) {
        const intended = workflow.tools[step]!
        let chosen = intended
        if (options.useHints && hint) {
          stats.hintShown += 1
          stats.hintTokens += hintTokenCost(hint)
          stats.hintPerChunk[chunk]! += 1
          chosen = hint.next_likely[0]!.tool
          if (chosen === intended) {
            stats.hintFollowed += 1
            stats.followedPerChunk[chunk]! += 1
          } else {
            stats.hintMisleading += 1
          }
        } else {
          chosen = options.guesses[taskIndex]![step] ? intended : '__wrong__'
        }
        if (chosen !== intended) recordWrong()
        hint = recordSuccess(intended)
      }
      // The hint attached to the last tool result is paid for and expires at
      // the next task or process boundary.
      if (options.useHints && hint) {
        stats.hintShown += 1
        stats.hintTokens += hintTokenCost(hint)
        stats.hintPerChunk[chunk]! += 1
      }
    }
    if (processIndex === PROCESSES - 1) stats.finalReport = store.report({ limit: 10 })
    await store.close()
  }
  stats.endNow = now
  return stats
}

function evaluateQueries(
  entries: SearchableTool[],
  queries: Array<{ query: string; expected: string[]; alternatives?: string[] }>,
  usage: UsageRankingProvider | null,
  limit = 8,
): { total: number; top1: number; top3: number; mrr: number } {
  let top1 = 0
  let top3 = 0
  let mrr = 0
  for (const entry of queries) {
    const result = searchToolCatalog(entries, { query: entry.query, limit, usage })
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
  return (file.queries ?? []).map((query) => ({
    query: query.query,
    expected: query.expected ?? [],
    alternatives: query.alternatives ?? [],
    kind: query.kind,
  }))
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

  const random = seededRandom(20261216)
  const guesses = Array.from({ length: EVAL_TASKS }, () =>
    Array.from({ length: 4 }, () => random() < GUESS_CORRECT_RATE),
  )

  const tempHome = await mkdtemp(join(tmpdir(), 'next-step-restart-sim-'))
  const startNow = Date.parse('2026-12-16T12:00:00.000Z')
  const baselineFile = join(tempHome, 'baseline.json')
  const hintedFile = join(tempHome, 'hinted.json')
  const baselineWarmEnd = await runWarmup(baselineFile, startNow)
  const hintedWarmEnd = await runWarmup(hintedFile, startNow)
  const baseline = await runEvaluation(baselineFile, { useHints: false, startNow: baselineWarmEnd, guesses })
  const hinted = await runEvaluation(hintedFile, { useHints: true, startNow: hintedWarmEnd, guesses })

  // A fresh process reads the final file: all pairs and hint counters must be
  // there as persisted history.
  const reader = new UsageLearningStore(hintedFile, baseSettings(true), { now: () => hinted.endNow })
  await reader.init()
  const persistedReport = reader.report({ limit: 10 })
  await reader.close()
  const savedRaw = await readFile(hintedFile, 'utf8')
  const savedBytes = Buffer.byteLength(savedRaw, 'utf8')
  await rm(tempHome, { recursive: true, force: true })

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
  const resolvedHints = hinted.hintFollowed + hinted.hintMisleading
  const misleadingRate = resolvedHints > 0 ? round(hinted.hintMisleading / resolvedHints) : 0
  const helpfulRate = resolvedHints > 0 ? round(hinted.hintFollowed / resolvedHints) : 0

  const controlProof = JSON.parse(await readFile(controlProofPath, 'utf8')) as {
    sets: Array<{ id: string; metrics: { top1: number; top3: number; mrr: number } }>
  }
  const hardProof = JSON.parse(await readFile(hardProofPath, 'utf8')) as {
    base: { top1: number; top3: number; mrr: number }
  }
  const scaleProof = JSON.parse(await readFile(scaleProofPath, 'utf8')) as {
    benchmark: { levels: Array<{ multiplier: number; top1: number; top3: number; mrr: number }> }
  }
  const learnedProvider = reader.rankingProvider({ pin: true })
  const controlRows: Array<{
    id: string
    role: ControlSetRole
    before: { top1: number; top3: number; mrr: number }
    after: { top1: number; top3: number; mrr: number }
    dropped: boolean
    matchesCurrent: boolean
  }> = []
  for (const set of controlFiles) {
    const before = evaluateQueries(entries, set.file.queries, null)
    const after = evaluateQueries(entries, set.file.queries, learnedProvider)
    const current = controlProof.sets.find((row) => row.id === set.id)?.metrics
    controlRows.push({
      id: set.id,
      role: set.role,
      before,
      after,
      dropped: after.top1 < before.top1 || after.top3 < before.top3 || after.mrr < before.mrr,
      matchesCurrent: Boolean(current && current.top1 === before.top1 && current.top3 === before.top3 && current.mrr === before.mrr),
    })
  }
  const hardBefore = evaluateQueries(entries, hard, null)
  const hardAfter = evaluateQueries(entries, hard, learnedProvider)
  const hardDropped =
    hardAfter.top1 < hardBefore.top1 || hardAfter.top3 < hardBefore.top3 || hardAfter.mrr < hardBefore.mrr
  const hardMatchesCurrent =
    hardProof.base.top1 === hardBefore.top1 &&
    hardProof.base.top3 === hardBefore.top3 &&
    hardProof.base.mrr === hardBefore.mrr
  const scaleRows: Array<{
    multiplier: number
    tools: number
    before: { top1: number; top3: number; mrr: number }
    after: { top1: number; top3: number; mrr: number }
    dropped: boolean
    matchesCurrent: boolean
  }> = []
  for (const multiplier of [1, 3, 5]) {
    const catalog = buildScaledCatalog(entries, multiplier)
    const before = evaluateQueries(catalog, scaleQueries, null, 5)
    const after = evaluateQueries(catalog, scaleQueries, learnedProvider, 5)
    const current = scaleProof.benchmark.levels.find((row) => row.multiplier === multiplier)
    scaleRows.push({
      multiplier,
      tools: catalog.length,
      before,
      after,
      dropped: after.top1 < before.top1 || after.top3 < before.top3 || after.mrr < before.mrr,
      matchesCurrent: Boolean(current && current.top1 === before.top1 && current.top3 === before.top3 && current.mrr === before.mrr),
    })
  }
  const noDropOnExisting =
    controlRows.every((row) => !row.dropped && row.matchesCurrent) &&
    !hardDropped &&
    hardMatchesCurrent &&
    scaleRows.every((row) => !row.dropped && row.matchesCurrent)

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
      evaluationTasks: EVAL_TASKS,
      processes: PROCESSES,
      tasksPerProcess: EVAL_PER_PROCESS,
      warmupTasks: WARMUP_TASKS,
      warmupProcesses: PROCESSES,
      warmupTasksPerProcess: WARMUP_PER_PROCESS,
      restartsBetweenTasks: true,
      taskGapMs: TASK_GAP_MS,
      pairTtlMs: 30 * 24 * 3600_000,
      minObservations: MIN_OBSERVATIONS,
      leadRatio: LEAD_RATIO,
      maxHintTools: 2,
      guessCorrectRateWhenNoHint: GUESS_CORRECT_RATE,
      tokenModel: {
        successStepTokens: SUCCESS_STEP_TOKENS,
        wrongStepTokens: WRONG_STEP_TOKENS,
        avgQueryTokens,
        hintTokens: 'measured per hint with the same estimator',
      },
    },
    comparison: {
      queries: baseline.queries,
      successfulSteps: baseline.successfulSteps,
      wrongSteps: { before: baseline.wrongSteps, after: hinted.wrongSteps, removed: baseline.wrongSteps - hinted.wrongSteps },
      wrongTokens: { before: baseline.wrongTokens, after: hinted.wrongTokens },
      hintTokens: hinted.hintTokens,
      totalTokens: { before: baselineTotalTokens, after: hintedTotalTokens, saved: tokensSaved, savedPct: round(tokensSaved / Math.max(1, baselineTotalTokens)) },
      hints: {
        shown: hinted.hintShown,
        followed: hinted.hintFollowed,
        misleading: hinted.hintMisleading,
        helpfulRate,
        misleadingRate,
        thresholdOk: misleadingRate <= 0.1,
      },
      chunks: chunkRows,
    },
    report: {
      finalProcess: hinted.finalReport,
      afterRestart: persistedReport,
      fileBytes: savedBytes,
      maxBytes: 262_144,
    },
    controlSets: controlRows,
    hard: { before: hardBefore, after: hardAfter, dropped: hardDropped, matchesCurrent: hardMatchesCurrent },
    scale: { rows: scaleRows, dropped: scaleRows.some((row) => row.dropped) },
    noDropOnExisting,
  }
  await writeFile(join(proofDir, 'next-step-restart.json'), `${JSON.stringify(result, null, 2)}\n`)

  const lines = [
    '# R72 next-step hints across process restarts proof',
    '',
    `Generated: ${result.generatedAt}`,
    '',
    `The simulation runs ${EVAL_TASKS} evaluation tasks in ${PROCESSES} processes (${EVAL_PER_PROCESS} tasks per process). Each process creates a new UsageLearningStore and reads the same usage-learning.json in a temporary AGENT_ENV_HOME; the store is closed after each process. Warmup is ${WARMUP_TASKS} tasks in ${PROCESSES} processes (${WARMUP_PER_PROCESS} tasks each). Baseline has hints off; the hint run follows learned hints. Both runs use the same seeded guess model (50% correct when no hint is shown). Nothing reads user data or touches the network.`,
    '',
    '## Persistence and time window',
    '',
    'Pairs, the last successful call, the pending hint and the hint counters are written to the same usage-learning.json. A pair is two consecutive successful calls at most 5 minutes apart (AGENT_ENV_USAGE_TASK_GAP_MS), also across a process restart; a gap over 5 minutes starts a new task and does not glue distant calls. Pair rows follow the 30-day TTL; the byte cap drops the oldest pairs first. Thresholds stay at 5 observations in the TTL, 1.5x lead after decay and at most 2 names. Errors break the pair and do not add a pair observation.',
    '',
    '## Wrong steps and tokens: baseline without hints vs hints',
    '',
    '| Metric | Without hints | With hints | Difference |',
    '| --- | --- | --- | --- |',
    `| Wrong next steps | ${baseline.wrongSteps} | ${hinted.wrongSteps} | ${hinted.wrongSteps - baseline.wrongSteps} |`,
    `| Wrong-step tokens | ${baseline.wrongTokens} | ${hinted.wrongTokens} | ${hinted.wrongTokens - baseline.wrongTokens} |`,
    `| Hint overhead tokens | 0 | ${hinted.hintTokens} | +${hinted.hintTokens} |`,
    `| Total task tokens | ${baselineTotalTokens} | ${hintedTotalTokens} | ${-tokensSaved} |`,
    '',
    `Wrong steps fall by ${baseline.wrongSteps - hinted.wrongSteps} (${pct((baseline.wrongSteps - hinted.wrongSteps) / Math.max(1, baseline.wrongSteps))}). Net tokens saved: ${tokensSaved} (${pct(tokensSaved / Math.max(1, baselineTotalTokens))}). Hints shown: ${hinted.hintShown}; followed (helpful): ${hinted.hintFollowed}; misleading: ${hinted.hintMisleading}; helpful rate ${pct(helpfulRate)}; misleading rate ${pct(misleadingRate)} (rule: at most 10%: ${misleadingRate <= 0.1 ? 'pass' : 'FAIL'}).`,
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
    '## Report after restart',
    '',
    `Store size: ${savedBytes} bytes (cap 262144). Final process report: pairs ${hinted.finalReport?.transitions.totalPairs ?? 0}, sources process ${hinted.finalReport?.transitions.sources.process ?? 0}, persisted ${hinted.finalReport?.transitions.sources.persisted ?? 0}, mixed ${hinted.finalReport?.transitions.sources.mixed ?? 0}, process observations ${hinted.finalReport?.transitions.sources.processObservations ?? 0}, persisted observations ${hinted.finalReport?.transitions.sources.persistedObservations ?? 0}. Hint counters: shown ${hinted.finalReport?.transitions.hint.shown ?? 0}, followed ${hinted.finalReport?.transitions.hint.followed ?? 0}, missed ${hinted.finalReport?.transitions.hint.missed ?? 0}, expired ${hinted.finalReport?.transitions.hint.expired ?? 0}, estimatedStepsSaved ${hinted.finalReport?.transitions.hint.estimatedStepsSaved ?? 0}.`,
    '',
    `Fresh process after all restarts: pairs ${persistedReport.transitions.totalPairs}, sources process ${persistedReport.transitions.sources.process}, persisted ${persistedReport.transitions.sources.persisted}, mixed ${persistedReport.transitions.sources.mixed}, persisted observations ${persistedReport.transitions.sources.persistedObservations}. Hint counters: shown ${persistedReport.transitions.hint.shown}, followed ${persistedReport.transitions.hint.followed}, missed ${persistedReport.transitions.hint.missed}, expired ${persistedReport.transitions.hint.expired}, estimatedStepsSaved ${persistedReport.transitions.hint.estimatedStepsSaved}.`,
    '',
    '## Existing sets: control1-control10, hard and scale',
    '',
    'R72 changes only persistence of next-step state; it does not change tool_search or the ranking bonus. Values below match the current committed proof JSON (control.json, hard.json and scale.json) and the active failure/transition store does not drop any value.',
    '',
    '| Set | Role | Top-1 | Top-3 | MRR | Matches current | Drop |',
    '| --- | --- | --- | --- | --- | --- | --- |',
    ...controlRows.map(
      (row) =>
        `| ${row.id} | ${row.role} | ${pct(row.before.top1)} | ${pct(row.before.top3)} | ${row.before.mrr.toFixed(3)} | ${row.matchesCurrent ? 'yes' : 'NO'} | ${row.dropped ? 'YES' : 'no'} |`,
    ),
    `| hard | hard | ${pct(hardBefore.top1)} | ${pct(hardBefore.top3)} | ${hardBefore.mrr.toFixed(3)} | ${hardMatchesCurrent ? 'yes' : 'NO'} | ${hardDropped ? 'YES' : 'no'} |`,
    '',
    '| Scale | Tools | Top-1 | Top-3 | MRR | Matches current | Drop |',
    '| --- | --- | --- | --- | --- | --- | --- |',
    ...scaleRows.map(
      (row) =>
        `| x${row.multiplier} | ${row.tools} | ${pct(row.before.top1)} | ${pct(row.before.top3)} | ${row.before.mrr.toFixed(3)} | ${row.matchesCurrent ? 'yes' : 'NO'} | ${row.dropped ? 'YES' : 'no'} |`,
    ),
    '',
    `No drop and identical to current committed proof values on existing sets: **${noDropOnExisting ? 'yes' : 'no'}**. Control files and checksums were verified unchanged before the run.`,
    '',
  ]
  await writeFile(join(proofDir, 'next-step-restart.md'), lines.join('\n'))

  console.log(
    `SIM tasks=${EVAL_TASKS} processes=${PROCESSES} wrong=${baseline.wrongSteps}->${hinted.wrongSteps} tokens=${baselineTotalTokens}->${hintedTotalTokens} saved=${tokensSaved} (${pct(tokensSaved / Math.max(1, baselineTotalTokens))}) hints=${hinted.hintShown} followed=${hinted.hintFollowed} misleading=${hinted.hintMisleading} misleadingRate=${pct(misleadingRate)}`,
  )
  console.log(
    `noDropOnExisting=${noDropOnExisting} storeBytes=${savedBytes} finalSources=${JSON.stringify(hinted.finalReport?.transitions.sources)} persistedSources=${JSON.stringify(persistedReport.transitions.sources)} hintStats=${JSON.stringify(persistedReport.transitions.hint)}`,
  )
  if (!noDropOnExisting) process.exitCode = 1
  if (hinted.wrongSteps >= baseline.wrongSteps) process.exitCode = 1
  if (tokensSaved <= 0) process.exitCode = 1
  if (misleadingRate > 0.1) {
    console.error('misleading hints exceed 10%')
    process.exitCode = 1
  }
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
