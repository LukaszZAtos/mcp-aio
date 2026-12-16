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
  set (control4-control8), never the after-fix reruns. The first-run numbers come
  from the committed reports (console/docs/agent-ux.md and
  console/docs/proof-agent-ux/eval.md); query totals, language coverage, no-tool
  totals, typo counts and the frozen SHA-256 checksums come from the query files
  and control.json. check-facts seals every value against those sources and
  regenerates src/accuracy-data.ts, so the chart cannot drift from the repository.
*/
const ACCURACY_IDS = ['control4', 'control5', 'control6', 'control7', 'control8']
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
  console/scripts/agent-ux-control{4,5,6,7,8}-queries.json.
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
  if (!chartFresh || !profileFresh || !catalogFresh || !costFresh || !accuracyFresh) console.log('generated data is stale: run bun run check:facts --write')
  if (!manifestProfilesOk) console.log(`profile token costs in src/facts.ts do not match the snapshot: ${manifestMismatches.join('; ')}`)
  if (!taskDataOk) console.log('task cost data does not match the snapshot or tasks.json')
  if (!accuracyOk) console.log(`first-run accuracy data does not match the reports or frozen query files: ${accuracyProblems.join('; ')}`)
  if (!catalogSnapshotOk) console.log('catalogue snapshot does not match the registry or its profile counts')
  console.log('warning only: the build is not blocked')
  process.exit(0)
}

if (failed) {
  console.error(
    chartFresh && profileFresh && catalogFresh && costFresh && accuracyFresh && accuracyOk && schemaTokensFresh && costProfilesOk && taskDataOk && catalogSnapshotOk && !manifestProfilesOk
      ? '\nThe page and the repository disagree. Update src/facts.ts, then the copy that quotes it.'
      : '\nA generated data file is out of date or the snapshot does not match the registry. Run: bun run check:facts --write',
  )
  process.exit(1)
}
console.log(
  `\nfacts match: ${consoleVersion} with ${toolCount} tools in ${groups.length} groups, ${suiteCount} test suites, ${profiles.length} client profiles (${LOCAL ? 'local checkout' : `github ${REF}`})`,
)
