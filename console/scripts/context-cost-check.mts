/**
 * R282 (T74): executable recomputation of every USD number in
 * `console/docs/context-cost-model.md`.
 *
 * Internal check only. It is not an MCP tool and must never be added to the
 * 391-tool catalogue. It recomputes the T55 schema re-pricing, the R14
 * multi-step task view and the carried-history examples from the stated token
 * counts, prices and 1.25x / 0.10x cache multipliers.
 *
 * R290 (T79): `--live` starts the console app in-process on a local port with a
 * temporary home, reads `tools/list` twice per profile in one instance and
 * once after a fresh restart for all 7 profiles, checks byte stability, counts
 * the cached prefix tokens (JSON.stringify({tools})), compares them with the
 * README profile table and the `tool-discovery.md` estimate, and compares the
 * ordered prefix hash with `scripts/context-cost-prefix-hashes.json`.
 *
 * Run from console/:
 *   npx tsx scripts/context-cost-check.mts            # print every figure
 *   npx tsx scripts/context-cost-check.mts --check    # exit 1 if any figure is off by more than a cent
 *   npx tsx scripts/context-cost-check.mts --live     # live prefix stability and token check
 *   npx tsx scripts/context-cost-check.mts --live --write-hashes  # update expected hashes after a real release
 */
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

import { config } from '../agent-env-mcp-server/src/config.js'
import type { Config } from '../agent-env-mcp-server/src/config.js'
import type { UpstreamStoreOptions } from '../agent-env-mcp-server/src/federation/store.js'
import { measureTokens } from '../agent-env-mcp-server/src/lib/token-count.js'

export const INPUT_PER_M = 2.0
export const OUTPUT_PER_M = 8.0
export const WRITE_MULT = 1.25
export const READ_MULT = 0.10
export const WRITE_PER_M = INPUT_PER_M * WRITE_MULT
export const READ_PER_M = INPUT_PER_M * READ_MULT

interface TasksReport {
  schema?: Record<string, { tokens?: unknown }>
  tasks?: Array<{ profiles?: Record<string, { inputTokens?: unknown; outputTokens?: unknown; modelCalls?: unknown }> }>
}

/*
 * R577: derive the measured constants from the committed task-cost report
 * (tasks.json, refreshed by eval:task-cost) instead of hard-coding a stale run.
 * A schema or task-cost refresh now updates the USD model with it, and
 * context-cost-ci still compares the schema constants with live tools/list.
 */
const tasksReport = JSON.parse(
  readFileSync(new URL('../docs/proof-agent-ux/tasks.json', import.meta.url), 'utf8'),
) as TasksReport

function measuredSchemaTokens(profile: 'gateway' | 'coding' | 'full'): number {
  const value = tasksReport.schema?.[profile]?.tokens
  if (typeof value !== 'number' || !Number.isInteger(value) || value <= 0) {
    throw new Error(`tasks.json schema.${profile}.tokens is missing or invalid; run eval:task-cost`)
  }
  return value
}

function measuredTasks(profile: 'gateway' | 'coding' | 'full', schema: number) {
  const rows = tasksReport.tasks ?? []
  if (rows.length !== 5) throw new Error(`tasks.json must carry 5 measured tasks; run eval:task-cost`)
  const input: number[] = []
  const output: number[] = []
  const calls: number[] = []
  for (const row of rows) {
    const entry = row.profiles?.[profile]
    if (
      typeof entry?.inputTokens !== 'number' || !Number.isFinite(entry.inputTokens) || entry.inputTokens <= 0 ||
      typeof entry.outputTokens !== 'number' || !Number.isFinite(entry.outputTokens) || entry.outputTokens < 0 ||
      typeof entry.modelCalls !== 'number' || !Number.isInteger(entry.modelCalls) || entry.modelCalls <= 0
    ) {
      throw new Error(`tasks.json is missing measured ${profile} task tokens; run eval:task-cost`)
    }
    input.push(entry.inputTokens)
    output.push(entry.outputTokens)
    calls.push(entry.modelCalls)
  }
  return { input, output, calls, schema }
}

export const T55_FULL_SCHEMA = measuredSchemaTokens('full')
export const T55_GATEWAY_SCHEMA = measuredSchemaTokens('gateway')
export const R14_CODING_SCHEMA = measuredSchemaTokens('coding')

export const R14_TASKS = {
  gateway: measuredTasks('gateway', T55_GATEWAY_SCHEMA),
  coding: measuredTasks('coding', R14_CODING_SCHEMA),
  full: measuredTasks('full', T55_FULL_SCHEMA),
}

