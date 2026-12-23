/*
  R477: memory and search numbers for the #memory-search section.

  Reads the real memory tools and their schemas from the MCP server, the
  memory store scoring and namespace rules, the consolidation limits, the
  local RAG search and embedder constants, the tools/list snapshot, the
  memory recall gate config and both frozen question sets. Writes
  src/memory.generated.json. With --check it fails when the artifact is stale
  or a source shape it parses has changed.

  Run from the repository root:
    node scripts/memory-data.mjs
    node scripts/memory-data.mjs --check
*/
import { createHash } from 'node:crypto'
import { access, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

import { REGISTRY_PATH, SNAPSHOT_PATH, parseToolGroups } from './lib/tools-catalog.mjs'

const ROOT = process.env.MCP_AIO_DIR || '.'
const MEMORY_TOOLS = 'console/agent-env-mcp-server/src/tools/memory.ts'
const MEMORY_STORE = 'console/agent-env-mcp-server/src/store/memory.ts'
const MEMORY_FACTS = 'console/agent-env-mcp-server/src/store/memory-facts.ts'
const MEMORY_CONSOLIDATE = 'console/agent-env-mcp-server/src/lib/memory-consolidate.ts'
const RAG_TOOLS = 'console/agent-env-mcp-server/src/tools/rag.ts'
const RAG_STORE = 'console/agent-env-mcp-server/src/store/rag.ts'
const RAG_EMBED = 'console/agent-env-mcp-server/src/store/rag-embed.ts'
const RECALL_GATE = 'console/scripts/memory-recall-gate-config.json'
const FROZEN = 'console/docs/eval/memory-recall/memory-recall-questions.json'
const FROZEN_SHA = `${FROZEN}.sha256`
const PARAPHRASE = 'console/docs/eval/memory-recall/memory-recall-paraphrase-questions.json'
const PARAPHRASE_SHA = `${PARAPHRASE}.sha256`
const DOCS = ['console/docs/memory-recall.md', 'console/docs/vector-memory.md']
const FACTS = 'src/facts.ts'
const PKG = 'console/package.json'
const TARGET = 'src/memory.generated.json'
const CHECK = process.argv.includes('--check')

function fail(message) {
  throw new Error(`memory-data: ${message}`)
}

const read = async (path, label) => {
  try {
    return await readFile(join(ROOT, path), 'utf8')
  } catch {
    fail(`${label} is missing: ${path}`)
  }
}

function mustMatch(text, regex, label) {
  const match = text.match(regex)
  if (!match) fail(`${label}: expected pattern is missing: ${regex}`)
  return match
}

function mustNumber(text, regex, label) {
  const raw = mustMatch(text, regex, label)[1].replace(/_/g, '')
  return Number(raw)
}

function mustInclude(text, needle, label) {
  if (!text.includes(needle)) fail(`${label}: expected text is missing: ${needle}`)
}

function toolBlock(source, tool, label) {
  const start = source.indexOf(`'${tool}',`)
  if (start < 0) fail(`${label}: tool ${tool} is not registered`)
  const next = source.indexOf('server.registerTool(', start + tool.length + 3)
  return source.slice(start, next < 0 ? undefined : next)
}

function numberExpression(source, name, label) {
  const raw = mustMatch(source, new RegExp(`export const ${name} = ([^\\n]+)`), label)[1].trim()
  const alias = raw.match(/^([A-Z_][A-Z0-9_]*)$/)
  if (alias) return numberExpression(source, alias[1], label)
  const numeric = raw.replace(/_/g, '')
  const product = numeric.match(/^(\d+)\s*\*\s*(\d+)\s*\*\s*(\d+)$/)
  if (product) return Number(product[1]) * Number(product[2]) * Number(product[3])
  if (!/^\d+(?:\.\d+)?$/.test(numeric)) fail(`${label}: ${name} is not a number: ${raw}`)
  return Number(numeric)
}

function stringExpression(source, name, label) {
  const raw = mustMatch(source, new RegExp(`export const ${name} = '([^']+)'`), label)[1]
  return raw
}

const [
  registry,
  memoryToolsSource,
  memoryStoreSource,
  memoryFactsSource,
  consolidateSource,
  ragtoolsSource,
  ragStoreSource,
  ragEmbedSource,
  snapshotSource,
  recallGateSource,
  frozenSource,
  frozenShaSource,
  paraphraseSource,
  paraphraseShaSource,
  factsSource,
  pkgSource,
  ...docSources
] = await Promise.all([
  read(REGISTRY_PATH, 'tool registry'),
  read(MEMORY_TOOLS, 'memory tools'),
  read(MEMORY_STORE, 'memory store'),
  read(MEMORY_FACTS, 'memory facts'),
  read(MEMORY_CONSOLIDATE, 'memory consolidation'),
  read(RAG_TOOLS, 'RAG tools'),
  read(RAG_STORE, 'RAG store'),
  read(RAG_EMBED, 'RAG embedder'),
  read(SNAPSHOT_PATH, 'tools snapshot'),
  read(RECALL_GATE, 'memory recall gate config'),
  read(FROZEN, 'frozen memory recall questions'),
  read(FROZEN_SHA, 'frozen question sha256'),
  read(PARAPHRASE, 'paraphrase question set'),
  read(PARAPHRASE_SHA, 'paraphrase question sha256'),
  read(FACTS, 'facts file'),
  read(PKG, 'console package'),
  ...DOCS.map((path) => read(path, 'memory docs')),
])
for (const [path, text] of DOCS.map((path, index) => [path, docSources[index] ?? ''])) {
  if (!text.trim()) fail(`${path}: docs are empty`)
}

/* ------------------------------------------------------- facts and version */

let pkgVersion
try {
  pkgVersion = JSON.parse(pkgSource).version
} catch {
  fail(`${PKG}: cannot parse JSON`)
}
const factsStart = factsSource.indexOf('export const FACTS')
const factsEnd = factsSource.indexOf('} as const', factsStart)
if (factsStart < 0 || factsEnd < 0) fail(`${FACTS}: FACTS object is missing`)
const factsBlock = factsSource.slice(factsStart, factsEnd)
const factVersion = mustMatch(factsBlock, /version:\s*'([^']+)'/, FACTS)[1]
const factCount = (name) => Number(mustMatch(factsBlock, new RegExp(`${name}:\\s*(\\d+)`), FACTS)[1])
const claims = {
  version: factVersion,
  tools: factCount('tools'),
  groups: factCount('groups'),
  hosts: factCount('hosts'),
  suites: factCount('suites'),
  profiles: factCount('profiles'),
}
if (factVersion !== pkgVersion) fail(`${PKG}: version ${pkgVersion} drifted from ${FACTS} version ${factVersion}`)

