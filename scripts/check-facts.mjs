/*
  Keeps the numbers on the page honest.

  It reads the tool registry from the mcp-aio repository — local checkout via
  MCP_AIO_DIR, otherwise raw GitHub at FACTS_REF — counts the groups and their
  tools, reads the highest documented test-suite number, and compares all of it
  with src/facts.ts. It also regenerates src/chart-data.ts and
  src/profile-data.ts from the registry, so a chart or a profile filter cannot
  show a stale count.

  bun run check:facts
  bun run check:facts --write      rewrite the generated data files
  bun run check:repo               the same comparison, but a warning: it
                                   prints how far the page is behind the
                                   repository and exits 0, so CI can run it
                                   on every release without blocking a build
  MCP_AIO_DIR=../mcp-aio bun run check:facts
*/
import { createHash } from 'node:crypto'
import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

import { validateControl12Report, validateQualityMetrics } from './lib/control12-validation.mjs'

const OWNER = 'LukaszZAtos'
const REPO = 'mcp-aio'
const REF = process.env.FACTS_REF || 'main'
const LOCAL = process.env.MCP_AIO_DIR
const WRITE = process.argv.includes('--write')
/* --against-repo reports the gap and exits 0; plain check:facts fails on it. */
const WARN_ONLY = process.argv.includes('--against-repo')

const REGISTRY = 'console/agent-env-mcp-server/src/tools/env.ts'
const HOST_SETUP = 'console/agent-env-mcp-server/src/setup-installer.ts'
const TESTS = 'console/tests/self-improvement.test.ts'
const PLAN = 'docs/all-in-one-plan.md'
const CONFIG = 'console/agent-env-mcp-server/src/config.ts'
const CONSOLE_PKG = 'console/package.json'
const ROOT_PKG = 'package.json'
const FACTS_FILE = 'src/facts.ts'
const PRODUCT_FILE = 'src/product.ts'
const CHART_DATA = 'src/chart-data.ts'
const PROFILE_DATA = 'src/profile-data.ts'
const SNAPSHOT = 'console/docs/proof-agent-ux/tools-snapshot.json'
const EVAL_JSON = 'console/docs/proof-agent-ux/eval.json'
const TASKS_JSON = 'console/docs/proof-agent-ux/tasks.json'
const CATALOG_DATA = 'src/catalog-data.ts'
const COST_DATA = 'src/cost-data.ts'
const CALCULATOR_EVIDENCE = 'src/calculator-evidence.generated.ts'
const TOOL_DISCOVERY_MD = 'console/docs/tool-discovery.md'
const ACCURACY_DATA = 'src/accuracy-data.ts'
const LEARNING_DATA = 'src/learning-data.ts'
const USAGE_LEARNING_JSON = 'console/docs/proof-agent-ux/usage-learning.json'
const USAGE_LEARNING_MD = 'console/docs/proof-agent-ux/usage-learning.md'
const USAGE_LEARNING_DOC = 'console/docs/usage-learning.md'
const NEXT_STEP_JSON = 'console/docs/proof-agent-ux/next-step.json'
const NEXT_STEP_MD = 'console/docs/proof-agent-ux/next-step.md'
const FAILURE_LEARNING_JSON = 'console/docs/proof-agent-ux/failure-learning.json'
const FAILURE_LEARNING_MD = 'console/docs/proof-agent-ux/failure-learning.md'
const AGENT_UX_DOC = 'console/docs/agent-ux.md'
const EVAL_DOC = 'console/docs/proof-agent-ux/eval.md'
const CONTROL_JSON = 'console/docs/proof-agent-ux/control.json'
const CONTROL12_JSON = 'console/docs/proof-agent-ux/control12.json'
const CONTROL12_MD = 'console/docs/proof-agent-ux/control12.md'
const CONSOLE_SCHEMA_TOKENS = 'console/agent-env-mcp-server/src/lib/schema-tokens.generated.ts'

async function read(path) {
  if (LOCAL) return readFile(join(LOCAL, path), 'utf8')
  const url = `https://raw.githubusercontent.com/${OWNER}/${REPO}/${REF}/${path}`
  const res = await fetch(url)
  if (!res.ok) throw new Error(`${url} answered ${res.status}`)
  return res.text()
}

const registry = await read(REGISTRY)
const start = registry.indexOf('export const TOOL_GROUPS')
if (start < 0) throw new Error('TOOL_GROUPS not found in the registry')
const end = registry.indexOf('export const MCP_CLIENT_PROFILES', start)

const block = registry.slice(start, end < 0 ? undefined : end)
const groups = [...block.matchAll(/group:\s*'([^']+)',\s*tools:\s*\[([\s\S]*?)\]/g)].map((m) => ({
  group: m[1],
  tools: [...m[2].matchAll(/'([^']+)'/g)].map((name) => name[1]),
}))
/* A tool can sit in two groups, so the total counts each name once. */
const toolCount = new Set(groups.flatMap((g) => g.tools)).size
const knownGroups = new Set(groups.map((g) => g.group))
/* The installer's SETUP_HOSTS list is the host count the console and setup use. */
const setupSource = await read(HOST_SETUP)
const setupBlock = setupSource.match(/export const SETUP_HOSTS = \[([\s\S]*?)\] as const/)?.[1] ?? ''
const repoHosts = [...setupBlock.matchAll(/'([^']+)'/g)].map((m) => m[1])
const hostCount = new Set(repoHosts).size

const suiteSources = await Promise.all([read(TESTS), read(PLAN).catch(() => '')])
/* The test file prints `ALL <n> ... TEST SUITES PASSED`; older prose is a fallback. */
const allLine = suiteSources[0].match(/ALL\s+(\d+)\s+ALL-IN-ONE/)
const suiteNumbers = suiteSources
  .flatMap((text) => [...text.matchAll(/(?:suita|suite)\s+(\d+)/gi)].map((m) => Number(m[1])))
const suiteCount = allLine ? Number(allLine[1]) : suiteNumbers.length ? Math.max(...suiteNumbers) : 0

const factsSource = await readFile(FACTS_FILE, 'utf8')
const facts = {
  version: factsSource.match(/version:\s*'([^']+)'/)?.[1],
  tools: Number(factsSource.match(/tools:\s*(\d+)/)?.[1]),
  groups: Number(factsSource.match(/groups:\s*(\d+)/)?.[1]),
  hosts: Number(factsSource.match(/hosts:\s*(\d+)/)?.[1]),
  suites: Number(factsSource.match(/suites:\s*(\d+)/)?.[1]),
  profiles: Number(factsSource.match(/profiles:\s*(\d+)/)?.[1]),
}

/* The console version, so the release section cannot quote an old one. */
const consoleVersion = JSON.parse(await read(CONSOLE_PKG)).version
const rootVersion = JSON.parse(await read(ROOT_PKG)).version

/* The version the page was last built against, shown in the footer. */
const productSource = await readFile(PRODUCT_FILE, 'utf8').catch(() => '')
const productVersion = productSource.match(/version:\s*'([^']+)'/)?.[1] ?? 'unknown'

/* Defaults read from the server, so a cap tile cannot outlive the cap. */
const configSource = await read(CONFIG)
const capMatch = configSource.match(/maxOutputChars:\s*(?:intEnv|envInt)\('AGENT_ENV_MAX_OUTPUT_CHARS',\s*([\d_]+)/)
const resultCap = capMatch ? Number(capMatch[1].replace(/_/g, '')) : 0

/* The chart rows, largest first, generated from the registry. */
const sorted = [...groups].map((g) => ({ group: g.group, tools: g.tools.length })).sort((a, b) => b.tools - a.tools || a.group.localeCompare(b.group))
const generated = `/*
  Generated by scripts/check-facts.mjs from the tool registry in the mcp-aio
  repository (${REGISTRY}). Do not edit by hand: run
  \`bun run check:facts --write\` after the registry changes.
*/
export type GroupCount = { group: string; tools: number }

export const GROUP_COUNTS: GroupCount[] = [
${sorted.map((g) => `  { group: '${g.group}', tools: ${g.tools} },`).join('\n')}
]
`

/*
  Client profiles, generated from MCP_CLIENT_PROFILES: the id, the groups it
  exposes, the extra tools it adds and its access level. The page's profile
  filter reads this file, so it cannot offer a group the server does not ship.
*/
const profileBlock = end < 0 ? '' : registry.slice(end, registry.indexOf('const KNOWN_GROUP_MAP', end))
const profiles = [...profileBlock.matchAll(/\{\s*\n\s*id:\s*'([^']+)',([\s\S]*?)\n  \},/g)].map((m) => {
  const body = m[2]
  const listed = body.match(/groups:\s*\[([^\]]*)\]/)
  const groupIds = listed ? [...listed[1].matchAll(/'([^']+)'/g)].map((x) => x[1]) : [...knownGroups]
  const extras = [...(body.match(/extraTools:\s*\[([^\]]*)\]/)?.[1] ?? '').matchAll(/'([^']+)'/g)].map((x) => x[1])
  const excludes = [...(body.match(/excludeTools:\s*\[([^\]]*)\]/)?.[1] ?? '').matchAll(/'([^']+)'/g)].map((x) => x[1])
  const access = body.match(/access:\s*'(read|write)'/)?.[1] ?? 'write'
  return { id: m[1], groups: groupIds, extras, excludes, access }
})

const generatedProfiles = `/*
  Generated by scripts/check-facts.mjs from MCP_CLIENT_PROFILES in the mcp-aio
  repository (${REGISTRY}). Do not edit by hand: run
  \`bun run check:facts --write\` after a profile changes.
*/
export type ClientProfile = { id: string; groups: string[]; extras: string[]; excludes: string[]; access: 'read' | 'write' }

export const CLIENT_PROFILES: ClientProfile[] = [
${profiles
  .map(
    (p) =>
      `  { id: '${p.id}', groups: [${p.groups.map((g) => `'${g}'`).join(', ')}], extras: [${p.extras
        .map((e) => `'${e}'`)
        .join(', ')}], excludes: [${p.excludes
        .map((e) => `'${e}'`)
        .join(', ')}], access: '${p.access}' },`,
  )
  .join('\n')}
]
`

/*
  The browser catalogue reads the real tools-snapshot.json from the repository:
  every distinct tool, its server description, the groups it belongs to and the
  client profiles that expose it. The tool list itself is never typed by hand.
*/
const snapshot = JSON.parse(await read(SNAPSHOT))
const evalJson = JSON.parse(await read(EVAL_JSON))
const toolDiscoveryDoc = await read(TOOL_DISCOVERY_MD)
const snapshotTools = snapshot.profiles?.full?.tools ?? []
const groupByTool = new Map(snapshotTools.map((tool) => [tool.name, []]))
for (const g of groups) {
  for (const name of g.tools) {
    if (!groupByTool.has(name)) continue
    groupByTool.get(name).push(g.group)
  }
}
const profileMembers = new Map(snapshotTools.map((tool) => [tool.name, []]))
const catalogProfileCounts = {}
for (const p of profiles) {
  const members = new Set([
    ...p.groups.flatMap((id) => groups.find((g) => g.group === id)?.tools ?? []),
    ...p.extras,
  ])
  for (const excluded of p.excludes) members.delete(excluded)
  catalogProfileCounts[p.id] = members.size
  for (const name of members) {
    if (profileMembers.has(name)) profileMembers.get(name).push(p.id)
  }
}
const snapshotNames = new Set(snapshotTools.map((tool) => tool.name))
const registryNames = new Set(groups.flatMap((g) => g.tools))
const missingInRegistry = [...snapshotNames].filter((name) => !registryNames.has(name))
const missingInSnapshot = [...registryNames].filter((name) => !snapshotNames.has(name))
const profileCountMismatches = profiles
  .filter((p) => snapshot.profiles?.[p.id]?.count !== catalogProfileCounts[p.id])
  .map((p) => `${p.id}: snapshot ${snapshot.profiles?.[p.id]?.count} registry ${catalogProfileCounts[p.id]}`)
const catalogSnapshotOk =
  snapshot.version === consoleVersion &&
  snapshotTools.length === toolCount &&
  missingInRegistry.length === 0 &&
  missingInSnapshot.length === 0 &&
  profileCountMismatches.length === 0
const catalogTools = snapshotTools.map((tool) => ({
  name: tool.name,
  description: typeof tool.description === 'string' ? tool.description : '',
  groups: groupByTool.get(tool.name) ?? [],
  profiles: profileMembers.get(tool.name) ?? [],
}))
const generatedCatalog = `/*
  Generated by scripts/check-facts.mjs from ${SNAPSHOT} and\n  ${REGISTRY}. Do not edit by hand: run\n  \`bun run check:facts --write\` after the snapshot or registry changes.
  Every tool, description, group and profile comes from the repository.
*/
export type CatalogTool = { name: string; description: string; groups: string[]; profiles: string[] }
export type CatalogGroup = { id: string; tools: number }

export const CATALOG_TOOLS: CatalogTool[] = [
${catalogTools
  .map(
    (tool) =>
      `  { name: ${JSON.stringify(tool.name)}, description: ${JSON.stringify(tool.description)}, groups: ${JSON.stringify(tool.groups)}, profiles: ${JSON.stringify(tool.profiles)} },`,
  )
  .join('\n')}
]

export const CATALOG_GROUPS: CatalogGroup[] = [
${groups.map((g) => `  { id: ${JSON.stringify(g.group)}, tools: ${g.tools.length} },`).join('\n')}
]
`

/*
  Cost section data: measured tools/list schema tokens per profile and measured
  task cost, both from console/docs/proof-agent-ux/tasks.json. That file is
  written by scripts/task-cost-eval.mts from server trace events
  (tokensMeasured: true, gpt-tokenizer r50k_base); no number is typed by hand
  or estimated with ceil(chars/4). check-facts regenerates the file and
  validates the measured fields.
*/
let tasksJson = null
try {
  tasksJson = JSON.parse(await read(TASKS_JSON))
} catch {
  tasksJson = null
}
const measuredSchema = tasksJson?.schema && typeof tasksJson.schema === 'object' ? tasksJson.schema : {}
const tokenizerInfo = tasksJson?.schema?.gateway ?? {}
const PROFILE_ORDER = ['gateway', 'minimal', 'coding', 'orchestrator', 'research', 'ops', 'full']
const profileCosts = PROFILE_ORDER.map((id) => {
  const tools = snapshot.profiles?.[id]?.tools
  const measured = measuredSchema[id]
  if (!Array.isArray(tools)) return { id, tools: 0, tokens: 0, measured: false }
  const tokens = Number(measured?.tokens)
  const measuredTools = Number(measured?.tools)
  const measuredOk =
    measured?.tokensMeasured === true &&
    Number.isFinite(tokens) &&
    tokens > 0 &&
    measuredTools === tools.length
  return { id, tools: tools.length, tokens: measuredOk ? tokens : 0, measured: measuredOk }
})
const snapshotHasAllCostProfiles = profileCosts.every(
  (row) => Array.isArray(snapshot.profiles?.[row.id]?.tools) && snapshot.profiles[row.id].count === row.tools,
)
const costProfilesOk =
  snapshotHasAllCostProfiles &&
  profiles.length === PROFILE_ORDER.length &&
  PROFILE_ORDER.every((id) => profiles.some((p) => p.id === id)) &&
  profileCosts.every((row) => row.measured && row.tokens > 0 && catalogProfileCounts[row.id] === row.tools)

