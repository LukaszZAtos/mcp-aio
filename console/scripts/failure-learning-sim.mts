#!/usr/bin/env tsx
/**
 * R69 proof: learning from failed tool calls.
 *
 * Simulates 200 tasks with one injected mistake each: 50 unknown tool names
 * (typos), 50 missing required fields, 50 wrong field names and 50 wrong value
 * types. Every task is run without correction hints (baseline) and with the R69
 * hints (nearest tool name, `Try: field: type.`). The same seeded guess model is
 * used when no helpful hint exists. Also checks 40 no-tool requests for false
 * tool-name suggestions, and verifies control1-control10, hard and scale match
 * the R63 proof (no ranking change).
 *
 * Run from console/:
 *   npx tsx scripts/failure-learning-sim.mts
 */
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { UsageLearningStore, type FailureKind, type UsageLearningSettings } from '../agent-env-mcp-server/src/store/usage-learning.js'
import { estimateTokens } from '../agent-env-mcp-server/src/lib/token-count.js'
import { nearestFieldName, nearestToolNames } from '../agent-env-mcp-server/src/lib/tool-name-match.js'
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
const nextStepProofPath = join(proofDir, 'next-step.json')

const TASKS_PER_KIND = 50
const TOTAL_TASKS = TASKS_PER_KIND * 4
const NO_TOOL_REQUESTS = [
  'what is the weather in Paris tomorrow',
  'book a table for two at an Italian restaurant',
  'order a pepperoni pizza with extra cheese',
  'play my favorite jazz playlist',
  'set an alarm for seven in the morning',
  'translate this sentence into Spanish',
  'give me driving directions to the airport',
  'open my calendar for next Monday',
  'send a text message to my mother',
  'find a quick recipe for dinner tonight',
  'what time does the pharmacy close today',
  'buy two tickets for the cinema on Friday',
  'call the plumber about the kitchen sink',
  'remind me to water the plants',
  'how many calories are in an avocado',
  'recommend a good movie for the weekend',
  'check the traffic on my commute home',
  'reschedule my dentist appointment',
  'convert fifty euros into Japanese yen',
  'find lyrics for that song on the radio',
  'what is the capital of Australia',
  'make a grocery list for breakfast',
  'turn down the living room lights',
  'how tall is the Eiffel Tower',
  'reply to the message from my sister',
  'book a hotel room near the beach',
  'add milk and eggs to my shopping cart',
  'what is the score of the football match',
  'tell me a joke about programmers',
  'set the thermostat to twenty one degrees',
  'find a babysitter for Saturday evening',
  'cancel my gym membership',
  'order a taxi to the train station',
  'what is the exchange rate for dollars',
  'plan a weekend trip to the mountains',
  'check if the bakery is open now',
  'wash the car and vacuum the seats',
  'how do I cook brown rice',
  'play the latest news podcast',
  'where can I park near the stadium',
]

// Token and step-time model. Success and search tokens follow R63/R54 proof:
// 120 tokens for a successful tool step and 478 tokens for a tool_search result.
const SUCCESS_TOKENS = 120
const SEARCH_TOKENS = 478
const SUCCESS_STEP_MS = 180
const FAILED_STEP_MS = 420
const SEARCH_STEP_MS = 560

interface RawTool {
  name: string
  inputSchema?: {
    properties?: Record<string, { type?: string | string[]; enum?: unknown[] }>
    required?: string[]
  }
}

interface SimTask {
  id: number
  kind: FailureKind
  mistake: 'tool_typo' | 'missing_field' | 'wrong_field_name' | 'wrong_type'
  targetTool: string
  attemptedTool: string
  attemptedField: string | null
  expectedField: string | null
  expectedType: string | null
  hintKind: 'helpful' | 'misleading' | 'missed'
  hintText: string
  hintTarget: string | null
}

interface RunStats {
  failedCalls: number
  failedTokens: number
  hintTokens: number
  successTokens: number
  searchTokens: number
  successfulSteps: number
  searchSteps: number
  totalTokens: number
  totalTimeMs: number
  failuresByKind: Record<FailureKind, number>
}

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