/* ------------------------------------------------------------ memory tools */

const groups = parseToolGroups(registry)
const memoryGroup = groups.find((entry) => entry.group === 'memory')
if (!memoryGroup) fail(`${REGISTRY_PATH}: TOOL_GROUPS has no memory group`)
const tools = memoryGroup.tools
if (tools.length !== 6) fail(`${MEMORY_TOOLS}: expected 6 memory tools, found ${tools.length}`)
for (const tool of tools) {
  mustInclude(memoryToolsSource, `'${tool}',`, MEMORY_TOOLS)
}

const setBlock = toolBlock(memoryToolsSource, 'memory_set', MEMORY_TOOLS)
const getBlock = toolBlock(memoryToolsSource, 'memory_get', MEMORY_TOOLS)
const searchBlock = toolBlock(memoryToolsSource, 'memory_search', MEMORY_TOOLS)
const listBlock = toolBlock(memoryToolsSource, 'memory_list', MEMORY_TOOLS)
const consolidateBlock = toolBlock(memoryToolsSource, 'memory_consolidate', MEMORY_TOOLS)

const keyMax = mustNumber(setBlock, /key:\s*z\.string\(\)\.min\(1\)\.max\((\d+)\)/, 'memory_set key')
const valueMax = mustNumber(setBlock, /value:\s*z\.string\(\)\.min\(1\)\.max\(([\d_]+)\)/, 'memory_set value')
const tagMax = mustNumber(setBlock, /tags:\s*z\.array\(z\.string\(\)\.min\(1\)\.max\((\d+)\)\)\.max\((\d+)\)/, 'memory_set tag')
const tagsMax = mustNumber(setBlock, /tags:\s*z\.array\(z\.string\(\)\.min\(1\)\.max\(\d+\)\)\.max\((\d+)\)/, 'memory_set tags')
mustInclude(setBlock, "z.enum(['overwrite', 'append'])", 'memory_set mode')
mustInclude(getBlock, `key: z.string().min(1).max(${keyMax})`, 'memory_get key')