export interface CostFigure {
  name: string
  value: number
}

const schemaPer1000 = (schema: number, factor: number): number =>
  (schema * factor * INPUT_PER_M * 1_000) / 1_000_000

const cachedFactor = (calls: number): number =>
  WRITE_MULT + READ_MULT * (calls - 1)

export function recomputeContextCost(): CostFigure[] {
  const figures: CostFigure[] = []
  const add = (name: string, value: number): void => {
    figures.push({ name, value })
  }

  // Assumed prices (USD per 1M tokens).
  add('input price', INPUT_PER_M)
  add('output price', OUTPUT_PER_M)
  add('cache write price', WRITE_PER_M)
  add('cache read price', READ_PER_M)

  // Section 2: T55 schema re-priced per 1,000 sessions.
  add('T55 linear full', schemaPer1000(T55_FULL_SCHEMA, 1))
  add('T55 linear gateway', schemaPer1000(T55_GATEWAY_SCHEMA, 1))
  add('write once full', schemaPer1000(T55_FULL_SCHEMA, WRITE_MULT))
  add('write once gateway', schemaPer1000(T55_GATEWAY_SCHEMA, WRITE_MULT))
  for (const calls of [10, 20, 50]) {
    const factor = cachedFactor(calls)
    add(`cached N=${calls} full`, schemaPer1000(T55_FULL_SCHEMA, factor))
    add(`cached N=${calls} gateway`, schemaPer1000(T55_GATEWAY_SCHEMA, factor))
    add(`linear N=${calls} full`, schemaPer1000(T55_FULL_SCHEMA, calls))
    add(`linear N=${calls} gateway`, schemaPer1000(T55_GATEWAY_SCHEMA, calls))
  }
  add('no cache hit N=10 full', schemaPer1000(T55_FULL_SCHEMA, 10 * WRITE_MULT))
  add('no cache hit N=10 gateway', schemaPer1000(T55_GATEWAY_SCHEMA, 10 * WRITE_MULT))

  // Section 3: R14 multi-step task view, mean of the five tasks.
  for (const profile of ['gateway', 'coding', 'full'] as const) {
    const rows = R14_TASKS[profile]
    const linearTasks = rows.input.map(
      (input, index) => (input * INPUT_PER_M + rows.output[index]! * OUTPUT_PER_M) / 1_000_000,
    )
    const meanInput = rows.input.reduce((sum, value) => sum + value, 0) / rows.input.length
    const meanOutput = rows.output.reduce((sum, value) => sum + value, 0) / rows.output.length
    const meanCalls = rows.calls.reduce((sum, value) => sum + value, 0) / rows.calls.length
    const meanLinear = linearTasks.reduce((sum, value) => sum + value, 0) / linearTasks.length

    for (const [label, h] of [['100% hits', 1], ['50% hits', 0.5], ['0% hits', 0]] as const) {
      const cachedTasks = rows.input.map((input, index) => {
        const calls = rows.calls[index]!
        const schemaTokens = calls * rows.schema
        const argsTokens = input - schemaTokens
        const factor = WRITE_MULT + (calls - 1) * (WRITE_MULT * (1 - h) + READ_MULT * h)
        return (
          (rows.schema * factor * INPUT_PER_M +
            argsTokens * INPUT_PER_M +
            rows.output[index]! * OUTPUT_PER_M) /
          1_000_000
        )
      })
      const meanCached = cachedTasks.reduce((sum, value) => sum + value, 0) / cachedTasks.length
      add(`${profile} cache ${label} per task`, meanCached)
      if (h === 1) {
        add(`${profile} linear per task`, meanLinear)
        add(`${profile} linear per 1000 tasks`, meanLinear * 1_000)
        add(`${profile} cache 100% per 1000 tasks`, meanCached * 1_000)
      }
    }

    // Worked example components for the full and gateway averages.
    if (profile === 'gateway' || profile === 'full') {
      const meanSchemaTokens = meanCalls * rows.schema
      const meanArgs = meanInput - meanSchemaTokens
      const factor = WRITE_MULT + READ_MULT * (meanCalls - 1)
      add(`${profile} avg schema tokens cost`, (rows.schema * factor * INPUT_PER_M) / 1_000_000)
      add(`${profile} avg arguments cost`, (meanArgs * INPUT_PER_M) / 1_000_000)
      add(`${profile} avg output cost`, (meanOutput * OUTPUT_PER_M) / 1_000_000)
      add(`${profile} avg linear input cost`, (meanInput * INPUT_PER_M) / 1_000_000)
    }
  }

  // Section 4: carried history sensitivity with the T65 full profile, N = 10 calls.
  const N = 10
  const fullSchemaCached = schemaPer1000(T55_FULL_SCHEMA, cachedFactor(N)) / 1_000
  const fullSchemaLinear = schemaPer1000(T55_FULL_SCHEMA, N) / 1_000

  // Growing history: each call adds g tokens; call i carries (i - 1) x g.
  // Each added block is written once (1.25x) and read on each later call (0.10x).
  const growCostPer1000 = (g: number): { history: number; total: number; linear: number } => {
    let factor = 0
    for (let call = 2; call <= N; call += 1) {
      factor += WRITE_MULT + READ_MULT * (N - call)
    }
    const history = (g * factor * INPUT_PER_M * 1_000) / 1_000_000
    const linearTokens = (g * ((N - 1) * N)) / 2
    const linearHistory = (linearTokens * INPUT_PER_M * 1_000) / 1_000_000
    return {
      history,
      total: fullSchemaCached * 1_000 + history,
      linear: fullSchemaLinear * 1_000 + linearHistory,
    }
  }
  const growing = growCostPer1000(42_800)
  add('history none', 0)
  add('history growing schema only per 1000', fullSchemaCached * 1_000)
  add('history growing g=42800 history per 1000', growing.history)
  add('history growing g=42800 total per 1000', growing.total)
  add('history growing g=42800 linear total per 1000', growing.linear)

  // Flat carried history H on every call: same factor as the schema (1.25 once, 0.10 after).
  for (const flat of [150_000, 193_300]) {
    const history = schemaPer1000(flat, cachedFactor(N))
    const linearHistory = schemaPer1000(flat, N)
    add(`history flat ${flat} history per 1000`, history)
    add(`history flat ${flat} total per 1000`, fullSchemaCached * 1_000 + history)
    add(`history flat ${flat} linear total per 1000`, fullSchemaLinear * 1_000 + linearHistory)
  }

  return figures
}