function baseSettings(): UsageLearningSettings {
  return {
    enabled: true,
    ranking: true,
    rankingWeight: 4,
    decayHalfLifeMs: 7 * 24 * 3600_000,
    ttlMs: 30 * 24 * 3600_000,
    maxBytes: 262_144,
    pinLimit: 5,
    hints: true,
    hintMinObservations: 5,
    hintLeadRatio: 1.5,
    taskGapMs: 5 * 60_000,
  }
}

function typeName(prop: { type?: string | string[] } | undefined): string {
  const raw = prop?.type
  if (Array.isArray(raw)) return raw.find((item) => item !== 'null') ?? 'value'
  return raw && typeof raw === 'string' ? raw : 'value'
}

function primitiveField(tool: RawTool): { field: string; type: string } | null {
  const required = tool.inputSchema?.required ?? []
  const properties = tool.inputSchema?.properties ?? {}
  for (const field of required) {
    const prop = properties[field]
    const type = typeName(prop)
    if (type === 'string' || type === 'number' || type === 'boolean') return { field, type }
  }
  return null
}

function anyRequiredField(tool: RawTool): { field: string; type: string } | null {
  const required = tool.inputSchema?.required ?? []
  const properties = tool.inputSchema?.properties ?? {}
  for (const field of required) {
    if (properties[field]) return { field, type: typeName(properties[field]) }
  }
  return null
}

function makeNameTypo(name: string, names: Set<string>, random: () => number): string {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    const position = Math.floor(random() * name.length)
    const operation = Math.floor(random() * 3)
    let typo = name
    if (operation === 0 && name.length > 4) {
      typo = `${name.slice(0, position)}${name.slice(position + 1)}`
    } else if (operation === 1 && position < name.length - 1) {
      typo = `${name.slice(0, position)}${name[position + 1]}${name[position]}${name.slice(position + 2)}`
    } else {
      const alphabet = 'abcdefghijklmnopqrstuvwxyz_'
      let replacement = alphabet[Math.floor(random() * alphabet.length)]!
      if (replacement === name[position]) replacement = alphabet[(alphabet.indexOf(replacement) + 1) % alphabet.length]!
      typo = `${name.slice(0, position)}${replacement}${name.slice(position + 1)}`
    }
    if (typo !== name && typo.length >= 4 && !names.has(typo)) return typo
  }
  return `${name}_x`
}

function makeFieldTypo(field: string, fields: string[], random: () => number): string {
  const set = new Set(fields)
  for (let attempt = 0; attempt < 100; attempt += 1) {
    const position = Math.floor(random() * field.length)
    const operation = Math.floor(random() * 3)
    let typo = field
    if (operation === 0 && field.length > 2) {
      typo = `${field.slice(0, position)}${field.slice(position + 1)}`
    } else if (operation === 1 && position < field.length - 1) {
      typo = `${field.slice(0, position)}${field[position + 1]}${field[position]}${field.slice(position + 2)}`
    } else {
      const alphabet = 'abcdefghijklmnopqrstuvwxyz'
      let replacement = alphabet[Math.floor(random() * alphabet.length)]!
      if (replacement === field[position]) replacement = alphabet[(alphabet.indexOf(replacement) + 1) % alphabet.length]!
      typo = `${field.slice(0, position)}${replacement}${field.slice(position + 1)}`
    }
    if (typo !== field && typo.length >= 2 && !set.has(typo)) return typo
  }
  return `${field}_x`
}

function hintSentenceForTool(candidates: string[]): string {
  return candidates.length
    ? `Use tool_search to find the exact name. The closest allowed tools are: ${candidates.join(', ')}. Check the profile and the Token Policy Ceiling if the tool exists but is blocked.`
    : 'Use tool_search to list the tools allowed for the current session and token. Check the profile and the Token Policy Ceiling if the tool exists but is blocked.'
}