const queryMax = mustNumber(searchBlock, /query:\s*z\.string\(\)\.max\((\d+)\)/, 'memory_search query')
const searchTagMax = mustNumber(searchBlock, /tag:\s*z\.string\(\)\.max\((\d+)\)/, 'memory_search tag')
const searchPage = mustMatch(searchBlock, /\{\s*defaultLimit:\s*(\d+),\s*maxLimit:\s*(\d+)\s*\}/, 'memory_search paging')
const searchDefaultLimit = Number(searchPage[1])
const searchMaxLimit = Number(searchPage[2])
mustInclude(searchBlock, 'includeSuperseded', 'memory_search includeSuperseded')

const listPrefixMax = mustNumber(listBlock, /prefix:\s*z\.string\(\)\.max\((\d+)\)/, 'memory_list prefix')
const listTagMax = mustNumber(listBlock, /tag:\s*z\.string\(\)\.max\((\d+)\)/, 'memory_list tag')
const listPage = mustMatch(listBlock, /\{\s*defaultLimit:\s*(\d+),\s*maxLimit:\s*(\d+)\s*\}/, 'memory_list paging')
const listDefaultLimit = Number(listPage[1])
const listMaxLimit = Number(listPage[2])

const keysMatch = mustMatch(consolidateBlock, /keys:\s*z\s*\.array\(z\.string\(\)\.min\(1\)\.max\((\d+)\)\)\s*\.min\((\d+)\)\s*\.max\((\d+)\)/, 'memory_consolidate keys')
const consolidateKeyMax = Number(keysMatch[1])
const consolidateKeysMin = Number(keysMatch[2])
const consolidateKeysMax = Number(keysMatch[3])
const staleSchema = mustMatch(consolidateBlock, /staleDays:\s*z\s*\.number\(\)\s*\.int\(\)\s*\.min\((\d+)\)\s*\.max\((\d+)\)/, 'memory_consolidate staleDays')
const consolidateStaleMin = Number(staleSchema[1])
const consolidateStaleMax = Number(staleSchema[2])
mustInclude(consolidateBlock, 'default(MEMORY_CONSOLIDATE_DEFAULT_STALE_DAYS)', 'memory_consolidate staleDays default')
const consolidateLimit = mustMatch(consolidateBlock, /limit:\s*z\s*\.number\(\)\s*\.int\(\)\s*\.min\((\d+)\)\s*\.max\((\d+)\)\s*\.optional\(\)\s*\.default\((\d+)\)/, 'memory_consolidate limit')
const consolidateLimitMin = Number(consolidateLimit[1])
const consolidateLimitMax = Number(consolidateLimit[2])
const consolidateLimitDefault = Number(consolidateLimit[3])
mustMatch(consolidateBlock, /z\s*\.enum\(\[\s*'report',\s*'preview',\s*'apply'\s*\]\)/, 'memory_consolidate mode')

/* ------------------------------------------------- memory search and isolation */

const excerptChars = mustNumber(memoryStoreSource, /slice\(start,\s*start \+ (\d+)\)/, MEMORY_STORE)
const excerptBefore = mustNumber(memoryStoreSource, /const start = idx > (\d+) \? idx -/, MEMORY_STORE)
const fullQueryKey = mustNumber(memoryStoreSource, /if \(keyLower\.includes\(query\)\) score \+= (\d+)/, MEMORY_STORE)
const fullQueryTags = mustNumber(memoryStoreSource, /if \(tagsLower\.includes\(query\)\) score \+= (\d+)/, MEMORY_STORE)
const fullQueryValue = mustNumber(memoryStoreSource, /if \(valLower\.includes\(query\)\) score \+= (\d+)/, MEMORY_STORE)
const termKey = mustNumber(memoryStoreSource, /if \(keyLower\.includes\(term\)\) score \+= (\d+)/, MEMORY_STORE)
const termTags = mustNumber(memoryStoreSource, /if \(tagsLower\.includes\(term\)\) score \+= (\d+)/, MEMORY_STORE)
const termValue = mustNumber(memoryStoreSource, /if \(valLower\.includes\(term\)\) score \+= (\d+)/, MEMORY_STORE)