const TASK_PROFILE_ORDER = ['gateway', 'coding', 'full']
const taskRows = Array.isArray(tasksJson?.tasks) ? tasksJson.tasks : []
const taskCost = (id) => {
  const rows = taskRows
    .map((task) => task?.profiles?.[id])
    .filter((row) => row && typeof row.totalTokens === 'number' && Number.isFinite(row.totalTokens))
  if (rows.length === 0) return null
  const tokens = Math.round(rows.reduce((sum, row) => sum + row.totalTokens, 0) / rows.length)
  const max = Math.max(...rows.map((row) => row.totalTokens))
  const schema = profileCosts.find((p) => p.id === id)?.tokens ?? 0
  if (!Number.isFinite(tokens) || tokens <= 0 || schema <= 0) return null
  return { id, tokens, max, schema }
}
const taskCosts = TASK_PROFILE_ORDER.map(taskCost).filter(Boolean)
const taskMissing = TASK_PROFILE_ORDER.filter((id) => !taskCosts.some((row) => row.id === id))
const taskQueries = taskRows.length || Number(tasksJson?.queries)
const taskGateway = taskCosts.find((row) => row.id === 'gateway')
const taskFull = taskCosts.find((row) => row.id === 'full')
const taskRatio = taskGateway && taskFull ? Number((taskFull.tokens / taskGateway.tokens).toFixed(2)) : null
const taskMeasuredAt = typeof tasksJson?.generatedAt === 'string' ? tasksJson.generatedAt : ''
const taskSchemaMismatches = taskRows.flatMap((task) =>
  TASK_PROFILE_ORDER.flatMap((id) => {
    const row = task?.profiles?.[id]
    const expected = profileCosts.find((p) => p.id === id)?.tokens
    if (!row || expected === undefined) return []
    return row.schemaTokens === expected ? [] : [`${task.id}/${id}: task ${row.schemaTokens} schema ${expected}`]
  }),
)
const taskDataOk =
  taskCosts.length === TASK_PROFILE_ORDER.length &&
  taskSchemaMismatches.length === 0 &&
  taskMissing.length === 0 &&
  !!taskGateway &&
  !!taskFull &&
  Number.isFinite(taskRatio) &&
  taskRatio > 0 &&
  profileCosts.every((row) => row.measured)

const tokenizerName = String(tokenizerInfo.tokenizer ?? 'gpt-tokenizer')
const tokenizerEncoding = String(tokenizerInfo.tokenizerEncoding ?? 'r50k_base')
const tokenizerVersion = String(tokenizerInfo.tokenizerVersion ?? '4.1.2')

const generatedSchema = `/*
  Generated by scripts/check-facts.mjs from ${TASKS_JSON}
  (server trace tools/list measurements, tokensMeasured: true).
  Tokenizer: ${tokenizerName} ${tokenizerEncoding}@${tokenizerVersion}.
  Do not edit by hand: run \`bun run check:facts --write\`.
*/
export interface MeasuredSchemaTokens {
  tools: number
  tokens: number
  tokenizer: string
  tokenizerEncoding: string
  tokenizerVersion: string
}

export const MEASURED_SCHEMA_TOKENS: Record<string, MeasuredSchemaTokens> = {
${PROFILE_ORDER.map((id) => {
  const row = measuredSchema[id]
  const tokens = Number(row?.tokens)
  const ok = row?.tokensMeasured === true && Number.isFinite(tokens) && tokens > 0
  return ok
    ? `  ${id}: { tools: ${Number(row.tools)}, tokens: ${tokens}, tokenizer: ${JSON.stringify(String(row.tokenizer ?? tokenizerName))}, tokenizerEncoding: ${JSON.stringify(String(row.tokenizerEncoding ?? tokenizerEncoding))}, tokenizerVersion: ${JSON.stringify(String(row.tokenizerVersion ?? tokenizerVersion))} },`
    : `  // ${id}: not measured`
}).join('\n')}
}
`

const generatedCost = `/*
  Generated by scripts/check-facts.mjs from
  ${SNAPSHOT} (tools/list schema cost per profile, measured) and
  ${TASKS_JSON} (measured server trace tokens). Tokenizer: ${tokenizerName} ${tokenizerEncoding}@${tokenizerVersion}.
  Do not edit by hand: run \`bun run check:facts --write\` after a profile or measurement changes.
*/
export type CostProfileId = ${PROFILE_ORDER.map((id) => `'${id}'`).join(' | ')}
export type CostProfile = { id: CostProfileId; tools: number; tokens: number; measured: boolean }
export type TaskCostId = 'gateway' | 'coding' | 'full'
export type TaskCost = { id: TaskCostId; tokens: number; max: number }

export const COST_PROFILES: CostProfile[] = [
${profileCosts.map((row) => `  { id: '${row.id}', tools: ${row.tools}, tokens: ${row.tokens}, measured: ${row.measured} },`).join('\n')}
]

export const TASK_COSTS: TaskCost[] = [
${taskCosts.map((row) => `  { id: '${row.id}', tokens: ${row.tokens}, max: ${row.max} },`).join('\n')}
]

export const TASK_FACTS: {
  queries: number
  ratio: number | null
  measuredAt: string
  missing: string[]
  tokenizer: string
  tokenizerEncoding: string
  tokenizerVersion: string
  measured: boolean
} = {
  queries: ${Number.isFinite(taskQueries) ? taskQueries : 0},
  ratio: ${taskRatio === null ? 'null' : taskRatio},
  measuredAt: ${JSON.stringify(taskMeasuredAt)},
  missing: ${JSON.stringify(taskMissing)},
  tokenizer: ${JSON.stringify(tokenizerName)},
  tokenizerEncoding: ${JSON.stringify(tokenizerEncoding)},
  tokenizerVersion: ${JSON.stringify(tokenizerVersion)},
  measured: ${Boolean(taskDataOk)},
}
`

/*
  Calculator evidence: the site calculator and its source note read these
  numbers from src/calculator-evidence.generated.ts, which is generated here
  from eval.json and tasks.json so a stale copy cannot survive check:facts.
  The discovery schema estimates are checked twice: eval.json against the
  current snapshot (ceil(chars/4) over the normalized tool list) and the
  generated tool-discovery.md table against eval.json.
*/
const snapshotEstimate = (tools) => Math.ceil(JSON.stringify(tools ?? []).length / 4)
const evalDiscovery = evalJson?.discovery ?? {}
const snapshotGatewayEstimate = snapshotEstimate(snapshot.profiles?.gateway?.tools)
const snapshotFullEstimate = snapshotEstimate(snapshot.profiles?.full?.tools)
const formatUs = (value) => Number(value).toLocaleString('en-US')
const discoveryProblems = []
if (evalDiscovery.gateway?.schemaTokens !== snapshotGatewayEstimate) {
  discoveryProblems.push(
    `eval.json gateway schemaTokens ${evalDiscovery.gateway?.schemaTokens} != snapshot estimate ${snapshotGatewayEstimate}`,
  )
}
if (evalDiscovery.full?.schemaTokens !== snapshotFullEstimate) {
  discoveryProblems.push(
    `eval.json full schemaTokens ${evalDiscovery.full?.schemaTokens} != snapshot estimate ${snapshotFullEstimate}`,
  )
}
const expectedDiscoveryRows = [
  `| Tools in tools/list | ${evalDiscovery.gatewayTools} | ${evalDiscovery.fullTools} |`,
  `| tools/list schema tokens | ${formatUs(evalDiscovery.gateway?.schemaTokens)} | ${formatUs(evalDiscovery.full?.schemaTokens)} |`,
  `| Average tokens per scenario | ${formatUs(evalDiscovery.gateway?.avgScenarioTokens)} | ${formatUs(evalDiscovery.full?.avgScenarioTokens)} |`,
]
for (const row of expectedDiscoveryRows) {
  if (!toolDiscoveryDoc.includes(row)) discoveryProblems.push(`tool-discovery.md is missing "${row}"`)
}
const discoveryOk = discoveryProblems.length === 0
/*
  Guard: the generated control9 paragraph in tool-discovery.md and eval.md must
  carry the measured control9 numbers from eval.json, so prose cannot drift from
  the fresh measurement.
*/
const controlDocProblems = []
const evalControls = Array.isArray(evalJson?.controls) ? evalJson.controls : []
const evalControl9 = evalControls.find((item) => item.id === 'control9')
const control9Metrics = evalControl9?.report?.metrics
if (!control9Metrics || !Number.isFinite(control9Metrics.total)) {
  controlDocProblems.push('eval.json control9 metrics are missing')
} else {
  const misses = Array.isArray(control9Metrics.misses) ? control9Metrics.misses.length : 0
  const hits = control9Metrics.total - misses
  const control9Line = `top-1 ${control9Metrics.top1.toFixed(3)} (${hits}/${control9Metrics.total}), top-3 ${control9Metrics.top3.toFixed(3)}, MRR ${control9Metrics.mrr.toFixed(3)}, no-tool ${control9Metrics.noToolCorrect}/${control9Metrics.noToolTotal}, ${misses} ${misses === 1 ? 'miss' : 'misses'}`
  const evalMdDoc = await read(EVAL_DOC)
  if (!toolDiscoveryDoc.includes(control9Line))
    controlDocProblems.push(`tool-discovery.md control9 line does not match eval.json: expected "${control9Line}"`)
  if (!evalMdDoc.includes(control9Line))
    controlDocProblems.push(`eval.md control9 line does not match eval.json: expected "${control9Line}"`)
}
const controlDocsOk = controlDocProblems.length === 0
const calculatorGateway = profileCosts.find((row) => row.id === 'gateway')
const calculatorFull = profileCosts.find((row) => row.id === 'full')
const generatedCalculatorEvidence = `/*
  Generated by scripts/check-facts.mjs from ${EVAL_JSON} (hard-query discovery
  reference), ${TOOL_DISCOVERY_MD} (same numbers in the generated page) and
  ${TASKS_JSON} (measured tools/list schema tokens).
  The site calculator and charts read numbers from generated data only.
  Do not edit by hand: run \`bun run check:facts --write\` after eval:agent-ux or
  a profile measurement changes.
*/
export const CALCULATOR_EVIDENCE = {
  facts: { tools: ${toolCount}, groups: ${groups.length}, profiles: ${profiles.length} },
  schemaRange: {
    gateway: ${calculatorGateway?.tokens ?? 0},
    full: ${calculatorFull?.tokens ?? 0},
  },
  hardQueries: {
    queries: ${Number(evalDiscovery.queries ?? 0)},
    generatedAt: ${JSON.stringify(String(evalJson?.generatedAt ?? '').slice(0, 10))},
    schemaOnly: {
      gateway: ${Number(evalDiscovery.gateway?.schemaTokens ?? 0)},
      full: ${Number(evalDiscovery.full?.schemaTokens ?? 0)},
    },
    averageTask: {
      gateway: ${Number(evalDiscovery.gateway?.avgScenarioTokens ?? 0)},
      full: ${Number(evalDiscovery.full?.avgScenarioTokens ?? 0)},
    },
  },
  measuredAt: ${JSON.stringify(String(tasksJson?.generatedAt ?? '').slice(0, 10))},
  tokenizer: ${JSON.stringify(`${tokenizerName} ${tokenizerEncoding}@${tokenizerVersion}`)},
  files: {
    tasks: 'console/docs/proof-agent-ux/tasks.json',
    discovery: 'console/docs/tool-discovery.md',
    eval: 'console/docs/proof-agent-ux/eval.json',
  },
} as const
`

/*
  Search accuracy section data: the blind first run of each fresh measurement
  set (control4-control12) and the after-fix reruns, sealed separately so the
  page never presents a regression rerun as a first-run result. First-run
  numbers come from the committed reports (console/docs/agent-ux.md and
  console/docs/proof-agent-ux/eval.md); query totals, language coverage, no-tool
  totals, typo counts and the frozen SHA-256 checksums come from the query files,
  control.json and control12.json. The combined row is recomputed from all sets
  in control.json. check-facts seals every value and regenerates
  src/accuracy-data.ts, so the charts cannot drift from the repository.
*/
const ACCURACY_IDS = [
  'control4',
  'control5',
  'control6',
  'control7',
  'control8',
  'control9',
  'control10',
  'control11',
  'control12',
]
const accuracyDocTexts = {
  agentUx: await read(AGENT_UX_DOC),
  eval: await read(EVAL_DOC),
}
const controlJson = JSON.parse(await read(CONTROL_JSON))
const controlSets = Array.isArray(controlJson.sets) ? controlJson.sets : []
const control12Json = JSON.parse(await read(CONTROL12_JSON))
const control12Md = await read(CONTROL12_MD)
const round3 = (value) => Number(Number(value).toFixed(3))
const round4 = (value) => Number(Number(value).toFixed(4))
const mdParagraphs = (doc) =>
  doc
    .split(/\n\s*\n/)
    .map((part) => part.replace(/\s+/g, ' ').trim())
    .filter(Boolean)
const firstRunFromDoc = (doc, id, requireNoTool = true) => {
  const marker = `\`${id}\``
  let para = mdParagraphs(doc).find((part) => part.startsWith(marker))
  if (!para) {
    for (const part of mdParagraphs(doc)) {
      const index = part.indexOf(marker)
      if (index < 0) continue
      const tail = part.slice(index)
      if (/(?:measured top-1|first run was top-1|first-run result: top-1)/i.test(tail)) {
        para = tail
        break
      }
    }
  }
  if (!para) throw new Error(`first-run accuracy paragraph for ${id} was not found`)
  const top1Text = para.match(/(?:measured top-1|first run was top-1|first-run result: top-1)\s+([0-9]+(?:\.[0-9]+)?)/i)?.[1]
  const top3Text = para.match(/top-3\s+([0-9]+(?:\.[0-9]+)?)/i)?.[1]
  const mrrText = para.match(/MRR\s+([0-9]+(?:\.[0-9]+)?)/i)?.[1]
  const noTool = para.match(/no-tool\s+(\d+)\/(\d+)/i)
  if (!top1Text || !top3Text || !mrrText || (requireNoTool && !noTool)) {
    throw new Error(`first-run top-1, top-3, MRR or no-tool value for ${id} was not found`)
  }
  return {
    top1: Number(top1Text),
    top3: Number(top3Text),
    mrr: Number(mrrText),
    noToolCorrect: noTool ? Number(noTool[1]) : null,
    noToolTotal: noTool ? Number(noTool[2]) : null,
  }
}
const accuracyProblems = []
const accuracyRows = []
const control12Date = typeof control12Json.generatedAt === 'string' ? control12Json.generatedAt.slice(0, 10) : ''
for (const id of ACCURACY_IDS) {
  const number = id.replace('control', '')
  const isControl12 = id === 'control12'
  const queryPath = `console/scripts/agent-ux-control${number}-queries.json`
  const sidecarPath = `${queryPath}.sha256`
  const queryRaw = await read(queryPath)
  const queryDoc = JSON.parse(queryRaw)
  const list = Array.isArray(queryDoc.queries) ? queryDoc.queries : []
  const controlSet = controlSets.find((set) => set.id === id)
  const expected = firstRunFromDoc(accuracyDocTexts.eval, id, false)
  const fromAgentDoc = firstRunFromDoc(accuracyDocTexts.agentUx, id)
  const sidecarHash = (await read(sidecarPath)).trim().split(/\s+/)[0]
  const computedHash = createHash('sha256').update(queryRaw).digest('hex')
  const queries = list.length
  const noTool = list.filter(
    (q) =>
      String(q?.kind ?? '').includes('no_tool') ||
      (Array.isArray(q?.tags) && q.tags.includes('no_tool')) ||
      (Array.isArray(q?.expected) && q.expected.length === 0),
  ).length
  const typos = list.filter(
    (q) => (Array.isArray(q?.tags) && q.tags.includes('typo')) || String(q?.kind ?? '').includes('typo'),
  ).length
  const langs = new Set(list.map((q) => q?.lang))
  const allLangs = ['en', 'de', 'es', 'fr', 'uk', 'pl'].every((code) => langs.has(code)) && langs.size === 6
  const date =
    typeof queryDoc.frozenAt === 'string' ? queryDoc.frozenAt : isControl12 ? control12Date : ''
  const hits = Math.round(expected.top1 * queries)
  const metrics = controlSet?.metrics ?? {}
  const afterFix = {
    top1: round3(metrics.top1 ?? NaN),
    top3: round3(metrics.top3 ?? NaN),
    mrr: round3(metrics.mrr ?? NaN),
    noToolCorrect: metrics.noToolCorrect ?? 0,
    noToolTotal: metrics.noToolTotal ?? 0,
  }
  if (!isControl12 && typeof queryDoc.role === 'string' && queryDoc.role !== 'measurement')
    accuracyProblems.push(`${id}: role ${queryDoc.role} is not measurement`)
  if (!isControl12 && queryDoc.role === undefined) accuracyProblems.push(`${id}: query file has no measurement role`)
  if (controlSet?.role !== 'measurement') accuracyProblems.push(`${id}: control.json role ${controlSet?.role} is not measurement`)
  if (controlSet?.queries !== queries) accuracyProblems.push(`${id}: control.json queries ${controlSet?.queries} != ${queries}`)
  if (controlSet?.file !== `scripts/agent-ux-control${number}-queries.json`)
    accuracyProblems.push(`${id}: control.json file ${controlSet?.file} is not the frozen query file`)
  if (!sidecarHash || sidecarHash !== computedHash) accuracyProblems.push(`${id}: sidecar sha256 does not match the query file`)
  if (controlSet?.sha256 !== computedHash) accuracyProblems.push(`${id}: control.json sha256 does not match the query file`)
  if (expected.top1 !== fromAgentDoc.top1) accuracyProblems.push(`${id}: first-run top-1 differs between eval.md and agent-ux.md`)
  if (expected.top3 !== fromAgentDoc.top3) accuracyProblems.push(`${id}: first-run top-3 differs between eval.md and agent-ux.md`)
  if (expected.mrr !== fromAgentDoc.mrr) accuracyProblems.push(`${id}: first-run MRR differs between eval.md and agent-ux.md`)
  if (expected.noToolTotal !== null && (expected.noToolCorrect !== fromAgentDoc.noToolCorrect || expected.noToolTotal !== fromAgentDoc.noToolTotal))
    accuracyProblems.push(`${id}: first-run no-tool differs between eval.md and agent-ux.md`)
  if (fromAgentDoc.noToolTotal !== noTool) accuracyProblems.push(`${id}: no-tool total ${fromAgentDoc.noToolTotal} != ${noTool} query requests`)
  if (fromAgentDoc.noToolCorrect !== null && (fromAgentDoc.noToolCorrect < 0 || fromAgentDoc.noToolCorrect > noTool))
    accuracyProblems.push(`${id}: no-tool correct ${fromAgentDoc.noToolCorrect} is out of range for ${noTool} requests`)
  if (!Number.isFinite(expected.top1) || expected.top1 <= 0 || expected.top1 > 1) accuracyProblems.push(`${id}: top-1 ${expected.top1} is out of range`)
  if (!Number.isFinite(expected.top3) || expected.top3 < expected.top1 || expected.top3 > 1)
    accuracyProblems.push(`${id}: top-3 ${expected.top3} is out of range`)
  if (!Number.isFinite(expected.mrr) || expected.mrr < 0 || expected.mrr > 1) accuracyProblems.push(`${id}: MRR ${expected.mrr} is out of range`)
  if (queries <= 0 || round3(hits / queries) !== expected.top1) accuracyProblems.push(`${id}: first-run top-1 ${expected.top1} does not match ${hits}/${queries}`)
  if (!allLangs) accuracyProblems.push(`${id}: expected all six languages, got ${[...langs].join(', ')}`)
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) accuracyProblems.push(`${id}: frozenAt date ${date || '(missing)'} is not ISO`)
  validateQualityMetrics(`${id}: after-fix`, { ...metrics, total: queries }, accuracyProblems)
  if (isControl12) {
    accuracyProblems.push(
      ...validateControl12Report(control12Json, {
        sha256: computedHash,
        queryCount: queries,
        noToolTotal: noTool,
        noToolCorrect: fromAgentDoc.noToolCorrect,
        docsFirst: expected,
        expectedAfterFix: afterFix,
        combinedExpected: controlJson.combined,
      }).map((problem) => `control12: ${problem}`),
    )
    const mdFirst = `top-1: ${expected.top1.toFixed(3)} (${hits}/${queries}) | top-3: ${expected.top3.toFixed(3)} | MRR: ${expected.mrr.toFixed(3)} | no-tool: ${fromAgentDoc.noToolCorrect}/${fromAgentDoc.noToolTotal}`
    const mdAfter = `top-1: ${afterFix.top1.toFixed(3)} (${Math.round(afterFix.top1 * queries)}/${queries}) | top-3: ${afterFix.top3.toFixed(3)} | MRR: ${afterFix.mrr.toFixed(3)} | no-tool: ${afterFix.noToolCorrect}/${afterFix.noToolTotal}`
    if (!control12Md.includes(mdFirst)) accuracyProblems.push(`control12.md: missing first-run line "${mdFirst}"`)
    if (!control12Md.includes(mdAfter)) accuracyProblems.push(`control12.md: missing after-fix line "${mdAfter}"`)
    if (typeof control12Json.generatedAt === 'string' && !control12Md.includes(control12Json.generatedAt))
      accuracyProblems.push('control12.md: generatedAt does not match control12.json')
  }
  accuracyRows.push({
    id,
    queries,
    hits,
    top1: expected.top1,
    top3: expected.top3,
    mrr: expected.mrr,
    noTool,
    noToolCorrect: fromAgentDoc.noToolCorrect ?? 0,
    noToolTotal: fromAgentDoc.noToolTotal ?? noTool,
    typos,
    languages: langs.size,
    date,
    baseline: {
      top1: expected.top1,
      top3: expected.top3,
      mrr: expected.mrr,
      noToolCorrect: fromAgentDoc.noToolCorrect ?? 0,
      noToolTotal: fromAgentDoc.noToolTotal ?? noTool,
    },
    afterFix,
  })
}
const accuracyOk = accuracyProblems.length === 0
const accuracyDate = accuracyRows.reduce((latest, row) => (row.date > latest ? row.date : latest), '')
const accuracyTotalQueries = accuracyRows.reduce((sum, row) => sum + row.queries, 0)
const accuracyFirst = accuracyRows[0]?.top1 ?? 0
const accuracyLast = accuracyRows[accuracyRows.length - 1]?.top1 ?? 0
const accuracyGain = round3((accuracyRows[accuracyRows.length - 1]?.afterFix.top1 ?? 0) - accuracyLast)
const accuracyNoTool = accuracyRows.map((row) => row.noTool)
const accuracyTypos = accuracyRows.map((row) => row.typos)
const accuracyControl12Row = accuracyRows.find((row) => row.id === 'control12')
const combinedQueryTotal = controlSets.reduce((sum, set) => sum + (Number.isInteger(set.queries) ? set.queries : 0), 0)
const combinedHits = controlSets.reduce(
  (sum, set) => sum + (Number.isInteger(set.queries) ? set.queries - (Array.isArray(set.metrics?.misses) ? set.metrics.misses.length : 0) : 0),
  0,
)
const combinedTop3Hits = controlSets.reduce(
  (sum, set) => sum + (Number.isFinite(set.metrics?.top3) && Number.isInteger(set.queries) ? Math.round(set.metrics.top3 * set.queries) : 0),
  0,
)
const combinedMrrSum = controlSets.reduce(
  (sum, set) => sum + (Number.isFinite(set.metrics?.mrr) && Number.isInteger(set.queries) ? set.metrics.mrr * set.queries : 0),
  0,
)
const combinedNoToolCorrect = controlSets.reduce((sum, set) => sum + (set.metrics?.noToolCorrect ?? 0), 0)
const combinedNoToolTotal = controlSets.reduce((sum, set) => sum + (set.metrics?.noToolTotal ?? 0), 0)
const combinedMisses = combinedQueryTotal - combinedHits
const reportedCombined = controlJson.combined
if (!reportedCombined || typeof reportedCombined !== 'object') {
  accuracyProblems.push('control.json: combined row is missing')
} else {
  if (reportedCombined.queries !== combinedQueryTotal)
    accuracyProblems.push(`combined: queries ${reportedCombined.queries} != ${combinedQueryTotal}`)
  if (combinedQueryTotal <= 0 || round4(combinedHits / combinedQueryTotal) !== reportedCombined.top1)
    accuracyProblems.push(`combined: top1 ${reportedCombined.top1} != ${round4(combinedHits / combinedQueryTotal)}`)
  if (combinedQueryTotal <= 0 || round4(combinedTop3Hits / combinedQueryTotal) !== reportedCombined.top3)
    accuracyProblems.push(`combined: top3 ${reportedCombined.top3} != ${round4(combinedTop3Hits / combinedQueryTotal)}`)
  if (combinedQueryTotal <= 0 || round4(combinedMrrSum / combinedQueryTotal) !== reportedCombined.mrr)
    accuracyProblems.push(`combined: mrr ${reportedCombined.mrr} != ${round4(combinedMrrSum / combinedQueryTotal)}`)
  if (reportedCombined.noToolCorrect !== combinedNoToolCorrect)
    accuracyProblems.push(`combined: noToolCorrect ${reportedCombined.noToolCorrect} != ${combinedNoToolCorrect}`)
  if (reportedCombined.noToolTotal !== combinedNoToolTotal)
    accuracyProblems.push(`combined: noToolTotal ${reportedCombined.noToolTotal} != ${combinedNoToolTotal}`)
  if (reportedCombined.misses !== combinedMisses)
    accuracyProblems.push(`combined: misses ${reportedCombined.misses} != ${combinedMisses}`)
}
const accuracyCombined = {
  sets: controlSets.length,
  queries: combinedQueryTotal,
  top1: combinedQueryTotal ? round3(combinedHits / combinedQueryTotal) : 0,
  top3: combinedQueryTotal ? round3(combinedTop3Hits / combinedQueryTotal) : 0,
  mrr: combinedQueryTotal ? round3(combinedMrrSum / combinedQueryTotal) : 0,
  noToolCorrect: combinedNoToolCorrect,
  noToolTotal: combinedNoToolTotal,
  misses: combinedMisses,
}
const metricSetLiteral = (metrics) =>
  `{ top1: ${metrics.top1}, top3: ${metrics.top3}, mrr: ${metrics.mrr}, noToolCorrect: ${metrics.noToolCorrect}, noToolTotal: ${metrics.noToolTotal} }`