function buildTasks(tools: RawTool[], random: () => number): { tasks: SimTask[]; noToolHints: number; noToolChecked: number } {
  const names = tools.map((tool) => tool.name)
  const nameSet = new Set(names)
  const tasks: SimTask[] = []
  let id = 0

  const pickTool = (eligible: RawTool[]): RawTool => eligible[Math.floor(random() * eligible.length)]!

  // 50 unknown tool names: one realistic typo each.
  const typoTools = tools.filter((tool) => tool.name.length >= 6)
  for (let i = 0; i < TASKS_PER_KIND; i += 1) {
    const tool = pickTool(typoTools)
    const typo = makeNameTypo(tool.name, nameSet, random)
    const candidates = nearestToolNames(typo, names, 2)
    const helpful = candidates.includes(tool.name)
    const hintKind = helpful ? 'helpful' : candidates.length > 0 ? 'misleading' : 'missed'
    tasks.push({
      id: id++,
      kind: 'unknown_tool',
      mistake: 'tool_typo',
      targetTool: tool.name,
      attemptedTool: typo,
      attemptedField: null,
      expectedField: null,
      expectedType: null,
      hintKind,
      hintText: hintSentenceForTool(candidates),
      hintTarget: candidates[0] ?? null,
    })
  }

  // 50 missing required fields.
  const requiredTools = tools.filter((tool) => anyRequiredField(tool) !== null)
  for (let i = 0; i < TASKS_PER_KIND; i += 1) {
    const tool = pickTool(requiredTools)
    const required = anyRequiredField(tool)!
    const hintText = `Try: ${required.field}: ${required.type}.`
    tasks.push({
      id: id++,
      kind: 'missing_field',
      mistake: 'missing_field',
      targetTool: tool.name,
      attemptedTool: tool.name,
      attemptedField: null,
      expectedField: required.field,
      expectedType: required.type,
      hintKind: 'helpful',
      hintText,
      hintTarget: required.field,
    })
  }

  // 50 wrong field names: one close typo replaces a required field.
  const wrongFieldTools = tools.filter((tool) => anyRequiredField(tool) !== null)
  for (let i = 0; i < TASKS_PER_KIND; i += 1) {
    const tool = pickTool(wrongFieldTools)
    const fields = Object.keys(tool.inputSchema?.properties ?? {})
    const required = anyRequiredField(tool)!
    const typo = makeFieldTypo(required.field, fields, random)
    const suggestion = nearestFieldName(typo, fields)
    const hintKind = suggestion === required.field ? 'helpful' : suggestion ? 'misleading' : 'missed'
    const hintText = suggestion ? `Try: ${suggestion}: ${typeName(tool.inputSchema?.properties?.[suggestion])}.` : ''
    tasks.push({
      id: id++,
      kind: 'missing_field',
      mistake: 'wrong_field_name',
      targetTool: tool.name,
      attemptedTool: tool.name,
      attemptedField: typo,
      expectedField: required.field,
      expectedType: required.type,
      hintKind,
      hintText,
      hintTarget: suggestion,
    })
  }

  // 50 wrong types: a required primitive field gets a value of another type.
  const typeTools = tools.filter((tool) => primitiveField(tool) !== null)
  for (let i = 0; i < TASKS_PER_KIND; i += 1) {
    const tool = pickTool(typeTools)
    const field = primitiveField(tool)!
    const hintText = `Try: ${field.field}: ${field.type}.`
    tasks.push({
      id: id++,
      kind: 'wrong_type',
      mistake: 'wrong_type',
      targetTool: tool.name,
      attemptedTool: tool.name,
      attemptedField: field.field,
      expectedField: field.field,
      expectedType: field.type,
      hintKind: 'helpful',
      hintText,
      hintTarget: field.field,
    })
  }

  // Separate false-positive check: consumer no-tool requests must not get a
  // close tool name suggestion.
  let noToolHints = 0
  for (const request of NO_TOOL_REQUESTS) {
    const candidates = nearestToolNames(request, names, 2)
    if (candidates.length > 0) noToolHints += 1
  }
  return { tasks, noToolHints, noToolChecked: NO_TOOL_REQUESTS.length }
}