mustInclude(memoryStoreSource, 'function memoryKeyNamespace(key: string): string', MEMORY_STORE)
mustInclude(memoryStoreSource, 'const slash = key.lastIndexOf(\'/\')', MEMORY_STORE)
const scopedToNamespace = /memoryKeyNamespace\(record\.key\) === namespace/.test(memoryStoreSource)
if (!scopedToNamespace) fail(`${MEMORY_STORE}: dedupe and supersession are no longer scoped to a key namespace`)
mustInclude(memoryStoreSource, 'Keys in different parent paths are separate namespaces', MEMORY_STORE)
const listPrefix = /prefix\?:/.test(memoryStoreSource) && /prefix/.test(listBlock)

const duplicateThreshold = numberExpression(memoryFactsSource, 'DUPLICATE_JACCARD_THRESHOLD', MEMORY_FACTS)
const staleDefault = numberExpression(consolidateSource, 'MEMORY_CONSOLIDATE_DEFAULT_STALE_DAYS', MEMORY_CONSOLIDATE)
const compareNotesMax = numberExpression(consolidateSource, 'MEMORY_CONSOLIDATE_MAX_COMPARE_NOTES', MEMORY_CONSOLIDATE)
const groupsMax = numberExpression(consolidateSource, 'MEMORY_CONSOLIDATE_MAX_GROUPS', MEMORY_CONSOLIDATE)
const contradictionsMax = numberExpression(consolidateSource, 'MEMORY_CONSOLIDATE_MAX_CONTRADICTIONS', MEMORY_CONSOLIDATE)
const chainsMax = numberExpression(consolidateSource, 'MEMORY_CONSOLIDATE_MAX_CHAINS', MEMORY_CONSOLIDATE)
const staleNotesMax = numberExpression(consolidateSource, 'MEMORY_CONSOLIDATE_MAX_STALE', MEMORY_CONSOLIDATE)
const chainDepthMax = numberExpression(consolidateSource, 'MEMORY_CONSOLIDATE_MAX_CHAIN_DEPTH', MEMORY_CONSOLIDATE)

/* --------------------------------------------------------------- profiles */

const snapshot = JSON.parse(snapshotSource)
const registryBlockEnd = registry.indexOf('export const MCP_CLIENT_PROFILES')
const profileBlock = registry.slice(registryBlockEnd, registry.indexOf('const KNOWN_GROUP_MAP', registryBlockEnd))
if (!profileBlock) fail(`${REGISTRY_PATH}: MCP_CLIENT_PROFILES is missing`)
const profileSpecs = [...profileBlock.matchAll(/\{\s*\n\s*id:\s*'([^']+)',([\s\S]*?)\n  \},/g)].map((match) => {
  const body = match[2]
  const listed = body.match(/groups:\s*\[([^\]]*)\]/)
  const groupIds = listed ? [...listed[1].matchAll(/'([^']+)'/g)].map((entry) => entry[1]) : groups.map((entry) => entry.group)
  const extras = [...(body.match(/extraTools:\s*\[([^\]]*)\]/)?.[1] ?? '').matchAll(/'([^']+)'/g)].map((entry) => entry[1])
  const excludes = [...(body.match(/excludeTools:\s*\[([^\]]*)\]/)?.[1] ?? '').matchAll(/'([^']+)'/g)].map((entry) => entry[1])
  return { id: match[1], groups: groupIds, extras, excludes }
})
if (profileSpecs.length !== claims.profiles) fail(`${REGISTRY_PATH}: expected ${claims.profiles} client profiles, found ${profileSpecs.length}`)
const snapshotRoles = Object.fromEntries(
  Object.entries(snapshot.profiles ?? {}).map(([id, value]) => [
    id,
    (value.tools ?? []).map((tool) => (typeof tool === 'string' ? tool : tool.name)).filter(Boolean),
  ]),
)
const memoryTools = new Set(tools)
const profiles = profileSpecs
  .map((spec) => {
    const included = new Set()
    for (const groupId of spec.groups) {
      const group = groups.find((entry) => entry.group === groupId)
      for (const tool of group?.tools ?? []) included.add(tool)
    }
    for (const extra of spec.extras) included.add(extra)
    for (const excluded of spec.excludes) included.delete(excluded)
    const exposed = tools.filter((tool) => included.has(tool))
    const snapshotExposed = (snapshotRoles[spec.id] ?? []).filter((tool) => memoryTools.has(tool))
    if (JSON.stringify([...exposed].sort()) !== JSON.stringify([...snapshotExposed].sort())) {
      fail(`${SNAPSHOT_PATH}: ${spec.id} snapshot exposes [${snapshotExposed.join(', ')}] but the registry gives [${exposed.join(', ')}]`)
    }
    return { id: spec.id, count: exposed.length, tools: exposed }
  })
  .filter((profile) => profile.count > 0)