const generatedAccuracy = `/*
  Generated by scripts/check-facts.mjs from ${AGENT_UX_DOC},
  ${EVAL_DOC}, ${CONTROL_JSON}, ${CONTROL12_JSON}, ${CONTROL12_MD} and the frozen
  query files console/scripts/agent-ux-control{4,5,6,7,8,9,10,11,12}-queries.json.
  Each set keeps its blind first-run baseline and its after-fix regression rerun
  in separate fields; the page never presents an after-fix value as first-run
  results. The combined row aggregates current (after-fix) metrics from all
  ${accuracyCombined.sets} sets in control.json and is informational.
  Do not edit by hand: run \`bun run check:facts --write\` after a measurement changes.
*/
export type AccuracySetId = ${ACCURACY_IDS.map((id) => `'${id}'`).join(' | ')}
export type AccuracyMetricSet = { top1: number; top3: number; mrr: number; noToolCorrect: number; noToolTotal: number }
export type AccuracySet = {
  id: AccuracySetId
  queries: number
  hits: number
  top1: number
  top3: number
  mrr: number
  noTool: number
  noToolCorrect: number
  noToolTotal: number
  typos: number
  languages: number
  date: string
  baseline: AccuracyMetricSet
  afterFix: AccuracyMetricSet
}

export const ACCURACY_SETS: AccuracySet[] = [
${accuracyRows.map((row) => `  { id: '${row.id}', queries: ${row.queries}, hits: ${row.hits}, top1: ${row.top1}, top3: ${row.top3}, mrr: ${row.mrr}, noTool: ${row.noTool}, noToolCorrect: ${row.noToolCorrect}, noToolTotal: ${row.noToolTotal}, typos: ${row.typos}, languages: ${row.languages}, date: ${JSON.stringify(row.date)}, baseline: ${metricSetLiteral(row.baseline)}, afterFix: ${metricSetLiteral(row.afterFix)} },`).join('\n')}
]

export const ACCURACY_CONTROL12: {
  id: 'control12'
  queries: number
  hits: number
  date: string
  file: string
  sha256: string
  baseline: AccuracyMetricSet
  afterFix: AccuracyMetricSet
} = {
  id: 'control12',
  queries: ${accuracyControl12Row?.queries ?? 0},
  hits: ${accuracyControl12Row?.hits ?? 0},
  date: ${JSON.stringify(accuracyControl12Row?.date ?? '')},
  file: ${JSON.stringify(control12Json.firstRun?.file ?? '')},
  sha256: ${JSON.stringify(control12Json.firstRun?.sha256 ?? '')},
  baseline: ${metricSetLiteral(accuracyControl12Row?.baseline ?? { top1: 0, top3: 0, mrr: 0, noToolCorrect: 0, noToolTotal: 0 })},
  afterFix: ${metricSetLiteral(accuracyControl12Row?.afterFix ?? { top1: 0, top3: 0, mrr: 0, noToolCorrect: 0, noToolTotal: 0 })},
}

export const ACCURACY_COMBINED: {
  sets: number
  queries: number
  top1: number
  top3: number
  mrr: number
  noToolCorrect: number
  noToolTotal: number
  misses: number
} = {
  sets: ${accuracyCombined.sets},
  queries: ${accuracyCombined.queries},
  top1: ${accuracyCombined.top1},
  top3: ${accuracyCombined.top3},
  mrr: ${accuracyCombined.mrr},
  noToolCorrect: ${accuracyCombined.noToolCorrect},
  noToolTotal: ${accuracyCombined.noToolTotal},
  misses: ${accuracyCombined.misses},
}

export const ACCURACY_FACTS: {
  measuredAt: string
  sets: number
  totalQueries: number
  languages: number
  first: number
  last: number
  gain: number
  latestAfterFix: number
  latestNoToolCorrect: number
  latestNoToolTotal: number
  noToolMin: number
  noToolMax: number
  typoMin: number
  typoMax: number
  combinedSets: number
  combinedQueries: number
  combinedTop1: number
  combinedTop3: number
  combinedMrr: number
  combinedNoToolCorrect: number
  combinedNoToolTotal: number
  measured: boolean
} = {
  measuredAt: ${JSON.stringify(accuracyDate)},
  sets: ${accuracyRows.length},
  totalQueries: ${accuracyTotalQueries},
  languages: ${Math.max(...accuracyRows.map((row) => row.languages), 0)},
  first: ${accuracyFirst},
  last: ${accuracyLast},
  gain: ${accuracyGain},
  latestAfterFix: ${accuracyRows[accuracyRows.length - 1]?.afterFix.top1 ?? 0},
  latestNoToolCorrect: ${accuracyRows[accuracyRows.length - 1]?.noToolCorrect ?? 0},
  latestNoToolTotal: ${accuracyRows[accuracyRows.length - 1]?.noToolTotal ?? 0},
  noToolMin: ${accuracyNoTool.length ? Math.min(...accuracyNoTool) : 0},
  noToolMax: ${accuracyNoTool.length ? Math.max(...accuracyNoTool) : 0},
  typoMin: ${accuracyTypos.length ? Math.min(...accuracyTypos) : 0},
  typoMax: ${accuracyTypos.length ? Math.max(...accuracyTypos) : 0},
  combinedSets: ${accuracyCombined.sets},
  combinedQueries: ${accuracyCombined.queries},
  combinedTop1: ${accuracyCombined.top1},
  combinedTop3: ${accuracyCombined.top3},
  combinedMrr: ${accuracyCombined.mrr},
  combinedNoToolCorrect: ${accuracyCombined.noToolCorrect},
  combinedNoToolTotal: ${accuracyCombined.noToolTotal},
  measured: ${accuracyOk},
}
`

/*
  Usage learning section data: the R54 simulation report in
  console/docs/proof-agent-ux/usage-learning.json, sealed against the committed
  Markdown reports. check-facts validates the stream shape, every chunk value,
  the overall and baseline totals, the no-drop check on control1-control8 and
  the hard set, and the documented pin limit and decay half-life, then
  regenerates src/learning-data.ts. It is a simulation on a local stream, not
  live user traffic, and the generated comment says so.
*/
const USAGE_LEARNING_QUERIES = 200
const USAGE_LEARNING_CALLS = 300
const USAGE_LEARNING_CHUNKS = 10
const USAGE_LEARNING_PER_CHUNK = 20
const learningProblems = []
const usageLearningJson = JSON.parse(await read(USAGE_LEARNING_JSON))
const usageLearningMd = await read(USAGE_LEARNING_MD)
const usageLearningDoc = await read(USAGE_LEARNING_DOC)
const usageLearningMdFlat = usageLearningMd.replace(/\s+/g, ' ')
const usageLearningDocFlat = usageLearningDoc.replace(/\s+/g, ' ')
const learningStream = usageLearningJson?.stream ?? {}
const learningChunksRaw = Array.isArray(usageLearningJson?.chunks) ? usageLearningJson.chunks : []
const learningTotals = usageLearningJson?.totals ?? {}
const learningControls = Array.isArray(usageLearningJson?.controlSets) ? usageLearningJson.controlSets : []
const learningHard = usageLearningJson?.hard ?? {}
const learningTokenReport = usageLearningJson?.tokenReport ?? {}
const learningGeneratedAt = typeof usageLearningJson?.generatedAt === 'string' ? usageLearningJson.generatedAt : ''
if (!learningGeneratedAt || Number.isNaN(Date.parse(learningGeneratedAt)))
  learningProblems.push(`generatedAt ${learningGeneratedAt || '(missing)'} is not an ISO date`)