function runSimulation(store: UsageLearningStore, tasks: SimTask[], guesses: boolean[], useHints: boolean): RunStats {
  const stats: RunStats = {
    failedCalls: 0,
    failedTokens: 0,
    hintTokens: 0,
    successTokens: 0,
    searchTokens: 0,
    successfulSteps: 0,
    searchSteps: 0,
    totalTokens: 0,
    totalTimeMs: 0,
    failuresByKind: { unknown_tool: 0, invalid_arguments: 0, missing_field: 0, wrong_type: 0 },
  }
  const baseError = {
    ok: false,
    code: 'INVALID_ARGUMENTS',
    message: 'Invalid arguments for tool "memory_get": key: Invalid input: expected string, received undefined',
    hint: 'Fix these fields: key. Required and missing: key. Check the field type and the allowed values in the message above. Every field is described in the tool schema (tools/list).',
  }
  const baseErrorTokens = estimateTokens(JSON.stringify(baseError))
  let now = Date.parse('2026-12-16T12:00:00.000Z')

  const recordFailure = (task: SimTask, hinted: boolean, tool = task.attemptedTool): void => {
    stats.failedCalls += 1
    stats.failedTokens += baseErrorTokens
    stats.totalTimeMs += FAILED_STEP_MS
    stats.failuresByKind[task.kind] += 1
    now += 1000
    store.recordFailure({ kind: task.kind, tool, hinted, now })
  }
  const recordSuccess = (): void => {
    stats.successfulSteps += 1
    stats.successTokens += SUCCESS_TOKENS
    stats.totalTimeMs += SUCCESS_STEP_MS
    now += 1000
  }
  const recordSearch = (): void => {
    stats.searchSteps += 1
    stats.searchTokens += SEARCH_TOKENS
    stats.totalTimeMs += SEARCH_STEP_MS
    now += 1000
  }

  for (let index = 0; index < tasks.length; index += 1) {
    const task = tasks[index]!
    const shown = useHints && task.hintKind !== 'missed'
    if (shown) stats.hintTokens += estimateTokens(task.hintText)
    recordFailure(task, shown)
    if (useHints && task.hintKind === 'helpful') {
      recordSuccess()
      continue
    }
    if (useHints && task.hintKind === 'misleading') {
      // Follow the wrong suggestion: one more failed call, then recovery.
      recordFailure(task, false, task.hintTarget ?? task.targetTool)
      recordSearch()
      recordSuccess()
      continue
    }
    // Baseline or no hint: the agent guesses. Same seeded guess for both runs.
    if (guesses[index]) {
      recordSuccess()
    } else {
      recordFailure(task, false)
      recordSearch()
      recordSuccess()
    }
  }
  stats.totalTokens = stats.failedTokens + stats.hintTokens + stats.successTokens + stats.searchTokens
  return stats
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
  return (file.queries ?? []).map((query) => ({
    query: query.query,
    expected: query.expected ?? [],
    alternatives: query.alternatives ?? [],
    kind: query.kind,
  }))
}

