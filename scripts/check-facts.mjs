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

const OWNER = 'LukaszZAtos'
const REPO = 'mcp-aio'
const REF = process.env.FACTS_REF || 'main'
const LOCAL = process.env.MCP_AIO_DIR
const WRITE = process.argv.includes('--write')
/* --against-repo reports the gap and exits 0; plain check:facts fails on it. */
const WARN_ONLY = process.argv.includes('--against-repo')

const REGISTRY = 'console/agent-env-mcp-server/src/tools/env.ts'
const TESTS = 'console/tests/self-improvement.test.ts'
const PLAN = 'docs/all-in-one-plan.md'
const CONFIG = 'console/agent-env-mcp-server/src/config.ts'
const CONSOLE_PKG = 'console/package.json'
const FACTS_FILE = 'src/facts.ts'
const PRODUCT_FILE = 'src/product.ts'
const CHART_DATA = 'src/chart-data.ts'
const PROFILE_DATA = 'src/profile-data.ts'
const SNAPSHOT = 'console/docs/proof-agent-ux/tools-snapshot.json'
const EVAL_JSON = 'console/docs/proof-agent-ux/eval.json'
const TASKS_JSON = 'console/docs/proof-agent-ux/tasks.json'
const CATALOG_DATA = 'src/catalog-data.ts'
const COST_DATA = 'src/cost-data.ts'
const ACCURACY_DATA = 'src/accuracy-data.ts'
const LEARNING_DATA = 'src/learning-data.ts'
const USAGE_LEARNING_JSON = 'console/docs/proof-agent-ux/usage-learning.json'
const USAGE_LEARNING_MD = 'console/docs/proof-agent-ux/usage-learning.md'
const USAGE_LEARNING_DOC = 'console/docs/usage-learning.md'
const NEXT_STEP_JSON = 'console/docs/proof-agent-ux/next-step.json'
const NEXT_STEP_MD = 'console/docs/proof-agent-ux/next-step.md'
const AGENT_UX_DOC = 'console/docs/agent-ux.md'
const EVAL_DOC = 'console/docs/proof-agent-ux/eval.md'
const CONTROL_JSON = 'console/docs/proof-agent-ux/control.json'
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
  suites: Number(factsSource.match(/suites:\s*(\d+)/)?.[1]),
  profiles: Number(factsSource.match(/profiles:\s*(\d+)/)?.[1]),
}

/* The console version, so the release section cannot quote an old one. */
const consoleVersion = JSON.parse(await read(CONSOLE_PKG)).version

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
  Search accuracy section data: only the first run of each fresh measurement
  set (control4-control9), never the after-fix reruns. The first-run numbers come
  from the committed reports (console/docs/agent-ux.md and
  console/docs/proof-agent-ux/eval.md); query totals, language coverage, no-tool
  totals, typo counts and the frozen SHA-256 checksums come from the query files
  and control.json. check-facts seals every value against those sources and
  regenerates src/accuracy-data.ts, so the chart cannot drift from the repository.
*/
const ACCURACY_IDS = ['control4', 'control5', 'control6', 'control7', 'control8', 'control9']
const accuracyDocTexts = {
  agentUx: await read(AGENT_UX_DOC),
  eval: await read(EVAL_DOC),
}
const controlJson = JSON.parse(await read(CONTROL_JSON))
const controlSets = Array.isArray(controlJson.sets) ? controlJson.sets : []
const mdParagraphs = (doc) =>
  doc
    .split(/\n\s*\n/)
    .map((part) => part.replace(/\s+/g, ' ').trim())
    .filter(Boolean)