if (Number(learningStream.queries) !== USAGE_LEARNING_QUERIES)
  learningProblems.push(`stream queries ${learningStream.queries} != ${USAGE_LEARNING_QUERIES}`)
if (Number(learningStream.calls) !== USAGE_LEARNING_CALLS)
  learningProblems.push(`stream calls ${learningStream.calls} != ${USAGE_LEARNING_CALLS}`)
if (Number(learningStream.chunks) !== USAGE_LEARNING_CHUNKS)
  learningProblems.push(`stream chunks ${learningStream.chunks} != ${USAGE_LEARNING_CHUNKS}`)
if (Number(learningStream.queriesPerChunk) !== USAGE_LEARNING_PER_CHUNK)
  learningProblems.push(`stream queriesPerChunk ${learningStream.queriesPerChunk} != ${USAGE_LEARNING_PER_CHUNK}`)
if (learningChunksRaw.length !== USAGE_LEARNING_CHUNKS)
  learningProblems.push(`chunks length ${learningChunksRaw.length} != ${USAGE_LEARNING_CHUNKS}`)
const learningMdRows = [
  ...usageLearningMd.matchAll(/^\|\s*(\d+)\s*\|\s*([\d.]+)%\s*\|\s*[\d.]+%\s*\|\s*[\d.]+\s*\|\s*(\d+)\/(\d+)\s*\|\s*$/gm),
]
if (learningMdRows.length !== learningChunksRaw.length)
  learningProblems.push(`usage-learning.md table has ${learningMdRows.length} chunk rows, JSON has ${learningChunksRaw.length}`)
const learningCanonical = /up to (\d+) pinned entries/.exec(usageLearningDocFlat)?.[1]
const learningPinTable = /\|\s*`AGENT_ENV_USAGE_PIN_LIMIT`\s*\|\s*`(\d+)`\s*\|/.exec(usageLearningDocFlat)?.[1]
const learningDecayTable = /\|\s*`AGENT_ENV_USAGE_RANKING_DECAY_MS`\s*\|\s*`(\d+)`\s*\((\d+) days\)\s*\|/.exec(usageLearningDocFlat)
const learningPinLimit = Number(learningPinTable ?? learningCanonical)
const learningDecayDays = Number(learningDecayTable?.[2])
const learningDecayMs = Number(learningDecayTable?.[1])
if (!Number.isFinite(learningPinLimit) || learningPinLimit <= 0)
  learningProblems.push(`pinned tool limit ${learningPinLimit} is not positive`)
else if (Number(learningCanonical) !== learningPinLimit)
  learningProblems.push(`pinned tool limit doc ${learningCanonical} != table ${learningPinLimit}`)
if (!Number.isFinite(learningDecayDays) || learningDecayDays <= 0 || learningDecayMs !== learningDecayDays * 86400000)
  learningProblems.push(`decay half-life ${learningDecayMs} ms / ${learningDecayDays} days is not consistent`)
if (learningDecayDays > 0 && !usageLearningDocFlat.includes(`${learningDecayDays}-day half-life`))
  learningProblems.push(`usage-learning.md does not state the ${learningDecayDays}-day half-life`)
const learningChunkRows = []
let learningHits = 0
let learningTop1Sum = 0
let learningQueriesTotal = 0
for (const [index, chunk] of learningChunksRaw.entries()) {
  const number = Number(chunk?.chunk)
  const queries = Number(chunk?.queries)
  const top1 = Number(chunk?.top1)
  const hits = Number(chunk?.top1Hits)
  if (number !== index + 1) learningProblems.push(`chunk ${index + 1} has number ${chunk?.chunk}`)
  if (queries !== USAGE_LEARNING_PER_CHUNK)
    learningProblems.push(`chunk ${number}: queries ${queries} != ${USAGE_LEARNING_PER_CHUNK}`)
  if (!Number.isFinite(top1) || top1 < 0 || top1 > 1) learningProblems.push(`chunk ${number}: top1 ${top1} is out of range`)
  if (!Number.isInteger(hits) || hits < 0 || hits > queries) learningProblems.push(`chunk ${number}: top1Hits ${hits} is out of range`)
  if (queries > 0 && Number((hits / queries).toFixed(3)) !== top1)
    learningProblems.push(`chunk ${number}: top1 ${top1} does not match ${hits}/${queries}`)
  const pinned = Array.isArray(chunk?.pinned) ? chunk.pinned : []
  if (pinned.length > learningPinLimit)
    learningProblems.push(`chunk ${number}: ${pinned.length} pinned tools over the limit ${learningPinLimit}`)
  const mdRow = learningMdRows[index]
  if (mdRow) {
    if (Number(mdRow[1]) !== number) learningProblems.push(`chunk ${number}: md row ${mdRow[1]} is out of order`)
    if (Number(mdRow[2]) !== Number((top1 * 100).toFixed(1)))
      learningProblems.push(`chunk ${number}: md top1 ${mdRow[2]}% != JSON ${(top1 * 100).toFixed(1)}%`)
    if (Number(mdRow[3]) !== hits || Number(mdRow[4]) !== queries)
      learningProblems.push(`chunk ${number}: md hits ${mdRow[3]}/${mdRow[4]} != JSON ${hits}/${queries}`)
  }
  learningChunkRows.push({ chunk: number, queries, top1, hits })
  learningHits += hits
  learningQueriesTotal += queries
  learningTop1Sum += top1
}
const learningOverall = learningQueriesTotal > 0 ? Number((learningHits / learningQueriesTotal).toFixed(3)) : 0
const learningBaseline = Number(learningTotals.baselineTop1)
const learningFirst = learningChunkRows[0]?.top1 ?? 0
const learningLast = learningChunkRows[learningChunkRows.length - 1]?.top1 ?? 0
const learningGrowthPct = Number(((learningLast - learningFirst) * 100).toFixed(1))
const learningMean = learningChunkRows.length ? Number((learningTop1Sum / learningChunkRows.length).toFixed(3)) : 0
if (Number(learningTotals.top1) !== learningOverall)
  learningProblems.push(`totals top1 ${learningTotals.top1} != ${learningOverall}`)
if (learningMean !== learningOverall)
  learningProblems.push(`chunk mean ${learningMean} != overall ${learningOverall}`)
if (learningBaseline !== 0) learningProblems.push(`baseline top1 ${learningTotals.baselineTop1} is not 0`)
if (Number(learningTotals.firstChunkTop1) !== learningFirst)
  learningProblems.push(`totals firstChunkTop1 ${learningTotals.firstChunkTop1} != ${learningFirst}`)
if (Number(learningTotals.lastChunkTop1) !== learningLast)
  learningProblems.push(`totals lastChunkTop1 ${learningTotals.lastChunkTop1} != ${learningLast}`)
if (Number(learningTotals.growthPct) !== learningGrowthPct)
  learningProblems.push(`totals growthPct ${learningTotals.growthPct} != ${learningGrowthPct}`)
const learningReportTotals = learningTokenReport.reportTotals ?? {}
if (Number(learningReportTotals.top1) !== learningHits)
  learningProblems.push(`report top1 hits ${learningReportTotals.top1} != ${learningHits}`)
if (Number(learningReportTotals.queries) !== learningQueriesTotal)
  learningProblems.push(`report queries ${learningReportTotals.queries} != ${learningQueriesTotal}`)
if (Number(learningTokenReport.baselineTop1) !== learningBaseline)
  learningProblems.push(`report baselineTop1 ${learningTokenReport.baselineTop1} != ${learningBaseline}`)
const learningMisses = learningQueriesTotal - learningHits
if (Number(learningTokenReport.baselineMisses) !== learningQueriesTotal)
  learningProblems.push(`report baselineMisses ${learningTokenReport.baselineMisses} != ${learningQueriesTotal}`)
if (Number(learningTokenReport.learnedMisses) !== learningMisses)
  learningProblems.push(`report learnedMisses ${learningTokenReport.learnedMisses} != ${learningMisses}`)
const learningSavedBytes = Number(learningTokenReport.savedBytes)
const learningMaxBytes = Number(learningTokenReport.maxBytes)
const learningRetryTokens = Number(learningTokenReport.retryTokensAvoidedEstimate)
if (!Number.isFinite(learningSavedBytes) || learningSavedBytes <= 0) learningProblems.push(`savedBytes ${learningTokenReport.savedBytes} is not positive`)
if (!Number.isFinite(learningMaxBytes) || learningSavedBytes > learningMaxBytes)
  learningProblems.push(`savedBytes ${learningSavedBytes} is over the byte cap ${learningMaxBytes}`)
if (!Number.isFinite(learningRetryTokens) || learningRetryTokens < 0)
  learningProblems.push(`retry tokens estimate ${learningTokenReport.retryTokensAvoidedEstimate} is invalid`)
if (!usageLearningMd.includes(`${learningSavedBytes} bytes`) || !usageLearningMd.includes(`${learningMaxBytes})`))
  learningProblems.push('usage-learning.md state size does not match the JSON report')
if (!usageLearningMd.includes(`${learningRetryTokens} tokens`))
  learningProblems.push('usage-learning.md retry token estimate does not match the JSON report')
const learningControlIds = learningControls.map((row) => row?.id)
for (let number = 1; number <= 8; number += 1) {
  if (learningControlIds[number - 1] !== `control${number}`)
    learningProblems.push(`control set ${number} is missing from controlSets`)
}
for (const row of [...learningControls, { id: 'hard', ...learningHard }]) {
  const before = row?.before ?? {}
  const after = row?.after ?? {}
  if (Number(row?.deltaTop1) !== 0 || Number(row?.deltaTop3) !== 0 || Number(row?.deltaMrr) !== 0)
    learningProblems.push(`${row?.id}: delta top1/top3/MRR is not zero`)
  if (before.top1 !== after.top1 || before.top3 !== after.top3 || before.mrr !== after.mrr)
    learningProblems.push(`${row?.id}: before and after values differ`)
  if (row?.dropped !== false) learningProblems.push(`${row?.id}: dropped flag is not false`)
  if (!Number.isFinite(Number(before.total)) || Number(before.total) <= 0)
    learningProblems.push(`${row?.id}: query total ${before.total} is invalid`)
}
if (usageLearningJson?.noDropOnExisting !== true) learningProblems.push('noDropOnExisting is not true')
const learningHardQueries = Number(learningHard?.before?.total ?? 0)
const learningControlsCount = learningControls.length
const learningNoDrop = usageLearningJson?.noDropOnExisting === true && learningControlsCount === 8 && learningProblems.length === 0
const learningMdTotals = /Overall top-1 on the stream: ([\d.]+)% with learning vs ([\d.]+)% on the same 200 queries without usage data; chunk 1 ([\d.]+)% -> chunk 10 ([\d.]+)% \((\d+) percentage points\)/.exec(
  usageLearningMdFlat,
)
const learningExpectedPct = (value) => Number((value * 100).toFixed(1))
if (!learningMdTotals)
  learningProblems.push('usage-learning.md overall/chunk summary sentence was not found')
else {
  if (Number(learningMdTotals[1]) !== learningExpectedPct(learningOverall)) learningProblems.push(`md overall ${learningMdTotals[1]}% != ${learningExpectedPct(learningOverall)}%`)
  if (Number(learningMdTotals[2]) !== learningExpectedPct(learningBaseline)) learningProblems.push(`md baseline ${learningMdTotals[2]}% != ${learningExpectedPct(learningBaseline)}%`)
  if (Number(learningMdTotals[3]) !== learningExpectedPct(learningFirst)) learningProblems.push(`md first chunk ${learningMdTotals[3]}% != ${learningExpectedPct(learningFirst)}%`)
  if (Number(learningMdTotals[4]) !== learningExpectedPct(learningLast)) learningProblems.push(`md last chunk ${learningMdTotals[4]}% != ${learningExpectedPct(learningLast)}%`)
  if (Number(learningMdTotals[5]) !== learningGrowthPct) learningProblems.push(`md growth ${learningMdTotals[5]}pp != ${learningGrowthPct}pp`)
}
if (!usageLearningMdFlat.includes('The simulated stream uses 200 `tool_search` queries (10 chunks of 20) and 300 tool calls'))
  learningProblems.push('usage-learning.md stream shape sentence does not match 200 queries / 10 chunks of 20 / 300 calls')
if (!usageLearningMdFlat.includes(`Overall top-1 on the stream: ${learningExpectedPct(learningOverall).toFixed(1)}%`))
  learningProblems.push('usage-learning.md overall top-1 sentence does not match the JSON report')
if (!usageLearningMdFlat.includes('No drop on existing sets: **yes**.'))
  learningProblems.push('usage-learning.md does not confirm no drop on existing sets')
const learningDocSentence = `Top-1 grows from ${learningExpectedPct(learningFirst).toFixed(1)}% in chunk 1 to ${learningExpectedPct(learningLast).toFixed(1)}% in chunk 10 (${learningExpectedPct(learningOverall).toFixed(1)}% overall vs ${learningExpectedPct(learningBaseline).toFixed(1)}% without usage data)`
if (!usageLearningDocFlat.includes(learningDocSentence))
  learningProblems.push('usage-learning.md summary sentence in the docs differs from the report')
if (!usageLearningDocFlat.includes('runs a stream of 200 `tool_search` queries in 10 chunks of 20 and 300 tool calls'))
  learningProblems.push('console/docs/usage-learning.md stream shape sentence does not match the report')
const learningOk = learningProblems.length === 0

/*
  R63 next-step hint data: the simulation report in
  console/docs/proof-agent-ux/next-step.json, sealed against next-step.md and
  the R63 section of console/docs/usage-learning.md. check-facts validates the
  thresholds, the stream shape, the wrong-step and token arithmetic, every
  chunk row and the no-drop check, then regenerates NEXT_STEP_HINT in
  src/learning-data.ts. It is a simulation on a local stream, not live traffic.
*/
const NEXT_STEP_TASKS = 200
const NEXT_STEP_CHUNKS = 10
const NEXT_STEP_PER_CHUNK = 20
const NEXT_STEP_STEPS = 800
const nextStepProblems = []
const nextStepJson = JSON.parse(await read(NEXT_STEP_JSON))
const nextStepMd = await read(NEXT_STEP_MD)
const nextStepMdFlat = nextStepMd.replace(/\s+/g, ' ')
const nextStepGeneratedAt = typeof nextStepJson?.generatedAt === 'string' ? nextStepJson.generatedAt : ''
const nextStepDef = nextStepJson?.definition ?? {}
const nextStepStream = nextStepJson?.stream ?? {}
const nextStepComparison = nextStepJson?.comparison ?? {}
const nextStepBaseline = nextStepComparison?.baseline ?? {}
const nextStepHints = nextStepComparison?.hints ?? {}
const nextStepChunks = Array.isArray(nextStepJson?.chunks) ? nextStepJson.chunks : []
if (!nextStepGeneratedAt || Number.isNaN(Date.parse(nextStepGeneratedAt)))
  nextStepProblems.push(`generatedAt ${nextStepGeneratedAt || '(missing)'} is not an ISO date`)