export interface CostCheckResult {
  ok: boolean
  mismatches: string[]
  docFigures: number[]
  computed: number
}

export const PROFILE_IDS = ['gateway', 'minimal', 'coding', 'orchestrator', 'research', 'ops', 'full'] as const
export type ProfileId = (typeof PROFILE_IDS)[number]

/** Measured prefix tokens may differ from the README profile table by at most this many tokens. */
export const TOKEN_TOLERANCE = 1
/** The snapshot-style ceil(chars/4) estimate may differ from tool-discovery.md by at most 10%.
 * R295 refreshed tool-discovery.md from the current snapshot; the tolerance stays so an
 * estimator or snapshot drift is reported as a diff while a real regression fails. */
export const ESTIMATE_RELATIVE_TOLERANCE = 0.1

export interface ProfileMeasurement {
  profile: ProfileId
  tools: number
  bytes: number
  tokens: number
  estimate: number
  hash: string
  orderStable: boolean
  restartStable: boolean
}

export interface ExpectedPrefixHash {
  tools: number
  tokens: number
  bytes: number
  hash: string
}

export interface PrefixHashFile {
  note: string
  version: string
  algorithm: string
  profiles: Record<ProfileId, ExpectedPrefixHash>
}

export interface RawTool {
  name?: unknown
  [key: string]: unknown
}

/** SHA-256 of the ordered tools/list prefix, exactly as the server sends it. */
export function prefixHash(tools: unknown[]): string {
  return createHash('sha256').update(JSON.stringify(tools)).digest('hex')
}

function canonicalize(value: unknown): unknown {
  if (value === null || typeof value !== 'object') return value
  if (Array.isArray(value)) return value.map(canonicalize)
  const record = value as Record<string, unknown>
  const next: Record<string, unknown> = {}
  for (const key of Object.keys(record).sort()) next[key] = canonicalize(record[key])
  return next
}

/** Normalize to the tools-snapshot shape so ceil(chars/4) matches tool-discovery.md. */
export function snapshotEstimateTokens(tools: RawTool[]): number {
  const normalized = tools
    .map((tool) => ({
      name: String(tool.name ?? ''),
      title: typeof tool.title === 'string' ? tool.title : null,
      description: typeof tool.description === 'string' ? tool.description : null,
      inputSchema:
        tool.inputSchema && typeof tool.inputSchema === 'object'
          ? (canonicalize(tool.inputSchema) as Record<string, unknown>)
          : null,
      outputSchema:
        tool.outputSchema && typeof tool.outputSchema === 'object'
          ? (canonicalize(tool.outputSchema) as Record<string, unknown>)
          : null,
      annotations:
        tool.annotations && typeof tool.annotations === 'object'
          ? (canonicalize(tool.annotations) as Record<string, unknown>)
          : null,
    }))
    .sort((a, b) => a.name.localeCompare(b.name))
  return Math.ceil(JSON.stringify(normalized).length / 4)
}