const firstRunFromDoc = (doc, id, requireNoTool = true) => {
  const para = mdParagraphs(doc).find((part) => part.startsWith(`\`${id}\``))
  if (!para) throw new Error(`first-run accuracy paragraph for ${id} was not found`)
  const top1Text = para.match(/(?:measured top-1|first run was top-1|first-run result: top-1)\s+([0-9.]+)/i)?.[1]
  const noTool = para.match(/no-tool\s+(\d+)\/(\d+)/i)
  if (!top1Text || (requireNoTool && !noTool)) throw new Error(`first-run top-1 or no-tool value for ${id} was not found`)
  return {
    top1: Number(top1Text),
    noToolCorrect: noTool ? Number(noTool[1]) : null,
    noToolTotal: noTool ? Number(noTool[2]) : null,
  }
}
const accuracyProblems = []
const accuracyRows = []
for (const id of ACCURACY_IDS) {
  const number = id.replace('control', '')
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
    (q) => String(q?.kind ?? '').includes('no_tool') || (Array.isArray(q?.tags) && q.tags.includes('no_tool')),
  ).length
  const typos = list.filter(
    (q) => (Array.isArray(q?.tags) && q.tags.includes('typo')) || String(q?.kind ?? '').includes('typo'),
  ).length
  const langs = new Set(list.map((q) => q?.lang))
  const allLangs = ['en', 'de', 'es', 'fr', 'uk', 'pl'].every((code) => langs.has(code)) && langs.size === 6
  const date = typeof queryDoc.frozenAt === 'string' ? queryDoc.frozenAt : ''
  const hits = Math.round(expected.top1 * queries)
  if (queryDoc.role !== 'measurement') accuracyProblems.push(`${id}: role ${queryDoc.role} is not measurement`)
  if (controlSet?.role !== 'measurement') accuracyProblems.push(`${id}: control.json role ${controlSet?.role} is not measurement`)
  if (controlSet?.queries !== queries) accuracyProblems.push(`${id}: control.json queries ${controlSet?.queries} != ${queries}`)
  if (controlSet?.file !== `scripts/agent-ux-control${number}-queries.json`)
    accuracyProblems.push(`${id}: control.json file ${controlSet?.file} is not the frozen query file`)
  if (!sidecarHash || sidecarHash !== computedHash) accuracyProblems.push(`${id}: sidecar sha256 does not match the query file`)
  if (controlSet?.sha256 !== computedHash) accuracyProblems.push(`${id}: control.json sha256 does not match the query file`)
  if (expected.top1 !== fromAgentDoc.top1) accuracyProblems.push(`${id}: first-run top-1 differs between eval.md and agent-ux.md`)
  if (expected.noToolTotal !== null && (expected.noToolCorrect !== fromAgentDoc.noToolCorrect || expected.noToolTotal !== fromAgentDoc.noToolTotal))
    accuracyProblems.push(`${id}: first-run no-tool differs between eval.md and agent-ux.md`)
  if (fromAgentDoc.noToolTotal !== noTool) accuracyProblems.push(`${id}: no-tool total ${fromAgentDoc.noToolTotal} != ${noTool} query requests`)
  if (fromAgentDoc.noToolCorrect !== null && (fromAgentDoc.noToolCorrect < 0 || fromAgentDoc.noToolCorrect > noTool))
    accuracyProblems.push(`${id}: no-tool correct ${fromAgentDoc.noToolCorrect} is out of range for ${noTool} requests`)
  if (!Number.isFinite(expected.top1) || expected.top1 <= 0 || expected.top1 > 1) accuracyProblems.push(`${id}: top-1 ${expected.top1} is out of range`)
  if (queries <= 0 || Number((hits / queries).toFixed(3)) !== expected.top1) accuracyProblems.push(`${id}: first-run top-1 ${expected.top1} does not match ${hits}/${queries}`)
  if (!allLangs) accuracyProblems.push(`${id}: expected all six languages, got ${[...langs].join(', ')}`)
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) accuracyProblems.push(`${id}: frozenAt date ${date || '(missing)'} is not ISO`)
  accuracyRows.push({
    id,
    queries,
    hits,
    top1: expected.top1,
    noTool,
    noToolCorrect: fromAgentDoc.noToolCorrect ?? 0,
    noToolTotal: fromAgentDoc.noToolTotal ?? noTool,
    typos,
    languages: langs.size,
    date,
  })
}
const accuracyOk = accuracyProblems.length === 0
const accuracyDate = accuracyRows.length && accuracyRows.every((row) => row.date === accuracyRows[0].date) ? accuracyRows[0].date : 'mixed'
const accuracyTotalQueries = accuracyRows.reduce((sum, row) => sum + row.queries, 0)
const accuracyFirst = accuracyRows[0]?.top1 ?? 0
const accuracyLast = accuracyRows[accuracyRows.length - 1]?.top1 ?? 0
const accuracyGain = Number((accuracyLast - accuracyFirst).toFixed(3))
const accuracyNoTool = accuracyRows.map((row) => row.noTool)
const accuracyTypos = accuracyRows.map((row) => row.typos)
const generatedAccuracy = `/*
  Generated by scripts/check-facts.mjs from ${AGENT_UX_DOC},
  ${EVAL_DOC}, ${CONTROL_JSON} and the frozen query files
  console/scripts/agent-ux-control{4,5,6,7,8,9}-queries.json.
  Only the first run of each new measurement set is recorded here; after-fix
  reruns are regression measurements and are deliberately left out.
  Do not edit by hand: run \`bun run check:facts --write\` after a measurement changes.
*/
export type AccuracySetId = ${ACCURACY_IDS.map((id) => `'${id}'`).join(' | ')}
export type AccuracySet = { id: AccuracySetId; queries: number; hits: number; top1: number; noTool: number; typos: number; languages: number; date: string }

export const ACCURACY_SETS: AccuracySet[] = [
${accuracyRows.map((row) => `  { id: '${row.id}', queries: ${row.queries}, hits: ${row.hits}, top1: ${row.top1}, noTool: ${row.noTool}, typos: ${row.typos}, languages: ${row.languages}, date: ${JSON.stringify(row.date)} },`).join('\n')}
]

export const ACCURACY_FACTS: {
  measuredAt: string
  sets: number
  totalQueries: number
  languages: number
  first: number
  last: number
  gain: number
  latestNoToolCorrect: number
  latestNoToolTotal: number
  noToolMin: number
  noToolMax: number
  typoMin: number
  typoMax: number
  measured: boolean
} = {
  measuredAt: ${JSON.stringify(accuracyDate)},
  sets: ${accuracyRows.length},
  totalQueries: ${accuracyTotalQueries},
  languages: ${Math.max(...accuracyRows.map((row) => row.languages), 0)},
  first: ${accuracyFirst},
  last: ${accuracyLast},
  gain: ${accuracyGain},
  latestNoToolCorrect: ${accuracyRows[accuracyRows.length - 1]?.noToolCorrect ?? 0},
  latestNoToolTotal: ${accuracyRows[accuracyRows.length - 1]?.noToolTotal ?? 0},
  noToolMin: ${accuracyNoTool.length ? Math.min(...accuracyNoTool) : 0},
  noToolMax: ${accuracyNoTool.length ? Math.max(...accuracyNoTool) : 0},
  typoMin: ${accuracyTypos.length ? Math.min(...accuracyTypos) : 0},
  typoMax: ${accuracyTypos.length ? Math.max(...accuracyTypos) : 0},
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
const generatedLearning = `/*
  Generated by scripts/check-facts.mjs from ${USAGE_LEARNING_JSON},
  ${USAGE_LEARNING_MD} and ${USAGE_LEARNING_DOC}; next-step hint values
  come from ${NEXT_STEP_JSON} and ${NEXT_STEP_MD}.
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
    codingProfile.excludes.length
  : 0
const unknownGroups = profiles.flatMap((p) => p.groups.filter((id) => !knownGroups.has(id)))

const checks = [
  ['tools', facts.tools, toolCount],
  ['groups', facts.groups, groups.length],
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
if (!schemaTokensFresh) failed = true
console.log(`${schemaTokensFresh ? 'ok  ' : 'FAIL'} server schema tokens ${schemaTokensFresh ? 'fresh' : 'stale'}`)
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
  if (facts.suites !== suiteCount) console.log(`suites: page ${facts.suites} · tests ${suiteCount}`)
  if (!productOk) console.log(`footer says product ${productVersion}, repository is at ${consoleVersion}`)
  if (!chartFresh || !profileFresh || !catalogFresh || !costFresh || !accuracyFresh || !learningFresh || !learningOk || !nextStepOk) console.log('generated data is stale: run bun run check:facts --write')
  if (!manifestProfilesOk) console.log(`profile token costs in src/facts.ts do not match the snapshot: ${manifestMismatches.join('; ')}`)
  if (!taskDataOk) console.log('task cost data does not match the snapshot or tasks.json')
  if (!accuracyOk) console.log(`first-run accuracy data does not match the reports or frozen query files: ${accuracyProblems.join('; ')}`)
  if (!learningOk) console.log(`usage learning data does not match the reports: ${learningProblems.join('; ')}`)
  if (!nextStepOk) console.log(`next-step hint data does not match the reports: ${nextStepProblems.join('; ')}`)
  if (!catalogSnapshotOk) console.log('catalogue snapshot does not match the registry or its profile counts')
  console.log('warning only: the build is not blocked')
  process.exit(0)
}

if (failed) {
  console.error(
    chartFresh && profileFresh && catalogFresh && costFresh && accuracyFresh && accuracyOk && learningFresh && learningOk && nextStepOk && schemaTokensFresh && costProfilesOk && taskDataOk && catalogSnapshotOk && !manifestProfilesOk
      ? '\nThe page and the repository disagree. Update src/facts.ts, then the copy that quotes it.'
      : '\nA generated data file is out of date or the snapshot does not match the registry. Run: bun run check:facts --write',
  )
  process.exit(1)
}
console.log(
  `\nfacts match: ${consoleVersion} with ${toolCount} tools in ${groups.length} groups, ${suiteCount} test suites, ${profiles.length} client profiles (${LOCAL ? 'local checkout' : `github ${REF}`})`,
)