const nextStepMinObs = Number(nextStepDef.minObservations)
const nextStepLeadRatio = Number(nextStepDef.leadRatio)
const nextStepMaxTools = Number(nextStepDef.maxHintTools)
const nextStepMinDoc = Number(/`AGENT_ENV_USAGE_HINT_MIN_OBSERVATIONS`\s*\|\s*`(\d+)`/.exec(usageLearningDocFlat)?.[1])
const nextStepRatioDoc = Number(/`AGENT_ENV_USAGE_HINT_LEAD_RATIO`\s*\|\s*`([\d.]+)`/.exec(usageLearningDocFlat)?.[1])
if (!Number.isFinite(nextStepMinObs) || nextStepMinObs < 1) nextStepProblems.push(`minObservations ${nextStepDef.minObservations} is invalid`)
if (nextStepMinDoc !== nextStepMinObs) nextStepProblems.push(`minObservations ${nextStepMinObs} != docs ${nextStepMinDoc}`)
if (!Number.isFinite(nextStepLeadRatio) || nextStepLeadRatio <= 1) nextStepProblems.push(`leadRatio ${nextStepDef.leadRatio} is invalid`)
if (nextStepRatioDoc !== nextStepLeadRatio) nextStepProblems.push(`leadRatio ${nextStepLeadRatio} != docs ${nextStepRatioDoc}`)
if (nextStepMaxTools !== 2) nextStepProblems.push(`maxHintTools ${nextStepDef.maxHintTools} != 2`)
if (nextStepDef.onlySuccessful !== true) nextStepProblems.push('onlySuccessful is not true')
if (nextStepDef.metaToolsSkipped !== true) nextStepProblems.push('metaToolsSkipped is not true')
if (Number(nextStepStream.evaluationTasks) !== NEXT_STEP_TASKS) nextStepProblems.push(`evaluationTasks ${nextStepStream.evaluationTasks} != ${NEXT_STEP_TASKS}`)
if (Number(nextStepStream.queries) !== NEXT_STEP_TASKS) nextStepProblems.push(`queries ${nextStepStream.queries} != ${NEXT_STEP_TASKS}`)
if (Number(nextStepStream.successfulSteps) !== NEXT_STEP_STEPS) nextStepProblems.push(`successfulSteps ${nextStepStream.successfulSteps} != ${NEXT_STEP_STEPS}`)
if (Number(nextStepStream.chunks) !== NEXT_STEP_CHUNKS || nextStepChunks.length !== NEXT_STEP_CHUNKS)
  nextStepProblems.push(`chunks ${nextStepStream.chunks}/${nextStepChunks.length} != ${NEXT_STEP_CHUNKS}`)
if (Number(nextStepStream.tasksPerChunk) !== NEXT_STEP_PER_CHUNK) nextStepProblems.push(`tasksPerChunk ${nextStepStream.tasksPerChunk} != ${NEXT_STEP_PER_CHUNK}`)
let nextStepTasksTotal = 0
let nextStepBaselineWrongSum = 0
let nextStepHintedWrongSum = 0
let nextStepRemovedSum = 0
let nextStepHintTokensSum = 0
let nextStepTokensSavedSum = 0
for (const [index, chunk] of nextStepChunks.entries()) {
  const number = Number(chunk?.chunk)
  const tasks = Number(chunk?.tasks)
  const baselineWrong = Number(chunk?.baselineWrong)
  const hintedWrong = Number(chunk?.hintedWrong)
  const removed = Number(chunk?.removed)
  if (number !== index + 1) nextStepProblems.push(`chunk ${index + 1} has number ${chunk?.chunk}`)
  if (tasks !== NEXT_STEP_PER_CHUNK) nextStepProblems.push(`chunk ${number}: tasks ${tasks} != ${NEXT_STEP_PER_CHUNK}`)
  if (!Number.isInteger(baselineWrong) || baselineWrong < 0) nextStepProblems.push(`chunk ${number}: baselineWrong ${chunk?.baselineWrong} is invalid`)
  if (!Number.isInteger(hintedWrong) || hintedWrong < 0) nextStepProblems.push(`chunk ${number}: hintedWrong ${chunk?.hintedWrong} is invalid`)
  if (removed !== baselineWrong - hintedWrong) nextStepProblems.push(`chunk ${number}: removed ${removed} != ${baselineWrong - hintedWrong}`)
  if (!Number.isInteger(Number(chunk?.hintTokens)) || Number(chunk?.hintTokens) < 0) nextStepProblems.push(`chunk ${number}: hintTokens ${chunk?.hintTokens} is invalid`)
  if (!Number.isFinite(Number(chunk?.tokensSaved))) nextStepProblems.push(`chunk ${number}: tokensSaved ${chunk?.tokensSaved} is invalid`)
  nextStepTasksTotal += tasks
  nextStepBaselineWrongSum += baselineWrong
  nextStepHintedWrongSum += hintedWrong
  nextStepRemovedSum += removed
  nextStepHintTokensSum += Number(chunk?.hintTokens)
  nextStepTokensSavedSum += Number(chunk?.tokensSaved)
}
if (nextStepTasksTotal !== NEXT_STEP_TASKS) nextStepProblems.push(`chunk tasks total ${nextStepTasksTotal} != ${NEXT_STEP_TASKS}`)
const nsWrongBefore = Number(nextStepBaseline.wrongSteps)
const nsWrongAfter = Number(nextStepHints.wrongSteps)
const nsWrongRemoved = Number(nextStepComparison.wrongStepsRemoved)
const nsWrongReductionPct = Number(nextStepComparison.wrongStepReductionPct)
const nsWrongTokensBefore = Number(nextStepBaseline.wrongTokens)
const nsWrongTokensAfter = Number(nextStepHints.wrongTokens)
const nsWrongTokensAvoided = Number(nextStepComparison.wrongTokensAvoided)
const nsHintOverhead = Number(nextStepComparison.hintOverheadTokens)
const nsHintTokens = Number(nextStepHints.hintTokens)
const nsTokensBefore = Number(nextStepBaseline.tokens)
const nsTokensAfter = Number(nextStepHints.tokens)
const nsTokensSaved = Number(nextStepComparison.tokensSaved)
const nsTokensSavedPct = Number(nextStepComparison.tokensSavedPct)
const nsHintsShown = Number(nextStepHints.hintsShown)
const nsHintsFollowed = Number(nextStepHints.hintsFollowed)
if (!Number.isInteger(nsWrongBefore) || nsWrongBefore <= 0) nextStepProblems.push(`baseline wrongSteps ${nextStepBaseline.wrongSteps} is invalid`)
if (!Number.isInteger(nsWrongAfter) || nsWrongAfter < 0 || nsWrongAfter > nsWrongBefore)
  nextStepProblems.push(`hinted wrongSteps ${nextStepHints.wrongSteps} is invalid`)
if (nsWrongBefore - nsWrongAfter !== nsWrongRemoved)
  nextStepProblems.push(`wrongStepsRemoved ${nsWrongRemoved} != ${nsWrongBefore - nsWrongAfter}`)
if (nsWrongBefore > 0 && nsWrongReductionPct !== Number(((nsWrongBefore - nsWrongAfter) / nsWrongBefore * 100).toFixed(2)))
  nextStepProblems.push(`wrongStepReductionPct ${nextStepComparison.wrongStepReductionPct} != computed`)
if (nsWrongBefore !== nextStepBaselineWrongSum) nextStepProblems.push(`wrong steps chunks sum ${nextStepBaselineWrongSum} != baseline ${nsWrongBefore}`)
if (nsWrongAfter !== nextStepHintedWrongSum) nextStepProblems.push(`wrong steps chunks sum ${nextStepHintedWrongSum} != hints ${nsWrongAfter}`)
if (nsWrongRemoved !== nextStepRemovedSum) nextStepProblems.push(`removed chunks sum ${nextStepRemovedSum} != ${nsWrongRemoved}`)
if (nsWrongTokensBefore - nsWrongTokensAfter !== nsWrongTokensAvoided)
  nextStepProblems.push(`wrongTokensAvoided ${nsWrongTokensAvoided} != ${nsWrongTokensBefore - nsWrongTokensAfter}`)
if (nsHintTokens !== nsHintOverhead) nextStepProblems.push(`hint overhead ${nsHintOverhead} != hints hintTokens ${nsHintTokens}`)
if (nsHintTokens !== nextStepHintTokensSum) nextStepProblems.push(`hint tokens chunks sum ${nextStepHintTokensSum} != ${nsHintTokens}`)
if (Number(nextStepBaseline.hintTokens) !== 0) nextStepProblems.push(`baseline hintTokens ${nextStepBaseline.hintTokens} != 0`)
const nextStepTokenTotal = (row) => Number(row.queryTokens) + Number(row.stepTokens) + Number(row.wrongTokens) + Number(row.hintTokens)
if (nextStepTokenTotal(nextStepBaseline) !== nsTokensBefore)
  nextStepProblems.push(`baseline token parts ${nextStepTokenTotal(nextStepBaseline)} != tokens ${nsTokensBefore}`)
if (nextStepTokenTotal(nextStepHints) !== nsTokensAfter)
  nextStepProblems.push(`hints token parts ${nextStepTokenTotal(nextStepHints)} != tokens ${nsTokensAfter}`)
if (nsTokensBefore - nsTokensAfter !== nsTokensSaved)
  nextStepProblems.push(`tokensSaved ${nsTokensSaved} != ${nsTokensBefore - nsTokensAfter}`)
if (nsWrongTokensAvoided - nsHintOverhead !== nsTokensSaved)
  nextStepProblems.push(`tokensSaved ${nsTokensSaved} != wrongTokensAvoided ${nsWrongTokensAvoided} - hint overhead ${nsHintOverhead}`)
if (nsTokensBefore > 0 && nsTokensSavedPct !== Number(((nsTokensBefore - nsTokensAfter) / nsTokensBefore * 100).toFixed(2)))
  nextStepProblems.push(`tokensSavedPct ${nextStepComparison.tokensSavedPct} != computed`)
if (nsTokensSaved !== nextStepTokensSavedSum) nextStepProblems.push(`tokens saved chunks sum ${nextStepTokensSavedSum} != ${nsTokensSaved}`)
if (!Number.isInteger(nsHintsShown) || nsHintsShown < 0 || !Number.isInteger(nsHintsFollowed) || nsHintsFollowed < 0 || nsHintsFollowed > nsHintsShown)
  nextStepProblems.push(`hint counters shown ${nextStepHints.hintsShown} followed ${nextStepHints.hintsFollowed} are invalid`)
if (nextStepJson?.noDropOnExisting !== true) nextStepProblems.push('noDropOnExisting is not true')
const nextStepNoDrop = nextStepJson?.noDropOnExisting === true && nextStepProblems.length === 0
const nextStepMdRow = (label) => {
  const match = new RegExp(`\\|\\s*${label}\\s*\\|\\s*([+\\-]?\\d+)\\s*\\|\\s*([+\\-]?\\d+)\\s*\\|\\s*([+\\-]?\\d+)\\s*\\|`).exec(nextStepMd)
  return match ? [Number(match[1]), Number(match[2]), Number(match[3])] : null
}
const nsMdWrong = nextStepMdRow('Wrong next steps')
const nsMdWrongTokens = nextStepMdRow('Wrong-step tokens')
const nsMdHintTokens = nextStepMdRow('Hint overhead tokens')
const nsMdTotalTokens = nextStepMdRow('Total task tokens \\(queries \\+ steps \\+ wrong steps \\+ hints\\)')
const nsMdMatches = (row, before, after, delta) => !!row && row[0] === before && row[1] === after && row[2] === delta
if (!nsMdMatches(nsMdWrong, nsWrongBefore, nsWrongAfter, -nsWrongRemoved))
  nextStepProblems.push('next-step.md wrong steps row does not match the JSON report')
if (!nsMdMatches(nsMdWrongTokens, nsWrongTokensBefore, nsWrongTokensAfter, -nsWrongTokensAvoided))
  nextStepProblems.push('next-step.md wrong-step tokens row does not match the JSON report')
if (!nsMdMatches(nsMdHintTokens, 0, nsHintTokens, nsHintOverhead))
  nextStepProblems.push('next-step.md hint overhead row does not match the JSON report')
if (!nsMdMatches(nsMdTotalTokens, nsTokensBefore, nsTokensAfter, -nsTokensSaved))
  nextStepProblems.push('next-step.md total tokens row does not match the JSON report')
if (!nextStepMdFlat.includes(`Wrong steps fall by ${nsWrongRemoved} (${nsWrongReductionPct.toFixed(2)}%)`))
  nextStepProblems.push('next-step.md wrong-step summary does not match the JSON report')
if (!nextStepMdFlat.includes(`Net tokens saved: ${nsTokensSaved} (${nsTokensSavedPct.toFixed(2)}% of the baseline total)`))
  nextStepProblems.push('next-step.md token summary does not match the JSON report')
if (!nextStepMdFlat.includes(`${NEXT_STEP_TASKS} evaluation tasks`) || !nextStepMdFlat.includes(`${NEXT_STEP_STEPS} successful calls`))
  nextStepProblems.push('next-step.md stream shape does not match the JSON report')
if (!nextStepMdFlat.includes(`at least ${nextStepMinObs} observations`) || !nextStepMdFlat.includes(`at least ${nextStepLeadRatio}x`) || !nextStepMdFlat.includes('at most two names are shown'))
  nextStepProblems.push('next-step.md hint thresholds do not match the JSON report')
const nextStepDocSentence = `Wrong next steps fall from ${nsWrongBefore} to ${nsWrongAfter} (-${nsWrongRemoved}, ${nsWrongReductionPct.toFixed(1)}%). Wrong-step tokens fall from ${nsWrongTokensBefore} to ${nsWrongTokensAfter}; hint overhead is ${nsHintOverhead} tokens; total task tokens fall from ${nsTokensBefore} to ${nsTokensAfter}, a net saving of ${nsTokensSaved} tokens (${nsTokensSavedPct.toFixed(1)}%).`
if (!usageLearningDocFlat.includes(nextStepDocSentence))
  nextStepProblems.push('console/docs/usage-learning.md R63 proof sentence does not match the JSON report')
const nextStepOk = nextStepProblems.length === 0

/*
  R69 failure-learning data: the simulation report in
  console/docs/proof-agent-ux/failure-learning.json, sealed against
  failure-learning.md and the R69 section of console/docs/usage-learning.md.
  check-facts validates the task split, the failed-call and token arithmetic,
  the time model, the hint counters and 10% misleading rule, the control-set
  no-drop check and every Markdown row, then regenerates FAILURE_LEARNING in
  src/learning-data.ts. It is a simulation on a local stream, not live traffic.
*/
const FAILURE_LEARNING_TASKS = 200
const FAILURE_LEARNING_PER_KIND = 50
const FAILURE_LEARNING_MAX_NAMES = 2
const FAILURE_LEARNING_MISLEADING_LIMIT = 10
const FAILURE_FAILURE_KINDS = ['unknown_tool', 'invalid_arguments', 'missing_field', 'wrong_type']
const failureProblems = []
const failureJson = JSON.parse(await read(FAILURE_LEARNING_JSON))
const failureMd = await read(FAILURE_LEARNING_MD)
const failureMdFlat = failureMd.replace(/\s+/g, ' ')
const flGeneratedAt = typeof failureJson?.generatedAt === 'string' ? failureJson.generatedAt : ''
const flDef = failureJson?.definition ?? {}
const flComp = failureJson?.comparison ?? {}
const flCalls = flComp?.failedCalls ?? {}
const flTokens = flComp?.tokens ?? {}
const flTokenBefore = flTokens?.breakdownBefore ?? {}
const flTokenAfter = flTokens?.breakdownAfter ?? {}
const flTime = flComp?.timeMs ?? {}
const flHints = flComp?.hints ?? {}
const flTokenModel = flDef?.tokenModel ?? {}
const flTimeModel = flDef?.timeModelMs ?? {}
const flByKind = Array.isArray(flComp?.byKind) ? flComp.byKind : []
const flFailBefore = flComp?.failuresByKindBefore ?? {}
const flFailAfter = flComp?.failuresByKindAfter ?? {}
const flReport = failureJson?.report ?? {}
const flReportFailures = flReport?.failures ?? {}
const flNoToolRequests = Array.isArray(flDef?.noToolRequests) ? flDef.noToolRequests : []
const flMisleadingMatch = /more than (\d+)% of shown hints/.exec(String(flDef?.misleadingRule ?? ''))
const flMisleadingLimit = flMisleadingMatch ? Number(flMisleadingMatch[1]) : NaN
const flMaxNamesMatch = /up to (\d+) close catalog names/.exec(String(flDef?.hints ?? ''))
const flMaxNames = flMaxNamesMatch ? Number(flMaxNamesMatch[1]) : NaN
if (!flGeneratedAt || Number.isNaN(Date.parse(flGeneratedAt)))
  failureProblems.push(`generatedAt ${flGeneratedAt || '(missing)'} is not an ISO date`)