export interface ProfileTableRow {
  tools: number
  tokens: number
}

/** Read the 7-profile table from README.md: | `gateway` | ... | 5 entries | 2,554 |. */
export function parseProfileTable(readme: string): Partial<Record<ProfileId, ProfileTableRow>> {
  const rows: Partial<Record<ProfileId, ProfileTableRow>> = {}
  for (const match of readme.matchAll(
    /^\|\s*`(gateway|minimal|coding|orchestrator|research|ops|full)`\s*\|[^\n]*\|\s*([\d,]+)\s+entries\s*\|\s*([\d,]+)\s*\|/gm,
  )) {
    const id = match[1] as ProfileId
    rows[id] = {
      tools: Number(match[2]!.replace(/,/g, '')),
      tokens: Number(match[3]!.replace(/,/g, '')),
    }
  }
  return rows
}

export interface ToolDiscoveryCost {
  gatewayTools: number
  fullTools: number
  gatewaySchemaTokens: number
  fullSchemaTokens: number
}

/** Read the gateway/full cost table from console/docs/tool-discovery.md. */
export function parseToolDiscoveryCostTable(text: string): Partial<ToolDiscoveryCost> {
  const result: Partial<ToolDiscoveryCost> = {}
  const toolsRow = text.match(/^\|\s*Tools in tools\/list\s*\|\s*([\d,]+)\s*\|\s*([\d,]+)\s*\|/m)
  if (toolsRow) {
    result.gatewayTools = Number(toolsRow[1]!.replace(/,/g, ''))
    result.fullTools = Number(toolsRow[2]!.replace(/,/g, ''))
  }
  const tokensRow = text.match(/^\|\s*tools\/list schema tokens\s*\|\s*([\d,]+)\s*\|\s*([\d,]+)\s*\|/m)
  if (tokensRow) {
    result.gatewaySchemaTokens = Number(tokensRow[1]!.replace(/,/g, ''))
    result.fullSchemaTokens = Number(tokensRow[2]!.replace(/,/g, ''))
  }
  return result
}

export interface LiveCheckInput {
  measurements: ProfileMeasurement[]
  profileTable: Partial<Record<ProfileId, ProfileTableRow>>
  discoveryCost: Partial<ToolDiscoveryCost>
  expectedHashes: PrefixHashFile | null
  version: string
}

export interface LiveCheckResult {
  ok: boolean
  mismatches: string[]
  notes: string[]
  lines: string[]
}