const gatewaySpec = profileSpecs.find((spec) => spec.id === 'gateway')
if (!gatewaySpec) fail(`${REGISTRY_PATH}: gateway profile is missing`)
const gatewayTools = snapshotRoles.gateway ?? []
if (gatewayTools.some((tool) => memoryTools.has(tool))) fail(`${SNAPSHOT_PATH}: gateway lists a direct memory tool`)
const gatewayReach = ['tool_search', 'tool_describe', 'tool_dispatch'].filter((tool) => gatewayTools.includes(tool))
if (gatewayReach.length !== 3) fail(`${SNAPSHOT_PATH}: gateway no longer lists tool_search, tool_describe and tool_dispatch`)

/* --------------------------------------------------------------- RAG recall */

const ragGroup = groups.find((entry) => entry.tools.includes('rag_search'))
if (!ragGroup) fail(`${REGISTRY_PATH}: rag_search is not in any tool group`)
const ragSearchBlock = toolBlock(ragtoolsSource, 'rag_search', RAG_TOOLS)
const ragQueryMin = mustNumber(ragSearchBlock, /query:\s*z\.string\(\)\.min\((\d+)\)\.max\((\d+)\)/, 'rag_search query')
const ragQueryMax = mustNumber(ragSearchBlock, /query:\s*z\.string\(\)\.min\(\d+\)\.max\((\d+)\)/, 'rag_search query max')
if (ragQueryMin !== 1) fail(`${RAG_TOOLS}: rag_search query minimum changed from 1 to ${ragQueryMin}`)
const ragLimit = mustMatch(ragSearchBlock, /limit:\s*z\.number\(\)\.int\(\)\.min\((\d+)\)\.max\((\d+)\)\.default\((\d+)\)/, 'rag_search limit')
const ragLimitMin = Number(ragLimit[1])
const ragLimitMax = Number(ragLimit[2])
const ragLimitDefault = Number(ragLimit[3])
if (ragLimitMin !== 1) fail(`${RAG_TOOLS}: rag_search limit minimum changed from 1 to ${ragLimitMin}`)
const ragCollectionMax = mustNumber(ragSearchBlock, /collection:\s*z\.string\(\)\.max\((\d+)\)/, 'rag_search collection')
const ragProfiles = profileSpecs
  .filter((spec) => (snapshotRoles[spec.id] ?? []).includes('rag_search'))
  .map((spec) => spec.id)

const number = (name) => numberExpression(ragStoreSource, name, RAG_STORE)
const ragIndexMaxChunks = number('RAG_INDEX_MAX_CHUNKS')
const ragIndexMaxBytes = number('RAG_INDEX_MAX_BYTES')
const ragVectorMaxEntries = number('RAG_VECTOR_MAX_ENTRIES')
const ragVectorMaxBytes = number('RAG_VECTOR_MAX_BYTES')
const ragVectorMinCosine = number('RAG_VECTOR_MIN_COSINE')
const ragVectorCandidateLimit = number('RAG_VECTOR_CANDIDATE_LIMIT')
const ragFusionLexicalWeight = number('RAG_FUSION_LEXICAL_WEIGHT')
const ragFusionLexicalCosineWeight = number('RAG_FUSION_LEXICAL_COSINE_WEIGHT')
const ragFusionBilingualCosineWeight = number('RAG_FUSION_BILINGUAL_COSINE_WEIGHT')
const ragFusionVectorWeight = number('RAG_FUSION_VECTOR_WEIGHT')
const ragFusionLexicalScale = number('RAG_FUSION_LEXICAL_SCALE')
const ragTitleWeight = number('RAG_TITLE_WEIGHT')
const ragSameFilePenalty = number('RAG_SAME_FILE_PENALTY')
const ragMinScore = number('RAG_MIN_SCORE')