if (Number(flDef.tasks) !== FAILURE_LEARNING_TASKS) failureProblems.push(`definition tasks ${flDef.tasks} != ${FAILURE_LEARNING_TASKS}`)
if (Number(flDef.tasksPerKind) !== FAILURE_LEARNING_PER_KIND)
  failureProblems.push(`definition tasksPerKind ${flDef.tasksPerKind} != ${FAILURE_LEARNING_PER_KIND}`)
const flMistakeTypes = Array.isArray(flDef.mistakeTypes) ? flDef.mistakeTypes : []
if (flMistakeTypes.length !== 4) failureProblems.push(`mistakeTypes ${flMistakeTypes.length} != 4`)
if (flNoToolRequests.length !== 40) failureProblems.push(`noToolRequests ${flNoToolRequests.length} != 40`)
if (Number(flDef.guessCorrectRateWhenNoHelpfulHint) !== 0.5)
  failureProblems.push(`guessCorrectRateWhenNoHelpfulHint ${flDef.guessCorrectRateWhenNoHelpfulHint} != 0.5`)
if (!Number.isFinite(flMaxNames) || flMaxNames !== FAILURE_LEARNING_MAX_NAMES)
  failureProblems.push(`max close catalog names ${flMaxNames} != ${FAILURE_LEARNING_MAX_NAMES}`)
if (!Number.isFinite(flMisleadingLimit) || flMisleadingLimit !== FAILURE_LEARNING_MISLEADING_LIMIT)
  failureProblems.push(`misleading limit ${flMisleadingLimit}% != ${FAILURE_LEARNING_MISLEADING_LIMIT}%`)

const flFailedBefore = Number(flCalls.before)
const flFailedAfter = Number(flCalls.after)
const flFailedRemoved = Number(flCalls.removed)
const flFailedReductionPct = flFailedBefore > 0 ? Number((flFailedRemoved / flFailedBefore * 100).toFixed(2)) : NaN
const flFailedPct1 = flFailedBefore > 0 ? (flFailedRemoved / flFailedBefore * 100).toFixed(1) : ''
if (!Number.isInteger(flFailedBefore) || flFailedBefore <= 0) failureProblems.push(`failedCalls before ${flCalls.before} is invalid`)
if (!Number.isInteger(flFailedAfter) || flFailedAfter < 0 || flFailedAfter > flFailedBefore)
  failureProblems.push(`failedCalls after ${flCalls.after} is invalid`)
if (!Number.isInteger(flFailedRemoved) || flFailedBefore - flFailedAfter !== flFailedRemoved)
  failureProblems.push(`failedCalls removed ${flCalls.removed} != ${flFailedBefore - flFailedAfter}`)
if (Number(flComp.initialTasks) !== FAILURE_LEARNING_TASKS) failureProblems.push(`initialTasks ${flComp.initialTasks} != ${FAILURE_LEARNING_TASKS}`)
if (flFailedAfter < Number(flComp.initialTasks)) failureProblems.push(`failedCalls after ${flFailedAfter} is below initialTasks ${flComp.initialTasks}`)

const flTokensBefore = Number(flTokens.before)
const flTokensAfter = Number(flTokens.after)
const flTokensSaved = Number(flTokens.saved)
const flTokensSavedPctRaw = Number(flTokens.savedPct)
const flTokensSavedPct = Number((flTokensSavedPctRaw * 100).toFixed(2))
const flTokensPct1 = flTokensBefore > 0 ? (flTokensSaved / flTokensBefore * 100).toFixed(1) : ''
if (!Number.isInteger(flTokensBefore) || flTokensBefore <= 0) failureProblems.push(`tokens before ${flTokens.before} is invalid`)
if (!Number.isInteger(flTokensAfter) || flTokensAfter < 0 || flTokensAfter > flTokensBefore)
  failureProblems.push(`tokens after ${flTokens.after} is invalid`)
if (!Number.isInteger(flTokensSaved) || flTokensBefore - flTokensAfter !== flTokensSaved)
  failureProblems.push(`tokens saved ${flTokens.saved} != ${flTokensBefore - flTokensAfter}`)
if (flTokensBefore > 0 && flTokensSavedPctRaw !== Number((flTokensSaved / flTokensBefore).toFixed(4)))
  failureProblems.push(`tokens savedPct ${flTokens.savedPct} != computed`)
const flTokenPartsBefore = ['failed', 'hints', 'success', 'search']
for (const part of flTokenPartsBefore) {
  if (!Number.isInteger(Number(flTokenBefore[part])) || Number(flTokenBefore[part]) < 0)
    failureProblems.push(`token breakdownBefore ${part} ${flTokenBefore[part]} is invalid`)
  if (!Number.isInteger(Number(flTokenAfter[part])) || Number(flTokenAfter[part]) < 0)
    failureProblems.push(`token breakdownAfter ${part} ${flTokenAfter[part]} is invalid`)
}
const flTokenBeforeSum = flTokenPartsBefore.reduce((sum, part) => sum + Number(flTokenBefore[part] ?? 0), 0)
const flTokenAfterSum = flTokenPartsBefore.reduce((sum, part) => sum + Number(flTokenAfter[part] ?? 0), 0)
if (flTokenBeforeSum !== flTokensBefore) failureProblems.push(`breakdownBefore sum ${flTokenBeforeSum} != tokens ${flTokensBefore}`)
if (flTokenAfterSum !== flTokensAfter) failureProblems.push(`breakdownAfter sum ${flTokenAfterSum} != tokens ${flTokensAfter}`)
if (Number(flTokenBefore.hints) !== 0) failureProblems.push(`breakdownBefore hints ${flTokenBefore.hints} != 0`)
const flHintTokens = Number(flTokenAfter.hints)
if (!Number.isInteger(flHintTokens) || flHintTokens < 0) failureProblems.push(`hint overhead ${flTokenAfter.hints} is invalid`)
const flErrorTokens = Number(flTokenModel.errorStepTokens)
const flSuccessTokens = Number(flTokenModel.successStepTokens)
const flSearchTokens = Number(flTokenModel.searchStepTokens)
if (!Number.isInteger(flErrorTokens) || flErrorTokens <= 0) failureProblems.push(`errorStepTokens ${flTokenModel.errorStepTokens} is invalid`)
if (!Number.isInteger(flSuccessTokens) || flSuccessTokens <= 0) failureProblems.push(`successStepTokens ${flTokenModel.successStepTokens} is invalid`)
if (!Number.isInteger(flSearchTokens) || flSearchTokens <= 0) failureProblems.push(`searchStepTokens ${flTokenModel.searchStepTokens} is invalid`)
if (Number(flTokenBefore.failed) !== flFailedBefore * flErrorTokens)
  failureProblems.push(`breakdownBefore failed ${flTokenBefore.failed} != ${flFailedBefore * flErrorTokens}`)
if (Number(flTokenAfter.failed) !== flFailedAfter * flErrorTokens)
  failureProblems.push(`breakdownAfter failed ${flTokenAfter.failed} != ${flFailedAfter * flErrorTokens}`)
if (Number(flTokenBefore.success) !== FAILURE_LEARNING_TASKS * flSuccessTokens || Number(flTokenAfter.success) !== FAILURE_LEARNING_TASKS * flSuccessTokens)
  failureProblems.push('success tokens do not match tasks * successStepTokens')
if (Number(flTokenAfter.search) !== 0) failureProblems.push(`breakdownAfter search ${flTokenAfter.search} != 0`)
const flSearchStepsBefore = Number(flTokenBefore.search) / flSearchTokens
if (!Number.isInteger(flSearchStepsBefore))
  failureProblems.push(`search tokens ${flTokenBefore.search} are not a whole number of search steps`)
const flFailedTokensAvoided = Number(flTokenBefore.failed) - Number(flTokenAfter.failed)
if (flFailedTokensAvoided - flHintTokens + (Number(flTokenBefore.search) - Number(flTokenAfter.search)) !== flTokensSaved)
  failureProblems.push('tokens saved does not equal failed search and hint token arithmetic')

const flTimeBefore = Number(flTime.before)
const flTimeAfter = Number(flTime.after)
const flTimeSaved = Number(flTime.saved)
const flTimeSavedPctRaw = Number(flTime.savedPct)
const flTimePct1 = flTimeBefore > 0 ? (flTimeSaved / flTimeBefore * 100).toFixed(1) : ''
const flAvgBefore = Number(flTime.avgTaskBefore)
const flAvgAfter = Number(flTime.avgTaskAfter)
if (!Number.isInteger(flTimeBefore) || flTimeBefore <= 0) failureProblems.push(`time before ${flTime.before} is invalid`)
if (!Number.isInteger(flTimeAfter) || flTimeAfter < 0 || flTimeAfter > flTimeBefore) failureProblems.push(`time after ${flTime.after} is invalid`)
if (!Number.isInteger(flTimeSaved) || flTimeBefore - flTimeAfter !== flTimeSaved)
  failureProblems.push(`time saved ${flTime.saved} != ${flTimeBefore - flTimeAfter}`)
if (flTimeBefore > 0 && flTimeSavedPctRaw !== Number((flTimeSaved / flTimeBefore).toFixed(4)))
  failureProblems.push(`time savedPct ${flTime.savedPct} != computed`)
if (!Number.isInteger(flAvgBefore) || !Number.isInteger(flAvgAfter) || flAvgBefore <= 0 || flAvgAfter < 0)
  failureProblems.push(`average task time ${flTime.avgTaskBefore}/${flTime.avgTaskAfter} is invalid`)
if (flAvgBefore <= flAvgAfter) failureProblems.push('average task time does not fall')
if (Math.abs(flTimeBefore / FAILURE_LEARNING_TASKS - flAvgBefore) >= 0.5 || Math.abs(flTimeAfter / FAILURE_LEARNING_TASKS - flAvgAfter) >= 0.5)
  failureProblems.push('average task time does not match total / tasks')
const flFailMs = Number(flTimeModel.failedStep)
const flSuccessMs = Number(flTimeModel.successStep)
const flSearchMs = Number(flTimeModel.searchStep)
if (!Number.isInteger(flFailMs) || flFailMs <= 0 || !Number.isInteger(flSuccessMs) || flSuccessMs <= 0 || !Number.isInteger(flSearchMs) || flSearchMs <= 0)
  failureProblems.push('time model constants are invalid')
if (flTimeBefore !== flFailedBefore * flFailMs + FAILURE_LEARNING_TASKS * flSuccessMs + flSearchStepsBefore * flSearchMs)
  failureProblems.push('time before does not match the step model')
if (flTimeAfter !== flFailedAfter * flFailMs + FAILURE_LEARNING_TASKS * flSuccessMs)
  failureProblems.push('time after does not match the step model')

const flHintsTotal = Number(flHints.total)
const flHintsShown = Number(flHints.shown)
const flHintsHelpful = Number(flHints.helpful)
const flHintsMisleading = Number(flHints.misleading)
const flHintsMissed = Number(flHints.missed)
const flHelpfulRate = Number(flHints.helpfulRate)
const flMisleadingRate = Number(flHints.misleadingRate)
const flNoToolChecked = Number(flHints.noToolChecked)
const flNoToolFalseHints = Number(flHints.noToolFalseHints)
const flAllMisleadingRate = Number(flHints.allMisleadingRate)
for (const [name, value] of [['total', flHintsTotal], ['shown', flHintsShown], ['helpful', flHintsHelpful], ['misleading', flHintsMisleading], ['missed', flHintsMissed], ['noToolChecked', flNoToolChecked], ['noToolFalseHints', flNoToolFalseHints]]) {
  if (!Number.isInteger(value) || value < 0) failureProblems.push(`hints ${name} ${value} is invalid`)
}
if (flHintsShown !== FAILURE_LEARNING_TASKS) failureProblems.push(`hints shown ${flHints.shown} != tasks ${FAILURE_LEARNING_TASKS}`)
if (flHintsTotal !== flHintsShown) failureProblems.push(`hints total ${flHints.total} != shown ${flHintsShown}`)
if (flHintsHelpful + flHintsMisleading + flHintsMissed !== flHintsShown)
  failureProblems.push(`hints helpful+misleading+missed ${flHintsHelpful + flHintsMisleading + flHintsMissed} != shown ${flHintsShown}`)
if (flHintsShown > 0 && (flHelpfulRate !== Number((flHintsHelpful / flHintsShown).toFixed(4)) || flMisleadingRate !== Number((flHintsMisleading / flHintsShown).toFixed(4))))
  failureProblems.push('hint rates do not match helpful/misleading counts')
if (flNoToolChecked !== flNoToolRequests.length) failureProblems.push(`noToolChecked ${flHints.noToolChecked} != ${flNoToolRequests.length} requests`)
const flAllMisleadingComputed = flHintsShown + flNoToolChecked > 0
  ? Number(((flHintsMisleading + flNoToolFalseHints) / (flHintsShown + flNoToolChecked)).toFixed(4))
  : NaN
if (flAllMisleadingRate !== flAllMisleadingComputed)
  failureProblems.push(`allMisleadingRate ${flHints.allMisleadingRate} != computed ${flAllMisleadingComputed}`)
if (flMisleadingRate > flMisleadingLimit / 100 || flAllMisleadingRate > flMisleadingLimit / 100 || flHints.thresholdOk !== true)
  failureProblems.push(`misleading rule ${flMisleadingLimit}% is not met`)

const flMdRow = (label) => {
  const escaped = label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const match = new RegExp(`\\|\\s*${escaped}\\s*\\|\\s*([+-]?\\d+)\\s*\\|\\s*([+-]?\\d+)\\s*\\|\\s*([+-]?\\d+)\\s*\\|`).exec(failureMd)
  return match ? [Number(match[1]), Number(match[2]), Number(match[3])] : null
}
const flMdKindRow = (mistake) => {
  const escaped = mistake.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const match = new RegExp(`\\|\\s*${escaped}\\s*\\|\\s*(\\d+)\\s*\\|\\s*(\\d+)\\s*\\|\\s*(\\d+)\\s*\\|\\s*(\\d+)\\s*\\|`).exec(failureMd)
  return match ? match.slice(1).map(Number) : null
}
const flRowOk = (row, before, after) => !!row && row[0] === before && row[1] === after && row[2] === after - before
const flByKindTotals = { tasks: 0, helpful: 0, misleading: 0, missed: 0 }
for (const [index, row] of flByKind.entries()) {
  const mistake = String(row?.mistake ?? '')
  const kind = String(row?.kind ?? '')
  const tasks = Number(row?.tasks)
  const helpful = Number(row?.helpful)
  const misleading = Number(row?.misleading)
  const missed = Number(row?.missed)
  if (!mistake) failureProblems.push(`byKind row ${index + 1} has no mistake name`)
  if (!FAILURE_FAILURE_KINDS.includes(kind)) failureProblems.push(`byKind ${mistake}: kind ${row?.kind} is unknown`)
  if (tasks !== FAILURE_LEARNING_PER_KIND) failureProblems.push(`byKind ${mistake}: tasks ${row?.tasks} != ${FAILURE_LEARNING_PER_KIND}`)
  if (!Number.isInteger(helpful) || helpful < 0 || helpful > tasks) failureProblems.push(`byKind ${mistake}: helpful ${row?.helpful} is invalid`)
  if (!Number.isInteger(misleading) || misleading < 0 || !Number.isInteger(missed) || missed < 0 || helpful + misleading + missed > tasks)
    failureProblems.push(`byKind ${mistake}: hint counters are invalid`)
  const mdRow = flMdKindRow(mistake)
  if (!mdRow || mdRow[0] !== tasks || mdRow[1] !== helpful || mdRow[2] !== misleading || mdRow[3] !== missed)
    failureProblems.push(`failure-learning.md hints row for ${mistake} does not match the JSON report`)
  flByKindTotals.tasks += tasks
  flByKindTotals.helpful += helpful
  flByKindTotals.misleading += misleading
  flByKindTotals.missed += missed
}
if (flByKind.length !== flMistakeTypes.length) failureProblems.push(`byKind rows ${flByKind.length} != mistakeTypes ${flMistakeTypes.length}`)
if (flByKindTotals.tasks !== flHintsShown || flByKindTotals.helpful !== flHintsHelpful || flByKindTotals.misleading !== flHintsMisleading || flByKindTotals.missed !== flHintsMissed)
  failureProblems.push('byKind hint totals do not match the hint counters')