/** Pure comparison used by `--live` and by the existing helper test. */
export function checkLiveProfileReport(input: LiveCheckInput): LiveCheckResult {
  const mismatches: string[] = []
  const notes: string[] = []
  const lines: string[] = []
  const byProfile = new Map(input.measurements.map((row) => [row.profile, row]))

  for (const profile of PROFILE_IDS) {
    const row = byProfile.get(profile)
    if (!row) {
      mismatches.push(`${profile}: missing live measurement`)
      continue
    }
    if (!row.orderStable) mismatches.push(`${profile}: repeated tools/list bytes changed inside one server`)
    if (!row.restartStable) mismatches.push(`${profile}: tools/list bytes changed after restart`)
    const expected = input.profileTable[profile]
    if (!expected) {
      mismatches.push(`${profile}: no row in the README profile table`)
    } else {
      if (row.tools !== expected.tools) {
        mismatches.push(`${profile}: tools ${row.tools} != profile table ${expected.tools}`)
      }
      const diff = row.tokens - expected.tokens
      if (Math.abs(diff) > TOKEN_TOLERANCE) {
        mismatches.push(`${profile}: ${row.tokens} tokens differs from profile table ${expected.tokens} by ${diff} (> ${TOKEN_TOLERANCE})`)
      }
    }
    if (profile === 'gateway' || profile === 'full') {
      const expectedTools = profile === 'gateway' ? input.discoveryCost.gatewayTools : input.discoveryCost.fullTools
      const expectedEstimate =
        profile === 'gateway' ? input.discoveryCost.gatewaySchemaTokens : input.discoveryCost.fullSchemaTokens
      if (expectedTools === undefined || expectedEstimate === undefined) {
        mismatches.push(`${profile}: tool-discovery.md cost table is missing`)
      } else {
        if (row.tools !== expectedTools) {
          mismatches.push(`${profile}: tools ${row.tools} != tool-discovery.md ${expectedTools}`)
        }
        const relative = Math.abs(row.estimate - expectedEstimate) / expectedEstimate
        if (relative > ESTIMATE_RELATIVE_TOLERANCE) {
          mismatches.push(
            `${profile}: snapshot estimate ${row.estimate} differs from tool-discovery.md ${expectedEstimate} by ${(relative * 100).toFixed(2)}% (> ${(ESTIMATE_RELATIVE_TOLERANCE * 100).toFixed(0)}%)`,
          )
        }
      }
    }

    const expectedHash = input.expectedHashes?.profiles?.[profile]
    if (!input.expectedHashes) {
      mismatches.push('expected prefix hashes are missing; run --live --write-hashes after a real release')
    } else if (!expectedHash) {
      mismatches.push(`${profile}: no expected prefix hash in the checked-in file`)
    } else if (expectedHash.hash !== row.hash) {
      const hashMessage = `${profile}: prefix hash ${row.hash.slice(0, 16)} != expected ${expectedHash.hash.slice(0, 16)}`
      if (input.version === input.expectedHashes.version) {
        mismatches.push(`${hashMessage} while version stayed ${input.version}; update hashes only after a real release`)
      } else {
        notes.push(`${hashMessage}; version changed ${input.expectedHashes.version} -> ${input.version}, update hashes on purpose`)
      }
    } else if (
      expectedHash.tools !== row.tools ||
      expectedHash.tokens !== row.tokens ||
      expectedHash.bytes !== row.bytes
    ) {
      if (input.version === input.expectedHashes.version) {
        mismatches.push(
          `${profile}: prefix size changed (tools ${expectedHash.tools}->${row.tools}, tokens ${expectedHash.tokens}->${row.tokens}, bytes ${expectedHash.bytes}->${row.bytes}) while version stayed ${input.version}`,
        )
      }
    }

    lines.push(
      `${profile.padEnd(12)} tools=${String(row.tools).padStart(3)} bytes=${String(row.bytes).padStart(7)} tokens=${String(row.tokens).padStart(6)} table=${String(expected?.tokens ?? '-').padStart(6)} estimate=${String(row.estimate).padStart(6)} hash=${row.hash.slice(0, 16)} order=${row.orderStable ? 'ok' : 'CHANGED'} restart=${row.restartStable ? 'ok' : 'CHANGED'}`,
    )
  }

  return { ok: mismatches.length === 0, mismatches, notes, lines }
}

function homeConfig(home: string, consoleRoot: string): Config {
  return {
    ...config,
    home,
    workspaceDir: consoleRoot,
    memoryDir: join(home, 'memory'),
    skillsDir: join(home, 'skills'),
    sandboxDir: join(home, 'sandbox'),
    tracesDir: join(home, 'traces'),
    handoversDir: join(home, 'handovers'),
    snapshotsDir: join(home, 'snapshots'),
    appsDir: join(home, 'apps'),
    browserDir: join(home, 'browser'),
    sourcesCacheDir: join(home, 'sources-cache'),
    tokensFile: join(home, 'tokens.json'),
    appsFile: join(home, 'apps.json'),
    sourcesFile: join(home, 'sources.json'),
    tasksFile: join(home, 'tasks.json'),
    secretsFile: join(home, 'secrets.json'),
    graphFile: join(home, 'graph.json'),
    embeddingsFile: join(home, 'embeddings.json'),
    policiesFile: join(home, 'policies.json'),
    approvalsFile: join(home, 'approvals.json'),
    reflectionsFile: join(home, 'reflections.json'),
    evalsFile: join(home, 'evals.json'),
    runsFile: join(home, 'runs.json'),
    pagesDeploymentsFile: join(home, 'cloudflare-pages.json'),
    databasesDir: join(home, 'databases'),
    mcpBridgeFile: join(home, 'mcp-bridge.json'),
    automationsFile: join(home, 'automations.json'),
    inferenceProvidersFile: join(home, 'inference-providers.json'),
    inferenceTimeoutMs: 30_000,
    ragIndexFile: join(home, 'rag-index.json'),
    testRunsDir: join(home, 'test-runs'),
    outcomesFile: join(home, 'outcomes', 'outcomes.jsonl'),
    groundedReflectionsFile: join(home, 'reflections', 'grounded.jsonl'),
    promotionsFile: join(home, 'promotions', 'promotions.jsonl'),
    candidatesFile: join(home, 'trajectories', 'candidates.jsonl'),
    goldenTasksDir: join(home, 'golden', 'tasks'),
    goldenRunsFile: join(home, 'golden', 'runs.jsonl'),
    goldenScheduleFile: join(home, 'golden', 'schedule.json'),
    pricesFile: join(home, 'routing', 'prices.json'),
    routesFile: join(home, 'routing', 'routes.jsonl'),
    receiptsFile: join(home, 'routing', 'receipts.jsonl'),
    budgetsFile: join(home, 'budgets.json'),
    budgetsJournalFile: join(home, 'budgets.jsonl'),
    adviceFile: join(home, 'optimization', 'advice.jsonl'),
    consentsFile: join(home, 'consents', 'consents.jsonl'),
    irreversibleGuard: false,
    accessMode: 'write',
    minRoutingTokens: 1_000,
    routingOverheadUsd: 0.00002,
    workflowsFile: join(home, 'workflows.json'),
    promptsFile: join(home, 'prompts.json'),
    orchestratorFile: join(home, 'orchestrator.json'),
    goalsFile: join(home, 'goals.json'),
    artifactsDir: join(home, 'artifacts'),
    guardConfigFile: join(home, 'context-guard.json'),
    browserSessionTtlMs: 300_000,
    maxBrowserSessions: 3,
    cloudflareApiBase: 'https://api.cloudflare.com/client/v4',
    cloudflareApiToken: '',
    cloudflareAccountId: '',
    cloudflareTimeoutMs: 30_000,
    uiToken: '',
    authMaxFailures: 10,
    authLockMs: 5 * 60_000,
    githubApi: 'http://127.0.0.1:9',
    githubToken: 'context-cost-live-fake-token',
  }
}