const embedNumber = (name) => numberExpression(ragEmbedSource, name, RAG_EMBED)
const embedString = (name) => stringExpression(ragEmbedSource, name, RAG_EMBED)
const embedDim = embedNumber('RAG_LOCAL_EMBED_DIM_V2')
const embedModelBase = embedString('RAG_LOCAL_EMBED_MODEL_V2')
const embedAlgorithm = embedString('RAG_LOCAL_EMBED_ALGORITHM_V2')
const embedCharNgram = embedNumber('RAG_LOCAL_EMBED_CHAR_NGRAM')
const embedBatch = embedNumber('RAG_EMBED_BATCH')
const embedBigramWeight = embedNumber('RAG_LOCAL_EMBED_BIGRAM_WEIGHT')
const embedCharWeight = embedNumber('RAG_LOCAL_EMBED_CHAR_WEIGHT')
const embedExpansionWeight = embedNumber('RAG_LOCAL_EMBED_EXPANSION_WEIGHT')
const embedVariantWeight = embedNumber('RAG_LOCAL_EMBED_VARIANT_WEIGHT')
const quantizationDefault = mustMatch(ragEmbedSource, /this\.quantization = options\.quantization \?\? '([^']+)'/, RAG_EMBED)[1]
if (quantizationDefault !== 'int8') fail(`${RAG_EMBED}: default quantization is ${quantizationDefault}, expected int8`)

const recallGate = JSON.parse(recallGateSource)
const thresholds = recallGate.thresholds ?? {}
for (const key of ['ragRecallAt1Min', 'ragRecallAt5Min', 'ragMedianMsMax', 'ragP95MsMax']) {
  if (typeof thresholds[key] !== 'number') fail(`${RECALL_GATE}: threshold ${key} is missing`)
}

function parseFrozen(source, name, shaSource) {
  let data
  try {
    data = JSON.parse(source)
  } catch {
    fail(`${name}: cannot parse JSON`)
  }
  const questions = data.questions
  if (!Array.isArray(questions) || questions.length === 0) fail(`${name}: questions array is missing`)
  const categories = {}
  for (const question of questions) {
    const category = question?.category
    if (typeof category !== 'string' || !category) fail(`${name}: a question has no category`)
    categories[category] = (categories[category] ?? 0) + 1
  }
  const sha = createHash('sha256').update(source, 'utf8').digest('hex')
  const expected = mustMatch(shaSource, /^([0-9a-f]{64})\s+/, `${name}.sha256`)[1]
  if (sha !== expected) fail(`${name}: sha256 ${sha} does not match ${name}.sha256 ${expected}`)
  return { frozenAt: data.frozenAt ?? null, questions: questions.length, categories, sha256: sha }
}
const frozen = parseFrozen(frozenSource, FROZEN, frozenShaSource)
const paraphrase = parseFrozen(paraphraseSource, PARAPHRASE, paraphraseShaSource)
if (frozen.categories.memory !== 6) fail(`${FROZEN}: expected 6 memory questions, found ${frozen.categories.memory}`)