const flFailBeforeSum = FAILURE_FAILURE_KINDS.reduce((sum, kind) => sum + Number(flFailBefore[kind] ?? 0), 0)
const flFailAfterSum = FAILURE_FAILURE_KINDS.reduce((sum, kind) => sum + Number(flFailAfter[kind] ?? 0), 0)
for (const kind of FAILURE_FAILURE_KINDS) {
  const before = Number(flFailBefore[kind])
  const after = Number(flFailAfter[kind])
  if (!Number.isInteger(before) || before < 0) failureProblems.push(`failuresByKindBefore ${kind} ${flFailBefore[kind]} is invalid`)
  if (!Number.isInteger(after) || after < 0 || after > before) failureProblems.push(`failuresByKindAfter ${kind} ${flFailAfter[kind]} is invalid`)
}
if (flFailBeforeSum !== flFailedBefore) failureProblems.push(`failuresByKindBefore sum ${flFailBeforeSum} != failed calls ${flFailedBefore}`)
if (flFailAfterSum !== flFailedAfter) failureProblems.push(`failuresByKindAfter sum ${flFailAfterSum} != failed calls ${flFailedAfter}`)
if (FAILURE_FAILURE_KINDS.reduce((sum, kind) => sum + (Number(flFailBefore[kind] ?? 0) - Number(flFailAfter[kind] ?? 0)), 0) !== flFailedRemoved)
  failureProblems.push('failed calls removed does not match failuresByKind difference')

const flHintsSentence = `Hints shown: ${flHintsShown} of ${FAILURE_LEARNING_TASKS} tasks. Helpful: ${flHintsHelpful} (${(flHelpfulRate * 100).toFixed(1)}%), misleading: ${flHintsMisleading} (${(flMisleadingRate * 100).toFixed(1)}% of shown), missed: ${flHintsMissed}. No-tool requests checked: ${flNoToolChecked}, false tool-name suggestions: ${flNoToolFalseHints}. Misleading share including no-tool: ${(flAllMisleadingRate * 100).toFixed(1)}% (rule: at most ${flMisleadingLimit}%: pass).`
if (!failureMdFlat.includes(flHintsSentence)) failureProblems.push('failure-learning.md hint summary does not match the JSON report')
const flStreamSentence = `The simulation runs ${FAILURE_LEARNING_TASKS} tasks in a temporary \`AGENT_ENV_HOME\`: ${FAILURE_LEARNING_PER_KIND} unknown tool-name typos, ${FAILURE_LEARNING_PER_KIND} missing required fields, ${FAILURE_LEARNING_PER_KIND} wrong field names (a close typo that leaves a required field missing) and ${FAILURE_LEARNING_PER_KIND} wrong value types.`
if (!failureMdFlat.includes(flStreamSentence)) failureProblems.push('failure-learning.md task stream sentence does not match the JSON report')
const flMdSummary = `Failed calls fall by ${flFailedRemoved} (${flFailedPct1}%). Total tokens fall by ${flTokensSaved} (${flTokensPct1}%). Model step time falls by ${flTimeSaved} ms (${flTimePct1}%), average ${flAvgBefore} ms -> ${flAvgAfter} ms per task.`
if (!failureMdFlat.includes(flMdSummary)) failureProblems.push('failure-learning.md summary sentence does not match the JSON report')
if (!failureMdFlat.includes(`up to ${flMaxNames} close catalog names`) || !failureMdFlat.includes('`Try: field: type.`') || !failureMdFlat.includes(`rule: at most ${flMisleadingLimit}%`))
  failureProblems.push('failure-learning.md hint rule or thresholds do not match the JSON report')
if (!failureMdFlat.includes('No drop and identical to R63 on existing sets: **yes**.')) failureProblems.push('failure-learning.md does not confirm no drop on existing sets')

const flReportTotal = Number(flReportFailures.total)
const flReportInTtl = Number(flReportFailures.inTtl)
const flReportWithHint = Number(flReportFailures.withHint)
const flReportWithHintTotal = Number(flReportFailures.withHintTotal)
const flReportFileBytes = Number(flReport.fileBytes)
const flReportMaxBytes = Number(flReport.maxBytes)
const flReportByKind = flReportFailures?.byKind ?? {}
if (flReportTotal !== flFailedAfter) failureProblems.push(`report failures total ${flReportFailures.total} != failed calls ${flFailedAfter}`)
if (!Number.isInteger(flReportInTtl) || flReportInTtl < 0 || flReportInTtl > flReportTotal) failureProblems.push(`report failures inTtl ${flReportFailures.inTtl} is invalid`)
if (!Number.isInteger(flReportWithHint) || flReportWithHint < 0 || flReportWithHint > flReportInTtl) failureProblems.push(`report failures withHint ${flReportFailures.withHint} is invalid`)
if (!Number.isInteger(flReportWithHintTotal) || flReportWithHintTotal < flReportWithHint) failureProblems.push(`report failures withHintTotal ${flReportFailures.withHintTotal} is invalid`)
for (const kind of FAILURE_FAILURE_KINDS) {
  if (Number(flReportByKind[kind]) !== Number(flFailAfter[kind])) failureProblems.push(`report failures byKind ${kind} ${flReportByKind[kind]} != ${flFailAfter[kind]}`)
}
if (!Number.isInteger(flReportFileBytes) || flReportFileBytes <= 0 || !Number.isInteger(flReportMaxBytes) || flReportFileBytes > flReportMaxBytes)
  failureProblems.push(`report store bytes ${flReport.fileBytes}/${flReport.maxBytes} are invalid`)
if (!failureMdFlat.includes(`Store bytes: ${flReportFileBytes} of ${flReportMaxBytes}. Failures recorded by the hint run: total ${flReportTotal}, in TTL ${flReportInTtl}, with hint ${flReportWithHint}.`))
  failureProblems.push('failure-learning.md failure store sentence does not match the JSON report')

const flSetSame = (set) => {
  const before = set?.before ?? {}
  const after = set?.after ?? {}
  return Number(before.total) > 0 && before.total === after.total && before.top1 === after.top1 && before.top3 === after.top3 && before.mrr === after.mrr
}
const flControlsRaw = Array.isArray(failureJson?.controlSets) ? failureJson.controlSets : []
if (flControlsRaw.length !== 10) failureProblems.push(`controlSets length ${flControlsRaw.length} != 10`)
const flPct1 = (value) => (Number(value) * 100).toFixed(1)
for (const [index, set] of flControlsRaw.entries()) {
  const expectedId = `control${index + 1}`
  if (set?.id !== expectedId) failureProblems.push(`control set ${index + 1} is ${set?.id}`)
  if (!['tuning', 'measurement'].includes(String(set?.role))) failureProblems.push(`${expectedId}: role ${set?.role} is invalid`)
  if (set?.dropped !== false || set?.matchesR63 !== true || !flSetSame(set)) failureProblems.push(`${expectedId}: dropped or does not match R63`)
  const mdRow = `| ${set?.id} | ${set?.role} | ${flPct1(set?.before?.top1)}% | ${flPct1(set?.before?.top3)}% | ${Number(set?.before?.mrr).toFixed(3)} | yes | no |`
  if (!failureMd.includes(mdRow)) failureProblems.push(`failure-learning.md control row for ${expectedId} does not match the JSON report`)
}
const flHard = failureJson?.hard ?? {}
if (flHard.dropped !== false || flHard.matchesR63 !== true || !flSetSame(flHard)) failureProblems.push('hard set dropped or does not match R63')
if (!failureMd.includes(`| hard | hard | ${flPct1(flHard?.before?.top1)}% | ${flPct1(flHard?.before?.top3)}% | ${Number(flHard?.before?.mrr).toFixed(3)} | yes | no |`))
  failureProblems.push('failure-learning.md hard row does not match the JSON report')
const flScale = failureJson?.scale ?? {}
const flScaleRows = Array.isArray(flScale?.rows) ? flScale.rows : []
if (flScaleRows.length !== 3 || flScale?.dropped !== false) failureProblems.push('scale rows or dropped flag are invalid')
const flScaleMultipliers = [1, 3, 5]
for (const [index, row] of flScaleRows.entries()) {
  if (Number(row?.multiplier) !== flScaleMultipliers[index]) failureProblems.push(`scale row ${index + 1} multiplier ${row?.multiplier} is invalid`)
  if (!Number.isInteger(Number(row?.tools)) || Number(row?.tools) <= 0) failureProblems.push(`scale x${row?.multiplier}: tools ${row?.tools} is invalid`)
  if (row?.dropped !== false || row?.matchesR63 !== true || !flSetSame(row)) failureProblems.push(`scale x${row?.multiplier}: dropped or does not match R63`)
  const mdRow = `| x${row?.multiplier} | ${row?.tools} | ${flPct1(row?.before?.top1)}% | ${flPct1(row?.before?.top3)}% | ${Number(row?.before?.mrr).toFixed(3)} | yes | no |`
  if (!failureMd.includes(mdRow)) failureProblems.push(`failure-learning.md scale row x${row?.multiplier} does not match the JSON report`)
}
if (failureJson?.noDropOnExisting !== true) failureProblems.push('noDropOnExisting is not true')

const flMdFailed = flMdRow(`Failed calls (initial ${Number(flComp.initialTasks)} included)`)
if (!flRowOk(flMdFailed, flFailedBefore, flFailedAfter)) failureProblems.push('failure-learning.md failed calls row does not match the JSON report')
if (!flRowOk(flMdRow('Failed-step tokens'), Number(flTokenBefore.failed), Number(flTokenAfter.failed)))
  failureProblems.push('failure-learning.md failed-step tokens row does not match the JSON report')
if (!flRowOk(flMdRow('Hint overhead tokens'), 0, flHintTokens)) failureProblems.push('failure-learning.md hint overhead row does not match the JSON report')
if (!flRowOk(flMdRow('Total task tokens'), flTokensBefore, flTokensAfter)) failureProblems.push('failure-learning.md total task tokens row does not match the JSON report')
if (!flRowOk(flMdRow('Total task time (model, ms)'), flTimeBefore, flTimeAfter)) failureProblems.push('failure-learning.md total task time row does not match the JSON report')
if (!flRowOk(flMdRow('Average task time (model, ms)'), flAvgBefore, flAvgAfter)) failureProblems.push('failure-learning.md average task time row does not match the JSON report')

const flDocStream = `runs ${FAILURE_LEARNING_TASKS} tasks in a temporary \`AGENT_ENV_HOME\`: ${FAILURE_LEARNING_PER_KIND} unknown tool-name typos, ${FAILURE_LEARNING_PER_KIND} missing required fields, ${FAILURE_LEARNING_PER_KIND} wrong field names (a close typo that leaves a required field missing) and ${FAILURE_LEARNING_PER_KIND} wrong value types.`
if (!usageLearningDocFlat.includes(flDocStream)) failureProblems.push('console/docs/usage-learning.md R69 task split does not match the report')
const flDocSentence = `Failed calls fall from ${flFailedBefore} to ${flFailedAfter} (-${flFailedRemoved}, ${flFailedPct1}%), including the ${Number(flComp.initialTasks)} injected first failures. Total task tokens fall from ${flTokensBefore} to ${flTokensAfter}: hint overhead is ${flHintTokens} tokens and the net saving is ${flTokensSaved} tokens (${flTokensPct1}%). Model step time falls from ${flTimeBefore} ms to ${flTimeAfter} ms (-${flTimeSaved} ms, ${flTimePct1}%), average ${flAvgBefore} ms -> ${flAvgAfter} ms per task. Hints are shown on all ${flHintsShown} tasks: ${flHintsHelpful} helpful, ${flHintsMisleading} misleading, ${flHintsMissed} missed. ${flNoToolChecked} consumer no-tool requests get ${flNoToolFalseHints} false tool-name suggestions, so the misleading share is ${(flAllMisleadingRate * 100).toFixed(1)}%, below the ${flMisleadingLimit}% rule.`
if (!usageLearningDocFlat.includes(flDocSentence))
  failureProblems.push('console/docs/usage-learning.md R69 proof sentence does not match the JSON report')
if (!failureJson?.controlSets?.every((set) => set?.matchesR63 === true) || flHard.matchesR63 !== true || flScaleRows.some((row) => row?.matchesR63 !== true))
  failureProblems.push('R69 control sets do not match R63')
const failureNoDrop = failureJson?.noDropOnExisting === true && failureProblems.length === 0
const failureOk = failureProblems.length === 0
const generatedLearning = `/*
  Generated by scripts/check-facts.mjs from ${USAGE_LEARNING_JSON},
  ${USAGE_LEARNING_MD} and ${USAGE_LEARNING_DOC}; next-step hint values
  come from ${NEXT_STEP_JSON} and ${NEXT_STEP_MD}; failure-learning values come
  from ${FAILURE_LEARNING_JSON} and ${FAILURE_LEARNING_MD}.
  These numbers come from a simulation on a local synthetic stream of
  ${learningQueriesTotal} queries and ${USAGE_LEARNING_CALLS} calls in a temporary
  AGENT_ENV_HOME, not from live user traffic. Top-1 is the share of queries
  whose intended tool was the first result of tool_search.
  Do not edit by hand: run \`bun run check:facts --write\` after the report changes.
*/
export type LearningChunk = { chunk: number; queries: number; top1: number; hits: number }

export const LEARNING_CHUNKS: LearningChunk[] = [
${learningChunkRows.map((row) => `  { chunk: ${row.chunk}, queries: ${row.queries}, top1: ${row.top1}, hits: ${row.hits} },`).join('\n')}
]

export const LEARNING_FACTS: {
  generatedAt: string
  queries: number
  calls: number
  chunks: number
  queriesPerChunk: number
  first: number
  last: number
  overall: number
  baseline: number
  growthPct: number
  hits: number
  misses: number
  controlSets: number
  hardQueries: number
  noDrop: boolean
  pinLimit: number
  decayDays: number
  savedBytes: number
  maxBytes: number
  retryTokensAvoided: number
  simulated: true
  measured: boolean
} = {
  generatedAt: ${JSON.stringify(learningGeneratedAt)},
  queries: ${learningQueriesTotal},
  calls: ${USAGE_LEARNING_CALLS},
  chunks: ${learningChunkRows.length},
  queriesPerChunk: ${USAGE_LEARNING_PER_CHUNK},
  first: ${learningFirst},
  last: ${learningLast},
  overall: ${learningOverall},
  baseline: ${learningBaseline},
  growthPct: ${learningGrowthPct},
  hits: ${learningHits},
  misses: ${learningMisses},
  controlSets: ${learningControlsCount},
  hardQueries: ${learningHardQueries},
  noDrop: ${learningNoDrop},
  pinLimit: ${learningPinLimit},
  decayDays: ${learningDecayDays},
  savedBytes: ${learningSavedBytes},
  maxBytes: ${learningMaxBytes},
  retryTokensAvoided: ${learningRetryTokens},
  simulated: true,
  measured: ${learningOk},
}

export type NextStepHint = {
  generatedAt: string
  tasks: number
  chunks: number
  tasksPerChunk: number
  wrongBefore: number
  wrongAfter: number
  wrongRemoved: number
  wrongReductionPct: number
  wrongTokensBefore: number
  wrongTokensAfter: number
  wrongTokensAvoided: number
  hintTokens: number
  tokensBefore: number
  tokensAfter: number
  tokensSaved: number
  tokensSavedPct: number
  minObservations: number
  leadRatio: number
  maxTools: number
  hintsShown: number
  hintsFollowed: number
  noDrop: boolean
  simulated: true
  measured: boolean
}

export const NEXT_STEP_HINT: NextStepHint = {
  generatedAt: ${JSON.stringify(nextStepGeneratedAt)},
  tasks: ${NEXT_STEP_TASKS},
  chunks: ${nextStepChunks.length},
  tasksPerChunk: ${NEXT_STEP_PER_CHUNK},
  wrongBefore: ${nsWrongBefore},
  wrongAfter: ${nsWrongAfter},
  wrongRemoved: ${nsWrongRemoved},
  wrongReductionPct: ${nsWrongReductionPct},
  wrongTokensBefore: ${nsWrongTokensBefore},
  wrongTokensAfter: ${nsWrongTokensAfter},
  wrongTokensAvoided: ${nsWrongTokensAvoided},
  hintTokens: ${nsHintTokens},
  tokensBefore: ${nsTokensBefore},
  tokensAfter: ${nsTokensAfter},
  tokensSaved: ${nsTokensSaved},
  tokensSavedPct: ${nsTokensSavedPct},
  minObservations: ${nextStepMinObs},
  leadRatio: ${nextStepLeadRatio},
  maxTools: ${nextStepMaxTools},
  hintsShown: ${nsHintsShown},
  hintsFollowed: ${nsHintsFollowed},
  noDrop: ${nextStepNoDrop},
  simulated: true,
  measured: ${nextStepOk},
}

export type FailureLearning = {
  generatedAt: string
  tasks: number
  tasksPerKind: number
  mistakeKinds: number
  failedBefore: number
  failedAfter: number
  failedRemoved: number
  failedReductionPct: number
  tokensBefore: number
  tokensAfter: number
  tokensSaved: number
  tokensSavedPct: number
  hintTokens: number
  helpfulHints: number
  misleadingHints: number
  noToolChecked: number
  noToolFalseHints: number
  maxCloseNames: number
  misleadingLimitPct: number
  noDrop: boolean
  simulated: true
  measured: boolean
}

export const FAILURE_LEARNING: FailureLearning = {
  generatedAt: ${JSON.stringify(flGeneratedAt)},
  tasks: ${FAILURE_LEARNING_TASKS},
  tasksPerKind: ${FAILURE_LEARNING_PER_KIND},
  mistakeKinds: ${flMistakeTypes.length},
  failedBefore: ${flFailedBefore},
  failedAfter: ${flFailedAfter},
  failedRemoved: ${flFailedRemoved},
  failedReductionPct: ${flFailedReductionPct},
  tokensBefore: ${flTokensBefore},
  tokensAfter: ${flTokensAfter},
  tokensSaved: ${flTokensSaved},
  tokensSavedPct: ${flTokensSavedPct},
  hintTokens: ${flHintTokens},
  helpfulHints: ${flHintsHelpful},
  misleadingHints: ${flHintsMisleading},
  noToolChecked: ${flNoToolChecked},
  noToolFalseHints: ${flNoToolFalseHints},
  maxCloseNames: ${flMaxNames},
  misleadingLimitPct: ${flMisleadingLimit},
  noDrop: ${failureNoDrop},
  simulated: true,
  measured: ${failureOk},
}
`