const MODERN_PROTOCOL = '2026-07-28'

function payloadOf(contentType: string, text: string): Record<string, unknown> {
  if (!contentType.includes('text/event-stream')) return JSON.parse(text) as Record<string, unknown>
  const data = text
    .split('\n')
    .filter((line) => line.startsWith('data:'))
    .map((line) => line.slice(5).trim())
    .filter(Boolean)
  return JSON.parse(data[data.length - 1] ?? '{}') as Record<string, unknown>
}

export interface LiveServer {
  base: string
  token: string
  sessionToken: string
  upstreams: import('../agent-env-mcp-server/src/federation/store.js').UpstreamStore
  stop: () => Promise<void>
}

export async function startLiveServer(
  consoleRoot: string,
  tag: string,
  options?: { upstreams?: UpstreamStoreOptions },
): Promise<LiveServer> {
  const home = join('/tmp', `context-cost-live-${tag}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`)
  await mkdir(home, { recursive: true })
  const { createMcpAioApp } = await import('../server.js')
  const { app, stores, stopBackground } = await createMcpAioApp(homeConfig(home, consoleRoot), {
    disableScheduler: true,
    upstreams: options?.upstreams,
  })
  const server = app.listen(0, '127.0.0.1')
  await new Promise<void>((done) => server.once('listening', () => done()))
  const address = server.address()
  if (!address || typeof address !== 'object') throw new Error('the live check app did not bind a port')
  const base = `http://127.0.0.1:${address.port}`
  let token: string
  let sessionToken: string
  try {
    const claim = await fetch(`${base}/api/auth/claim`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ passcode: 'context-cost-live-password' }),
    })
    if (!claim.ok) throw new Error(`live check auth claim failed: ${claim.status}`)
    ;({ sessionToken } = (await claim.json()) as { sessionToken: string })
    if (options?.upstreams) {
      const policy = (await stores.policies.listRules()).find((rule) => rule.id === 'pol_mcp_bridge')
      if (policy) await stores.policies.upsertRule({ ...policy, action: 'allow' })
    }
    const minted = await fetch(`${base}/api/tokens`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${sessionToken}` },
      body: JSON.stringify({
        label: 'context-cost-live',
        role: 'admin',
        scopes: ['mcp:call', 'memory:read', 'memory:write'],
      }),
    })
    const mintBody = (await minted.json()) as { token?: string; error?: string }
    if (!mintBody.token) throw new Error(`live check token mint failed: ${mintBody.error ?? minted.status}`)
    token = mintBody.token
  } catch (error) {
    await stopBackground()
    server.closeAllConnections?.()
    await new Promise<void>((done) => server.close(() => done()))
    await rm(home, { recursive: true, force: true })
    throw error
  }
  return {
    base,
    token,
    sessionToken,
    upstreams: stores.upstreams,
    stop: async () => {
      await stopBackground()
      server.closeAllConnections?.()
      await new Promise<void>((done) => server.close(() => done()))
      await rm(home, { recursive: true, force: true })
    },
  }
}

export async function fetchToolsList(base: string, token: string, profile: ProfileId): Promise<{ text: string; tools: RawTool[] }> {
  const response = await fetch(`${base}/mcp?profile=${encodeURIComponent(profile)}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json, text/event-stream',
      Authorization: `Bearer ${token}`,
      'MCP-Protocol-Version': MODERN_PROTOCOL,
      'Mcp-Method': 'tools/list',
    },
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/list',
      params: {
        _meta: {
          'io.modelcontextprotocol/protocolVersion': MODERN_PROTOCOL,
          'io.modelcontextprotocol/clientInfo': { name: 'context-cost-live', version: '1.0.0' },
          'io.modelcontextprotocol/clientCapabilities': {},
        },
      },
    }),
  })
  const text = await response.text()
  const payload = payloadOf(response.headers.get('content-type') ?? '', text)
  const result = (payload.result ?? {}) as { tools?: RawTool[] }
  if (response.status !== 200 || !Array.isArray(result.tools)) {
    const error = payload.error as { message?: string } | undefined
    throw new Error(`tools/list for ${profile} failed: ${error?.message ?? response.status}`)
  }
  return { text, tools: result.tools }
}