const data = {
  generatedBy: 'scripts/memory-data.mjs',
  sources: {
    registry: REGISTRY_PATH,
    memoryTools: MEMORY_TOOLS,
    memoryStore: MEMORY_STORE,
    memoryFacts: MEMORY_FACTS,
    memoryConsolidate: MEMORY_CONSOLIDATE,
    ragTools: RAG_TOOLS,
    ragStore: RAG_STORE,
    ragEmbed: RAG_EMBED,
    toolsSnapshot: SNAPSHOT_PATH,
    recallGate: RECALL_GATE,
    frozenQuestions: FROZEN,
    paraphraseQuestions: PARAPHRASE,
    docs: DOCS,
  },
  claims,
  group: 'memory',
  toolCount: tools.length,
  tools,
  profileCount: profiles.length,
  profiles,
  gateway: { id: 'gateway', directTools: 0, reachTools: gatewayReach },
  limits: {
    keyMax,
    valueMax,
    tagMax,
    tagsMax,
    search: {
      queryMax,
      tagMax: searchTagMax,
      defaultLimit: searchDefaultLimit,
      maxLimit: searchMaxLimit,
      includeSupersededDefault: false,
      excerptChars,
      excerptBefore,
      scoring: { fullQueryKey, fullQueryTags, fullQueryValue, termKey, termTags, termValue },
    },
    list: {
      prefixMax: listPrefixMax,
      tagMax: listTagMax,
      defaultLimit: listDefaultLimit,
      maxLimit: listMaxLimit,
      prefixFilter: listPrefix,
    },
    consolidate: {
      keysMin: consolidateKeysMin,
      keysMax: consolidateKeysMax,
      keyMax: consolidateKeyMax,
      limitMin: consolidateLimitMin,
      limitMax: consolidateLimitMax,
      limitDefault: consolidateLimitDefault,
      staleDaysDefault: staleDefault,
      staleDaysMin: consolidateStaleMin,
      staleDaysMax: consolidateStaleMax,
      compareNotesMax,
      groupsMax,
      contradictionsMax,
      chainsMax,
      staleNotesMax,
      chainDepthMax,
    },
    duplicateThreshold,
  },
  isolation: {
    namespace: 'parent path before the last slash',
    dedupeScoped: true,
    supersedeScoped: true,
    listPrefix: listPrefix,
  },
  rag: {
    tool: 'rag_search',
    group: ragGroup.group,
    profileCount: ragProfiles.length,
    profiles: ragProfiles,
    queryMax: ragQueryMax,
    limitDefault: ragLimitDefault,
    limitMax: ragLimitMax,
    collectionMax: ragCollectionMax,
    constants: {
      indexMaxChunks: ragIndexMaxChunks,
      indexMaxBytes: ragIndexMaxBytes,
      indexMaxMiB: ragIndexMaxBytes / (1024 * 1024),
      vectorMaxEntries: ragVectorMaxEntries,
      vectorMaxBytes: ragVectorMaxBytes,
      vectorMaxMiB: ragVectorMaxBytes / (1024 * 1024),
      vectorMinCosine: ragVectorMinCosine,
      vectorCandidateLimit: ragVectorCandidateLimit,
      fusionLexicalWeight: ragFusionLexicalWeight,
      fusionLexicalCosineWeight: ragFusionLexicalCosineWeight,
      fusionBilingualCosineWeight: ragFusionBilingualCosineWeight,
      fusionVectorWeight: ragFusionVectorWeight,
      fusionLexicalScale: ragFusionLexicalScale,
      titleWeight: ragTitleWeight,
      sameFilePenalty: ragSameFilePenalty,
      minScore: ragMinScore,
    },
    embed: {
      dim: embedDim,
      model: `${embedModelBase}-d${embedDim}`,
      algorithm: embedAlgorithm,
      quantization: quantizationDefault,
      batch: embedBatch,
      charNgram: embedCharNgram,
      bigramWeight: embedBigramWeight,
      charWeight: embedCharWeight,
      expansionWeight: embedExpansionWeight,
      variantWeight: embedVariantWeight,
    },
  },
  recall: {
    frozenAt: frozen.frozenAt,
    questions: frozen.questions,
    categories: frozen.categories,
    sha256: frozen.sha256,
    paraphraseFrozenAt: paraphrase.frozenAt,
    paraphraseQuestions: paraphrase.questions,
    paraphraseCategories: paraphrase.categories,
    paraphraseSha256: paraphrase.sha256,
    thresholds: {
      ragRecallAt1Min: thresholds.ragRecallAt1Min,
      ragRecallAt5Min: thresholds.ragRecallAt5Min,
      ragMedianMsMax: thresholds.ragMedianMsMax,
      ragP95MsMax: thresholds.ragP95MsMax,
    },
  },
}

const body = `${JSON.stringify(data, null, 2)}\n`
const summary =
  `${data.toolCount} memory tools in group ${data.group}, ${data.profileCount} profiles (${profiles.map((profile) => profile.id).join(', ')}), ` +
  `${data.profiles.find((profile) => profile.id === 'coding')?.count ?? 0} in coding, ` +
  `${data.rag.constants.indexMaxChunks} chunks / ${data.rag.constants.vectorMaxEntries} vectors, ` +
  `${data.recall.questions} frozen + ${data.recall.paraphraseQuestions} paraphrase questions`

if (CHECK) {
  const current = await readFile(join(ROOT, TARGET), 'utf8').catch(() => '')
  if (current !== body) {
    console.error(`memory-data: ${TARGET} is stale against the memory tools, stores, snapshot, recall gate and frozen sets.`)
    console.error('memory-data: run `node scripts/memory-data.mjs` and commit the change.')
    process.exit(1)
  }
  console.log(`memory-data: ${TARGET} matches the repository (${summary})`)
} else {
  const current = await readFile(join(ROOT, TARGET), 'utf8').catch(() => '')
  if (current !== body) {
    await writeFile(join(ROOT, TARGET), body)
    console.log(`memory-data: wrote ${TARGET} (${summary})`)
  } else {
    console.log(`memory-data: ${TARGET} already matches the repository (${summary})`)
  }
}