async function sync(path, body) {
  let fresh = false
  try {
    fresh = (await readFile(path, 'utf8')) === body
  } catch {
    fresh = false
  }
  if (!fresh && WRITE) {
    await writeFile(path, body)
    fresh = true
  }
  return fresh
}

const chartFresh = await sync(CHART_DATA, generated)
const profileFresh = await sync(PROFILE_DATA, generatedProfiles)
const catalogFresh = await sync(CATALOG_DATA, generatedCatalog)
const costFresh = await sync(COST_DATA, generatedCost)
const accuracyFresh = await sync(ACCURACY_DATA, generatedAccuracy)
const learningFresh = await sync(LEARNING_DATA, generatedLearning)
const schemaTokensFresh = await sync(CONSOLE_SCHEMA_TOKENS, generatedSchema)
const calculatorEvidenceFresh = await sync(CALCULATOR_EVIDENCE, generatedCalculatorEvidence)

/* Every profile in src/facts.ts must match the current snapshot tokens. */
const manifestBlock = factsSource.match(/manifest:\s*\{([\s\S]*?)\n\s*\},\n\s*selection:/)?.[1] ?? ''
const manifestRows = Object.fromEntries(
  [...manifestBlock.matchAll(/(\w+):\s*\{([^}]*)\}/g)].map((m) => [
    m[1],
    {
      tools: Number(m[2].match(/tools:\s*(\d+)/)?.[1]),
      tokens: Number(m[2].match(/tokens:\s*(\d+)/)?.[1]),
    },
  ]),
)
const manifestMismatches = profileCosts
  .filter((row) => manifestRows[row.id]?.tools !== row.tools || manifestRows[row.id]?.tokens !== row.tokens)
  .map((row) => `${row.id}: facts ${manifestRows[row.id]?.tools}/${manifestRows[row.id]?.tokens} snapshot ${row.tools}/${row.tokens}`)
const manifestProfilesOk = manifestMismatches.length === 0

/* The coding profile total, read from the page's own measurement. */
const codingFacts = factsSource.match(/coding:\s*\{\s*tools:\s*(\d+),\s*groups:\s*(\d+)/)
const codingProfile = profiles.find((p) => p.id === 'coding')
const codingTools = codingProfile
  ? codingProfile.groups.reduce((sum, id) => sum + (groups.find((g) => g.group === id)?.tools.length ?? 0), 0) -
    codingProfile.excludes.length +
    codingProfile.extras.length
  : 0
const unknownGroups = profiles.flatMap((p) => p.groups.filter((id) => !knownGroups.has(id)))

const checks = [
  ['tools', facts.tools, toolCount],
  ['groups', facts.groups, groups.length],
  ['hosts', facts.hosts, hostCount],
  ['suites', facts.suites, suiteCount],
  ['profiles', facts.profiles, profiles.length],
]

let failed = false
for (const [name, page, repo] of checks) {
  const ok = page === repo && Number.isFinite(repo) && repo !== 0
  if (!ok) failed = true
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name.padEnd(10)} page=${page} repo=${repo}`)
}

const versionOk = !!facts.version && facts.version === consoleVersion
if (!versionOk) failed = true
console.log(`${versionOk ? 'ok  ' : 'FAIL'} version    page=${facts.version} repo=${consoleVersion}`)

const rootVersionOk = rootVersion === consoleVersion
if (!rootVersionOk) failed = true
console.log(`${rootVersionOk ? 'ok  ' : 'FAIL'} site pkg   root=${rootVersion} repo=${consoleVersion}`)

const productOk = productVersion === consoleVersion
if (!productOk) failed = true
console.log(`${productOk ? 'ok  ' : 'FAIL'} product    footer=${productVersion} repo=${consoleVersion}`)

const codingToolsOk = !!codingFacts && Number(codingFacts[1]) === codingTools
const codingGroupsOk = !!codingFacts && codingProfile?.groups.length === Number(codingFacts[2])
if (!codingToolsOk || !codingGroupsOk) failed = true
console.log(
  `${codingToolsOk && codingGroupsOk ? 'ok  ' : 'FAIL'} coding profile page=${codingFacts?.[1]}/${codingFacts?.[2]} repo=${codingTools}/${codingProfile?.groups.length}`,
)

const groupsKnown = unknownGroups.length === 0
if (!groupsKnown) failed = true
console.log(`${groupsKnown ? 'ok  ' : 'FAIL'} profile groups ${groupsKnown ? 'all in the registry' : unknownGroups.join(', ')}`)

if (!chartFresh) failed = true
console.log(`${chartFresh ? 'ok  ' : 'FAIL'} chart-data ${chartFresh ? 'fresh' : 'stale'}`)
if (!profileFresh) failed = true
console.log(`${profileFresh ? 'ok  ' : 'FAIL'} profile-data ${profileFresh ? 'fresh' : 'stale'}`)
if (!catalogFresh) failed = true
console.log(`${catalogFresh ? 'ok  ' : 'FAIL'} catalog-data ${catalogFresh ? 'fresh' : 'stale'}`)
if (!costFresh) failed = true
console.log(`${costFresh ? 'ok  ' : 'FAIL'} cost-data ${costFresh ? 'fresh' : 'stale'}`)
if (!accuracyFresh) failed = true
console.log(`${accuracyFresh ? 'ok  ' : 'FAIL'} accuracy-data ${accuracyFresh ? 'fresh' : 'stale'}`)
if (!accuracyOk) failed = true
console.log(
  `${accuracyOk ? 'ok  ' : 'FAIL'} accuracy first runs ${accuracyOk ? accuracyRows.map((row) => `${row.id} ${row.top1.toFixed(3)} (${row.hits}/${row.queries})`).join(' · ') : accuracyProblems.join('; ')}`,
)
if (!learningFresh) failed = true
console.log(`${learningFresh ? 'ok  ' : 'FAIL'} learning-data ${learningFresh ? 'fresh' : 'stale'}`)
if (!learningOk) failed = true
console.log(
  `${learningOk ? 'ok  ' : 'FAIL'} usage learning ${learningOk ? `${learningChunkRows.length} chunks ${learningFirst.toFixed(1)} -> ${learningLast.toFixed(1)} (${learningOverall.toFixed(3)}; ${learningHits}/${learningQueriesTotal}, baseline ${learningBaseline.toFixed(3)}, no drop ${learningNoDrop})` : learningProblems.join('; ')}`,
)
if (!nextStepOk) failed = true
console.log(
  `${nextStepOk ? 'ok  ' : 'FAIL'} next-step hint ${nextStepOk ? `${nsWrongBefore} -> ${nsWrongAfter} wrong steps (-${nsWrongRemoved}, ${nsWrongReductionPct.toFixed(1)}%), tokens ${nsTokensBefore} -> ${nsTokensAfter} (net -${nsTokensSaved}, ${nsTokensSavedPct.toFixed(1)}%), min ${nextStepMinObs} obs / ${nextStepLeadRatio}x / max ${nextStepMaxTools}` : nextStepProblems.join('; ')}`,
)
if (!failureOk) failed = true
console.log(
  `${failureOk ? 'ok  ' : 'FAIL'} failure learning ${failureOk ? `${FAILURE_LEARNING_TASKS} tasks (${FAILURE_LEARNING_PER_KIND} each), failed calls ${flFailedBefore} -> ${flFailedAfter} (-${flFailedRemoved}, ${flFailedReductionPct.toFixed(1)}%), tokens ${flTokensBefore} -> ${flTokensAfter} (net -${flTokensSaved}, ${flTokensSavedPct.toFixed(1)}%), hints ${flHintsHelpful} helpful / ${flHintsMisleading} misleading, no-tool ${flNoToolChecked} / ${flNoToolFalseHints}, max ${flMaxNames} names, ${flMisleadingLimit}% rule` : failureProblems.join('; ')}`,
)
if (!schemaTokensFresh) failed = true
console.log(`${schemaTokensFresh ? 'ok  ' : 'FAIL'} server schema tokens ${schemaTokensFresh ? 'fresh' : 'stale'}`)
if (!calculatorEvidenceFresh) failed = true
console.log(`${calculatorEvidenceFresh ? 'ok  ' : 'FAIL'} calculator evidence ${calculatorEvidenceFresh ? 'fresh' : 'stale'}`)
if (!discoveryOk) failed = true
console.log(
  `${discoveryOk ? 'ok  ' : 'FAIL'} discovery doc ${discoveryOk ? `matches eval.json (${formatUs(evalDiscovery.gateway?.schemaTokens)} / ${formatUs(evalDiscovery.full?.schemaTokens)})` : discoveryProblems.join('; ')}`,
)
if (!controlDocsOk) failed = true
console.log(
  `${controlDocsOk ? 'ok  ' : 'FAIL'} control9 doc ${controlDocsOk ? `matches eval.json (${control9Metrics?.top1.toFixed(3)}; ${control9Metrics?.total - (Array.isArray(control9Metrics?.misses) ? control9Metrics.misses.length : 0)}/${control9Metrics?.total})` : controlDocProblems.join('; ')}`,
)
if (!costProfilesOk) failed = true
console.log(
  `${costProfilesOk ? 'ok  ' : 'FAIL'} cost profiles ${costProfilesOk ? `${profileCosts.length} match the snapshot` : 'do not match the snapshot or registry'}`,
)
if (!manifestProfilesOk) failed = true
console.log(
  `${manifestProfilesOk ? 'ok  ' : 'FAIL'} profile tokens ${manifestProfilesOk ? 'MEASURED matches the snapshot' : manifestMismatches.join('; ')}`,
)
if (!taskDataOk) failed = true
console.log(
  `${taskDataOk ? 'ok  ' : 'FAIL'} task cost ${taskDataOk ? `measured ${taskCosts.map((row) => row.id).join(', ')}` : 'does not match the snapshot or tasks.json'}` +
    (taskMissing.length ? ` · not measured: ${taskMissing.join(', ')} (hidden in the section)` : ''),
)
if (!catalogSnapshotOk) failed = true
console.log(
  `${catalogSnapshotOk ? 'ok  ' : 'FAIL'} catalog    ${catalogTools.length} tools in ${groups.length} groups` +
    (missingInRegistry.length ? ` · missing in registry: ${missingInRegistry.join(', ')}` : '') +
    (missingInSnapshot.length ? ` · missing in snapshot: ${missingInSnapshot.join(', ')}` : '') +
    (profileCountMismatches.length ? ` · profile counts: ${profileCountMismatches.join('; ')}` : ''),
)

console.log(`${capMatch ? 'ok  ' : 'FAIL'} output cap ${resultCap}`)
if (!capMatch) failed = true

if (failed && WARN_ONLY) {
  const behind = facts.version !== consoleVersion
  console.log('')
  console.log(`page describes ${facts.version} · product ${consoleVersion}`)
  if (behind) console.log(`the page is behind the repository: ${facts.version} -> ${consoleVersion}`)
  if (facts.tools !== toolCount) console.log(`tools: page ${facts.tools} · registry ${toolCount}`)
  if (facts.groups !== groups.length) console.log(`groups: page ${facts.groups} · registry ${groups.length}`)
  if (facts.hosts !== hostCount) console.log(`hosts: page ${facts.hosts} · setup installer ${hostCount}`)
  if (facts.suites !== suiteCount) console.log(`suites: page ${facts.suites} · tests ${suiteCount}`)
  if (!rootVersionOk) console.log(`root package.json is at ${rootVersion}, repository is at ${consoleVersion}`)
  if (!productOk) console.log(`footer says product ${productVersion}, repository is at ${consoleVersion}`)
  if (!chartFresh || !profileFresh || !catalogFresh || !costFresh || !accuracyFresh || !learningFresh || !learningOk || !nextStepOk || !failureOk || !calculatorEvidenceFresh) console.log('generated data is stale: run bun run check:facts --write')
  if (!discoveryOk) console.log(`discovery doc does not match eval.json: ${discoveryProblems.join('; ')}`)
  if (!controlDocsOk) console.log(`control9 paragraph does not match eval.json: ${controlDocProblems.join('; ')}`)
  if (!manifestProfilesOk) console.log(`profile token costs in src/facts.ts do not match the snapshot: ${manifestMismatches.join('; ')}`)
  if (!taskDataOk) console.log('task cost data does not match the snapshot or tasks.json')
  if (!accuracyOk) console.log(`first-run accuracy data does not match the reports or frozen query files: ${accuracyProblems.join('; ')}`)
  if (!learningOk) console.log(`usage learning data does not match the reports: ${learningProblems.join('; ')}`)
  if (!nextStepOk) console.log(`next-step hint data does not match the reports: ${nextStepProblems.join('; ')}`)
  if (!failureOk) console.log(`failure-learning data does not match the reports: ${failureProblems.join('; ')}`)
  if (!catalogSnapshotOk) console.log('catalogue snapshot does not match the registry or its profile counts')
  console.log('warning only: the build is not blocked')
  process.exit(0)
}

if (failed) {
  console.error(
    chartFresh && profileFresh && catalogFresh && costFresh && accuracyFresh && accuracyOk && learningFresh && learningOk && nextStepOk && failureOk && schemaTokensFresh && calculatorEvidenceFresh && discoveryOk && controlDocsOk && costProfilesOk && taskDataOk && catalogSnapshotOk && !manifestProfilesOk
      ? '\nThe page and the repository disagree. Update src/facts.ts, then the copy that quotes it.'
      : '\nA generated data file is out of date or the snapshot does not match the registry. Run: bun run check:facts --write',
  )
  process.exit(1)
}
console.log(
  `\nfacts match: ${consoleVersion} with ${toolCount} tools in ${groups.length} groups, ${hostCount} hosts, ${suiteCount} test suites, ${profiles.length} client profiles (${LOCAL ? 'local checkout' : `github ${REF}`})`,
)