/** USD per 1,000 sessions for a prefix of `tokens` with N = 10 calls and hit rate h after the first call. */
export function cacheCostPer1000(tokens: number, hitRate: number, calls = 10): number {
  const factor = WRITE_MULT + (calls - 1) * (WRITE_MULT * (1 - hitRate) + READ_MULT * hitRate)
  return (tokens * factor * INPUT_PER_M * 1_000) / 1_000_000
}

export async function runLiveCheck(options: { writeHashes: boolean }): Promise<number> {
  const consoleRoot = join(dirname(fileURLToPath(import.meta.url)), '..')
  const repoRoot = join(consoleRoot, '..')
  const version = (JSON.parse(await readFile(join(consoleRoot, 'package.json'), 'utf8')) as { version: string }).version
  const readme = await readFile(join(repoRoot, 'README.md'), 'utf8')
  const toolDiscovery = await readFile(join(consoleRoot, 'docs', 'tool-discovery.md'), 'utf8')
  const hashesPath = join(consoleRoot, 'scripts', 'context-cost-prefix-hashes.json')

  const first = await startLiveServer(consoleRoot, 'a')
  const measurementsA = new Map<ProfileId, ProfileMeasurement>()
  const firstTexts = new Map<ProfileId, string>()
  try {
    for (const profile of PROFILE_IDS) {
      const callA = await fetchToolsList(first.base, first.token, profile)
      const callB = await fetchToolsList(first.base, first.token, profile)
      const prefixText = JSON.stringify({ tools: callA.tools })
      const measured = await measureTokens(prefixText)
      if (!measured.measured) throw new Error(`tokenizer unavailable for ${profile}: ${measured.reason ?? 'unknown'}`)
      measurementsA.set(profile, {
        profile,
        tools: callA.tools.length,
        bytes: Buffer.byteLength(prefixText, 'utf8'),
        tokens: measured.tokens,
        estimate: snapshotEstimateTokens(callA.tools),
        hash: prefixHash(callA.tools),
        orderStable: callA.text === callB.text && JSON.stringify(callA.tools) === JSON.stringify(callB.tools),
        restartStable: false,
      })
      firstTexts.set(profile, callA.text)
    }
  } finally {
    await first.stop()
  }

  const second = await startLiveServer(consoleRoot, 'b')
  try {
    for (const profile of PROFILE_IDS) {
      const restarted = await fetchToolsList(second.base, second.token, profile)
      const row = measurementsA.get(profile)!
      row.restartStable = restarted.text === firstTexts.get(profile)
    }
  } finally {
    await second.stop()
  }

  const measurements = PROFILE_IDS.map((profile) => measurementsA.get(profile)!)
  let expectedHashes: PrefixHashFile | null = null
  try {
    expectedHashes = JSON.parse(await readFile(hashesPath, 'utf8')) as PrefixHashFile
  } catch {
    expectedHashes = null
  }

  if (options.writeHashes) {
    const next: PrefixHashFile = {
      note: 'Expected SHA-256 hashes of the ordered tools/list prefix per profile (gpt-tokenizer r50k_base tokens). Update ONLY after a real release: bump the console version first, then run `npx tsx scripts/context-cost-check.mts --live --write-hashes`. `--live` fails when a hash changes while the version did not.',
      version,
      algorithm: 'sha256(JSON.stringify(tools)) in server order',
      profiles: Object.fromEntries(
        measurements.map((row) => [row.profile, { tools: row.tools, tokens: row.tokens, bytes: row.bytes, hash: row.hash }]),
      ) as Record<ProfileId, ExpectedPrefixHash>,
    }
    await writeFile(hashesPath, `${JSON.stringify(next, null, 2)}\n`)
    expectedHashes = next
    console.log(`WROTE ${hashesPath} (version ${version})`)
  }

  const result = checkLiveProfileReport({
    measurements,
    profileTable: parseProfileTable(readme),
    discoveryCost: parseToolDiscoveryCostTable(toolDiscovery),
    expectedHashes,
    version,
  })
  console.log(`live prefix check on console ${version} (in-process local server, temporary home)`)
  for (const line of result.lines) console.log(`  ${line}`)
  console.log(
    `tolerances: profile table tokens +/-${TOKEN_TOLERANCE} token; tool-discovery.md snapshot estimate +/-${(ESTIMATE_RELATIVE_TOLERANCE * 100).toFixed(0)}%; tools exact; prefix bytes must be identical across repeat calls and restart`,
  )
  for (const note of result.notes) console.log(`NOTE ${note}`)

  const gateway = measurements.find((row) => row.profile === 'gateway')!
  const full = measurements.find((row) => row.profile === 'full')!
  console.log('T74 cache formula, N = 10 calls, per 1,000 sessions (assumed $2.00/M input; not a bill):')
  for (const row of [gateway, full]) {
    const linear = (row.tokens * 10 * INPUT_PER_M * 1_000) / 1_000_000
    console.log(
      `  ${row.profile.padEnd(8)} tokens=${row.tokens} write once=$${cacheCostPer1000(row.tokens, 0, 1).toFixed(3)} linear=$${linear.toFixed(3)} hit100=$${cacheCostPer1000(row.tokens, 1).toFixed(3)} hit50=$${cacheCostPer1000(row.tokens, 0.5).toFixed(3)} hit0=$${cacheCostPer1000(row.tokens, 0).toFixed(3)}`,
    )
  }

  if (!result.ok) {
    console.error(`FAIL live prefix check: ${result.mismatches.length} mismatch(es)`)
    for (const mismatch of result.mismatches) console.error(`  - ${mismatch}`)
    return 1
  }
  console.log(
    `PASS live prefix check: ${measurements.length} profiles byte-identical across repeat and restart, tokens match the profile table within ${TOKEN_TOLERANCE} token, hashes match ${hashesPath}`,
  )
  return 0
}