async function main(): Promise<void> {
  const entries = await loadSnapshotCatalog(snapshotPath)
  const rawSnapshot = JSON.parse(await readFile(snapshotPath, 'utf8')) as {
    profiles?: Record<string, { tools?: RawTool[] }>
  }
  const tools = rawSnapshot.profiles?.full?.tools ?? []
  if (tools.length === 0) throw new Error('snapshot catalog is empty')
  const random = seededRandom(20261216)
  const { tasks, noToolHints, noToolChecked } = buildTasks(tools, random)
  const guesses = tasks.map(() => random() < 0.5)

  const tempHome = await mkdtemp(join(tmpdir(), 'failure-learning-sim-'))
  const baselineStore = new UsageLearningStore(join(tempHome, 'baseline.json'), baseSettings())
  const hintedStore = new UsageLearningStore(join(tempHome, 'hinted.json'), baseSettings())
  await baselineStore.init()
  await hintedStore.init()
  const baseline = runSimulation(baselineStore, tasks, guesses, false)
  const hinted = runSimulation(hintedStore, tasks, guesses, true)
  await hintedStore.flush()
  const savedRaw = await readFile(join(tempHome, 'hinted.json'), 'utf8')
  const savedBytes = Buffer.byteLength(savedRaw, 'utf8')
  const failureReport = hintedStore.report({ limit: 10, catalogTools: tools.map((tool) => tool.name) }).failures

  // Ranking check: the failure store must not change search results. Compare
  // control1-control10, hard and scale with the R63 proof values.
  const r63Proof = JSON.parse(await readFile(nextStepProofPath, 'utf8')) as {
    controlSets: Array<{ id: string; before: { top1: number; top3: number; mrr: number } }>
    hard: { before: { top1: number; top3: number; mrr: number } }
    scale: { rows: Array<{ multiplier: number; before: { top1: number; top3: number; mrr: number } }> }
  }
  const config = JSON.parse(await readFile(configPath, 'utf8')) as {
    controlSets: Array<{ id: string; label: string; file: string; role?: ControlSetRole; sha256?: string }>
  }
  const learnedProvider = hintedStore.rankingProvider({ pin: true })
  const controlRows: Array<{
    id: string
    role: ControlSetRole
    before: { top1: number; top3: number; mrr: number }
    after: { top1: number; top3: number; mrr: number }
    dropped: boolean
    matchesR63: boolean
  }> = []
  for (const setDef of config.controlSets) {
    const path = join(consoleRoot, setDef.file)
    const sha = await verifyControlFileChecksum(path, setDef.sha256)
    if (setDef.sha256 && sha !== setDef.sha256) throw new Error(`checksum mismatch for ${setDef.id}`)
    const file = await loadControlQueries(path) as ControlQueryFile
    const before = evaluateQueries(entries, file.queries, null)
    const after = evaluateQueries(entries, file.queries, learnedProvider)
    const r63 = r63Proof.controlSets.find((row) => row.id === setDef.id)?.before
    controlRows.push({
      id: setDef.id,
      role: setDef.role ?? 'tuning',
      before,
      after,
      dropped: after.top1 < before.top1 || after.top3 < before.top3 || after.mrr < before.mrr,
      matchesR63: Boolean(r63 && r63.top1 === before.top1 && r63.top3 === before.top3 && r63.mrr === before.mrr),
    })
  }
  const hardFile = await loadHardQueries(hardQueriesPath)
  const hard = hardQueries(hardFile)
  const hardBefore = evaluateQueries(entries, hard, null)
  const hardAfter = evaluateQueries(entries, hard, learnedProvider)
  const hardDropped =
    hardAfter.top1 < hardBefore.top1 || hardAfter.top3 < hardBefore.top3 || hardAfter.mrr < hardBefore.mrr
  const hardMatchesR63 =
    r63Proof.hard.before.top1 === hardBefore.top1 &&
    r63Proof.hard.before.top3 === hardBefore.top3 &&
    r63Proof.hard.before.mrr === hardBefore.mrr
  const benchFile = JSON.parse(await readFile(benchQueriesPath, 'utf8')) as {
    queries: Array<{ id: string; query: string; expected: string[] }>
  }
  const scaleQueries: ScaleQuery[] = benchFile.queries.map((query) => ({
    id: query.id,
    query: query.query,
    expected: query.expected,
  }))
  const scaleRows: Array<{
    multiplier: number
    tools: number
    before: { top1: number; top3: number; mrr: number }
    after: { top1: number; top3: number; mrr: number }
    dropped: boolean
    matchesR63: boolean
  }> = []
  for (const multiplier of [1, 3, 5]) {
    const catalog = buildScaledCatalog(entries, multiplier)
    const before = evaluateQueries(catalog, scaleQueries, null)
    const after = evaluateQueries(catalog, scaleQueries, learnedProvider)
    const r63 = r63Proof.scale.rows.find((row) => row.multiplier === multiplier)?.before
    scaleRows.push({
      multiplier,
      tools: catalog.length,
      before,
      after,
      dropped: after.top1 < before.top1 || after.top3 < before.top3 || after.mrr < before.mrr,
      matchesR63: Boolean(r63 && r63.top1 === before.top1 && r63.top3 === before.top3 && r63.mrr === before.mrr),
    })
  }
  const noDropOnExisting =
    controlRows.every((row) => !row.dropped && row.matchesR63) && !hardDropped && hardMatchesR63 && scaleRows.every((row) => !row.dropped && row.matchesR63)
  await rm(tempHome, { recursive: true, force: true })

  const helpful = tasks.filter((task) => task.hintKind === 'helpful').length
  const misleading = tasks.filter((task) => task.hintKind === 'misleading').length
  const missed = tasks.filter((task) => task.hintKind === 'missed').length
  const shown = helpful + misleading
  const misleadingRate = shown > 0 ? round(misleading / shown) : 0
  const allMisleading = misleading + noToolHints
  const allShown = shown + noToolHints
  const allMisleadingRate = allShown > 0 ? round(allMisleading / allShown) : 0
  const failedSaved = baseline.failedCalls - hinted.failedCalls
  const tokensSaved = baseline.totalTokens - hinted.totalTokens
  const tokensSavedPct = round(tokensSaved / Math.max(1, baseline.totalTokens))
  const timeSavedMs = baseline.totalTimeMs - hinted.totalTimeMs
  const timeSavedPct = round(timeSavedMs / Math.max(1, baseline.totalTimeMs))
  const avgTaskMsBefore = Math.round(baseline.totalTimeMs / TOTAL_TASKS)
  const avgTaskMsAfter = Math.round(hinted.totalTimeMs / TOTAL_TASKS)
  const byKindRows = (['tool_typo', 'missing_field', 'wrong_field_name', 'wrong_type'] as const).map((mistake) => {
    const rows = tasks.filter((task) => task.mistake === mistake)
    return {
      mistake,
      kind: rows[0]?.kind ?? mistake,
      tasks: rows.length,
      helpful: rows.filter((task) => task.hintKind === 'helpful').length,
      misleading: rows.filter((task) => task.hintKind === 'misleading').length,
      missed: rows.filter((task) => task.hintKind === 'missed').length,
    }
  })

  const result = {
    generatedAt: new Date().toISOString(),
    definition: {
      tasks: TOTAL_TASKS,
      tasksPerKind: TASKS_PER_KIND,
      mistakeTypes: ['unknown_tool (typo)', 'missing_field', 'wrong_field_name (becomes missing_field)', 'wrong_type'],
      hints: 'R69: up to 2 close catalog names (edit distance) or one Try: field: type. sentence',
      guessCorrectRateWhenNoHelpfulHint: 0.5,
      tokenModel: {
        errorStepTokens: estimateTokens(
          JSON.stringify({
            ok: false,
            code: 'INVALID_ARGUMENTS',
            message: 'Invalid arguments for tool "memory_get": key: Invalid input: expected string, received undefined',
            hint: 'Fix these fields: key. Required and missing: key. Check the field type and the allowed values in the message above. Every field is described in the tool schema (tools/list).',
          }),
        ),
        hintTokens: 'measured per hint with the same token estimator',
        successStepTokens: SUCCESS_TOKENS,
        searchStepTokens: SEARCH_TOKENS,
      },
      timeModelMs: {
        failedStep: FAILED_STEP_MS,
        successStep: SUCCESS_STEP_MS,
        searchStep: SEARCH_STEP_MS,
      },
      misleadingRule: 'if misleading hints are more than 10% of shown hints, tighten the name matching threshold',
      noToolRequests: NO_TOOL_REQUESTS,
    },
    comparison: {
      failedCalls: { before: baseline.failedCalls, after: hinted.failedCalls, removed: failedSaved },
      tokens: {
        before: baseline.totalTokens,
        after: hinted.totalTokens,
        saved: tokensSaved,
        savedPct: tokensSavedPct,
        breakdownBefore: {
          failed: baseline.failedTokens,
          hints: baseline.hintTokens,
          success: baseline.successTokens,
          search: baseline.searchTokens,
        },
        breakdownAfter: {
          failed: hinted.failedTokens,
          hints: hinted.hintTokens,
          success: hinted.successTokens,
          search: hinted.searchTokens,
        },
      },
      timeMs: {
        before: baseline.totalTimeMs,
        after: hinted.totalTimeMs,
        saved: timeSavedMs,
        savedPct: timeSavedPct,
        avgTaskBefore: avgTaskMsBefore,
        avgTaskAfter: avgTaskMsAfter,
      },
      hints: {
        total: TOTAL_TASKS,
        shown,
        helpful,
        misleading,
        missed,
        helpfulRate: shown > 0 ? round(helpful / shown) : 0,
        misleadingRate,
        noToolChecked,
        noToolFalseHints: noToolHints,
        allMisleadingRate,
        thresholdOk: allMisleadingRate <= 0.1,
      },
      byKind: byKindRows,
      failuresByKindBefore: baseline.failuresByKind,
      failuresByKindAfter: hinted.failuresByKind,
      initialTasks: TOTAL_TASKS,
    },
    report: { failures: failureReport, fileBytes: savedBytes, maxBytes: 262_144 },
    controlSets: controlRows,
    hard: { before: hardBefore, after: hardAfter, dropped: hardDropped, matchesR63: hardMatchesR63 },
    scale: { rows: scaleRows, dropped: scaleRows.some((row) => row.dropped) },
    noDropOnExisting,
  }
  await writeFile(join(proofDir, 'failure-learning.json'), `${JSON.stringify(result, null, 2)}\n`)

  const lines = [
    '# R69 failure-learning proof',
    '',
    `Generated: ${result.generatedAt}`,
    '',
    'The simulation runs 200 tasks in a temporary `AGENT_ENV_HOME`: 50 unknown tool-name typos, 50 missing required fields, 50 wrong field names (a close typo that leaves a required field missing) and 50 wrong value types. Each task is run once without R69 correction hints and once with them. The same seeded guess model (50% correct when no helpful hint exists) is used in both runs. Nothing reads user data or touches the network.',
    '',
    '## Hints and the 10% misleading rule',
    '',
    'An unknown tool name gets up to 2 close catalog names by edit distance; an unrelated far name gets none. A missing or wrong field gets one sentence `Try: field: type.` when the field (or a close schema field) exists. A hint is misleading when it points to a different tool or a different field than intended. The simulation includes 40 consumer no-tool requests to check that no tool name is suggested for them.',
    '',
    `Hints shown: ${shown} of ${TOTAL_TASKS} tasks. Helpful: ${helpful} (${pct(shown ? helpful / shown : 0)}), misleading: ${misleading} (${pct(misleadingRate)} of shown), missed: ${missed}. No-tool requests checked: ${noToolChecked}, false tool-name suggestions: ${noToolHints}. Misleading share including no-tool: ${pct(allMisleadingRate)} (rule: at most 10%: ${allMisleadingRate <= 0.1 ? 'pass' : 'FAIL'}).`,
    '',
    '| Mistake | Tasks | Helpful | Misleading | Missed |',
    '| --- | --- | --- | --- | --- |',
    ...byKindRows.map((row) => `| ${row.mistake} | ${row.tasks} | ${row.helpful} | ${row.misleading} | ${row.missed} |`),
    '',
    '## Failed calls, tokens and step time',
    '',
    '| Metric | Without hints | With hints | Difference |',
    '| --- | --- | --- | --- |',
    `| Failed calls (initial 200 included) | ${baseline.failedCalls} | ${hinted.failedCalls} | ${-failedSaved} |`,
    `| Failed-step tokens | ${baseline.failedTokens} | ${hinted.failedTokens} | ${hinted.failedTokens - baseline.failedTokens} |`,
    `| Hint overhead tokens | ${baseline.hintTokens} | ${hinted.hintTokens} | +${hinted.hintTokens - baseline.hintTokens} |`,
    `| Total task tokens | ${baseline.totalTokens} | ${hinted.totalTokens} | ${-tokensSaved} |`,
    `| Total task time (model, ms) | ${baseline.totalTimeMs} | ${hinted.totalTimeMs} | ${-timeSavedMs} |`,
    `| Average task time (model, ms) | ${avgTaskMsBefore} | ${avgTaskMsAfter} | ${-Math.round(timeSavedMs / TOTAL_TASKS)} |`,
    '',
    `Failed calls fall by ${failedSaved} (${pct(baseline.failedCalls ? failedSaved / baseline.failedCalls : 0)}). Total tokens fall by ${tokensSaved} (${pct(tokensSavedPct)}). Model step time falls by ${timeSavedMs} ms (${pct(timeSavedPct)}), average ${avgTaskMsBefore} ms -> ${avgTaskMsAfter} ms per task. Token and time constants: successful step ${SUCCESS_TOKENS} tokens / ${SUCCESS_STEP_MS} ms, search recovery ${SEARCH_TOKENS} tokens / ${SEARCH_STEP_MS} ms, failed step ${estimateTokens(JSON.stringify({ ok: false, code: 'INVALID_ARGUMENTS', message: 'Invalid arguments for tool "memory_get": key: Invalid input: expected string, received undefined', hint: 'Fix these fields: key. Required and missing: key. Check the field type and the allowed values in the message above. Every field is described in the tool schema (tools/list).' }))} tokens / ${FAILED_STEP_MS} ms. Hint tokens are measured per hint with the same estimator.`,
    '',
    '## Failure counters in usage-learning.json',
    '',
    `Store bytes: ${savedBytes} of 262144. Failures recorded by the hint run: total ${failureReport.total}, in TTL ${failureReport.inTtl}, with hint ${failureReport.withHint}. By kind: unknown_tool ${failureReport.byKind.unknown_tool}, missing_field ${failureReport.byKind.missing_field}, wrong_type ${failureReport.byKind.wrong_type}, invalid_arguments ${failureReport.byKind.invalid_arguments}. Top pair: ${failureReport.example ? `${failureReport.example.kind} on ${failureReport.example.tool} (${failureReport.example.count})` : 'none'}.`,
    '',
    `Example description: ${failureReport.example?.description ?? 'none'}`,
    '',
    '## Existing sets: control1-control10, hard and scale',
    '',
    'The R69 code records failure counters only; it does not change `tool_search` or the ranking bonus. The table below compares the measured baseline values with the R63 proof JSON and checks that the failure store active during the run does not drop any value.',
    '',
    '| Set | Role | Top-1 | Top-3 | MRR | Matches R63 | Drop |',
    '| --- | --- | --- | --- | --- | --- | --- |',
    ...controlRows.map(
      (row) =>
        `| ${row.id} | ${row.role} | ${pct(row.before.top1)} | ${pct(row.before.top3)} | ${row.before.mrr.toFixed(3)} | ${row.matchesR63 ? 'yes' : 'NO'} | ${row.dropped ? 'YES' : 'no'} |`,
    ),
    `| hard | hard | ${pct(hardBefore.top1)} | ${pct(hardBefore.top3)} | ${hardBefore.mrr.toFixed(3)} | ${hardMatchesR63 ? 'yes' : 'NO'} | ${hardDropped ? 'YES' : 'no'} |`,
    '',
    '| Scale | Tools | Top-1 | Top-3 | MRR | Matches R63 | Drop |',
    '| --- | --- | --- | --- | --- | --- | --- |',
    ...scaleRows.map(
      (row) =>
        `| x${row.multiplier} | ${row.tools} | ${pct(row.before.top1)} | ${pct(row.before.top3)} | ${row.before.mrr.toFixed(3)} | ${row.matchesR63 ? 'yes' : 'NO'} | ${row.dropped ? 'YES' : 'no'} |`,
    ),
    '',
    `No drop and identical to R63 on existing sets: **${noDropOnExisting ? 'yes' : 'no'}**. Control files and checksums were verified unchanged before the run.`,
    '',
  ]
  await writeFile(join(proofDir, 'failure-learning.md'), lines.join('\n'))

  console.log(
    `SIM tasks=${TOTAL_TASKS} failed=${baseline.failedCalls}->${hinted.failedCalls} tokens=${baseline.totalTokens}->${hinted.totalTokens} saved=${tokensSaved} (${pct(tokensSavedPct)}) timeMs=${baseline.totalTimeMs}->${hinted.totalTimeMs} savedMs=${timeSavedMs} hints=${shown} helpful=${helpful} misleading=${misleading} missed=${missed} misleadingRate=${pct(misleadingRate)} noToolFalse=${noToolHints}`,
  )
  console.log(`noDropOnExisting=${noDropOnExisting} storeBytes=${savedBytes}`)
  if (!noDropOnExisting) process.exitCode = 1
  if (hinted.failedCalls >= baseline.failedCalls) process.exitCode = 1
  if (tokensSaved <= 0) process.exitCode = 1
  if (allMisleadingRate > 0.1) {
    console.error('misleading hints exceed 10%; tighten the name matching threshold')
    process.exitCode = 1
  }
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