export function checkContextCostModel(docText: string): CostCheckResult {
  const figures = recomputeContextCost()
  const docFigures: number[] = []
  for (const match of docText.matchAll(/\$([0-9][0-9,]*(?:\.[0-9]+)?)/g)) {
    docFigures.push(Number(match[1]!.replace(/,/g, '')))
  }
  const tolerance = 0.01 + 1e-9
  const mismatches: string[] = []
  for (const value of docFigures) {
    if (!figures.some((figure) => Math.abs(figure.value - value) <= tolerance)) {
      mismatches.push(`doc figure $${value} does not match any recomputed value within a cent`)
    }
  }
  for (const figure of figures) {
    if (!docFigures.some((value) => Math.abs(figure.value - value) <= tolerance)) {
      mismatches.push(
        `recomputed ${figure.name} = $${figure.value.toFixed(6)} is missing from the doc (or off by more than a cent)`,
      )
    }
  }
  return { ok: mismatches.length === 0, mismatches, docFigures, computed: figures.length }
}

const isMain = process.argv[1] ? import.meta.url === pathToFileURL(process.argv[1]).href : false

if (isMain) {
  const consoleRoot = join(dirname(fileURLToPath(import.meta.url)), '..')
  const docPath = join(consoleRoot, 'docs', 'context-cost-model.md')
  if (process.argv.includes('--live')) {
    const code = await runLiveCheck({ writeHashes: process.argv.includes('--write-hashes') })
    process.exit(code)
  } else if (process.argv.includes('--check')) {
    const doc = await readFile(docPath, 'utf8')
    const result = checkContextCostModel(doc)
    if (!result.ok) {
      console.error(`FAIL context cost check: ${result.mismatches.length} mismatch(es)`)
      for (const line of result.mismatches) console.error(`  - ${line}`)
      process.exit(1)
    }
    console.log(
      `PASS context cost check: ${result.docFigures.length} USD figures in ${docPath} match ${result.computed} recomputed values within $0.01`,
    )
  } else {
    for (const figure of recomputeContextCost()) {
      console.log(`${figure.name.padEnd(46)} $${figure.value.toFixed(6)}`)
    }
  }
}
