/*
  R479: numbers for the #new-features section.

  Reads the real source shapes and docs of the December server changes:
    - optional SQLite FTS5 RAG sidecar and the two env caps
    - OSV.dev advisory checks in package_verify
    - extra workspace roots across tools and env_overview
    - approval.expired and Slack/Discord webhook formatting
    - full published skill tree in resources/list (R478)
    - evaluations/v1 acceptance suite
    - console workspace diagnostics with a full revision check
    - web search, live docs lookup, MCP Registry discovery and 11-language
      symbol skeleton in web_fetch / API
    - read-only external databases in db_* (ws SQLite, PostgreSQL, MySQL, Redis)
    - image metadata and optional local Tesseract OCR in doc_to_markdown
    - GitHub/GitLab forge lookups and Telegram/Teams webhook formatting
    - compiler/linter diagnostics in /api/code/diagnostics and test_detect
    - ODT/ODS/ODP/EPUB/EML/ICS conversion and document-aware RAG indexing
    - RSS/feed, sitemap, arXiv, Wikipedia and CVE/OSV intel in web_fetch
    - read-only Docker/Compose inspection in app_list and /api/apps/containers
    - Skills import from any public git repository
    - package registry lookup (pkg:) and workspace dependency audit
    - workspace config/Dockerfile/Actions validator and JSONL/SVG conversion
    - live service status (status:) and unified workspace doctor
    - skill_read access to bundled playbooks
  Writes src/new-features.generated.json. With --check it fails when the
  artifact is stale or a source shape it parses has changed.

  Run from the repository root:
    node scripts/new-features-data.mjs
    node scripts/new-features-data.mjs --check
*/
import { readFile, writeFile, readdir } from 'node:fs/promises'
import { join } from 'node:path'

const ROOT = process.env.MCP_AIO_DIR || '.'
const RAG_STORE = 'console/agent-env-mcp-server/src/store/rag.ts'
const RAG_FTS = 'console/agent-env-mcp-server/src/store/rag-fts.ts'
const PACKAGE_VERIFY = 'console/agent-env-mcp-server/src/lib/package-verify.ts'
const WEB_TOOLS = 'console/agent-env-mcp-server/src/tools/web.ts'
const WORKSPACE_ROOTS = 'console/agent-env-mcp-server/src/lib/workspace-roots.ts'
const CONFIG = 'console/agent-env-mcp-server/src/config.ts'
const ENV_TOOLS = 'console/agent-env-mcp-server/src/tools/env.ts'
const EVENTS_EXT = 'console/agent-env-mcp-server/src/lib/events-extension.ts'
const WEBHOOKS = 'console/agent-env-mcp-server/src/store/webhooks.ts'
const SKILLS_EXT = 'console/agent-env-mcp-server/src/lib/skills-extension.ts'
const SKILLS_PROOF = 'console/docs/proof/r478-skills-resources-list.md'
const EVAL_SCORE = 'evaluations/v1/score.py'
const EVAL_TASKS = 'evaluations/v1/tasks.tsv'
const WORKSPACE_PROBE = 'console/src/server/workspace-probe.ts'
const CONSOLE_SERVER = 'console/server.ts'
const WEB_SEARCH = 'console/agent-env-mcp-server/src/lib/web-search.ts'
const DOCS_LOOKUP = 'console/agent-env-mcp-server/src/lib/docs-lookup.ts'
const REGISTRY_DISCOVER = 'console/agent-env-mcp-server/src/lib/registry-discover.ts'
const FORGE_API = 'console/agent-env-mcp-server/src/lib/forge-api.ts'
const EXTERNAL_DB = 'console/agent-env-mcp-server/src/lib/external-db.ts'
const IMAGE_OCR = 'console/agent-env-mcp-server/src/lib/image-ocr.ts'
const SQLITE_TOOLS = 'console/agent-env-mcp-server/src/tools/sqlite.ts'
const HUB_STORE = 'console/agent-env-mcp-server/src/store/agent-efficiency-hub.ts'
const CODE_DIAGNOSTICS = 'console/agent-env-mcp-server/src/lib/code-diagnostics.ts'
const DOCUMENT_CONVERT = 'console/agent-env-mcp-server/src/lib/document-convert.ts'
const RESEARCH_FEEDS = 'console/agent-env-mcp-server/src/lib/research-feeds.ts'
const CONTAINER_INSPECT = 'console/agent-env-mcp-server/src/lib/container-inspect.ts'
const REPO_SKILLS = 'console/agent-env-mcp-server/src/sources/repo.ts'
const SOURCE_IMPORT = 'console/agent-env-mcp-server/src/sources/import.ts'
const SOURCES_TOOLS = 'console/agent-env-mcp-server/src/tools/sources.ts'
const SKILLS_TOOLS = 'console/agent-env-mcp-server/src/tools/skills.ts'
const APPS_MANAGER = 'console/agent-env-mcp-server/src/apps/manager.ts'
const DEP_AUDIT = 'console/agent-env-mcp-server/src/lib/dep-audit.ts'
const CONFIG_VALIDATE = 'console/agent-env-mcp-server/src/lib/config-validate.ts'
const STATUS_CHECK = 'console/agent-env-mcp-server/src/lib/status-check.ts'
const WORKSPACE_DOCTOR = 'console/agent-env-mcp-server/src/lib/workspace-doctor.ts'
const PLAYBOOKS_LIB = 'console/agent-env-mcp-server/src/lib/playbooks.ts'
const TOOL_FILES = {
  workspace: 'console/agent-env-mcp-server/src/tools/workspace.ts',
  documents: 'console/agent-env-mcp-server/src/tools/documents.ts',
  symbols: 'console/agent-env-mcp-server/src/tools/symbols.ts',
  test: 'console/agent-env-mcp-server/src/tools/test.ts',
  rag: 'console/agent-env-mcp-server/src/tools/rag.ts',
}
const FACTS = 'src/facts.ts'
const PKG = 'console/package.json'
const TARGET = 'src/new-features.generated.json'
const CHECK = process.argv.includes('--check')

function fail(message) {
  throw new Error(`new-features-data: ${message}`)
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

function mustInclude(text, needle, label) {
  if (!text.includes(needle)) fail(`${label}: expected text is missing: ${needle}`)
}

const source = Object.fromEntries(
  await Promise.all(
    [
      [RAG_STORE, 'RAG store'],
      [RAG_FTS, 'RAG FTS sidecar'],
      [PACKAGE_VERIFY, 'package_verify'],
      [WEB_TOOLS, 'web tools'],
      [WORKSPACE_ROOTS, 'workspace roots'],
      [CONFIG, 'server config'],
      [ENV_TOOLS, 'env tools'],
      [EVENTS_EXT, 'events extension'],
      [WEBHOOKS, 'webhooks store'],
      [SKILLS_EXT, 'skills extension'],
      [SKILLS_PROOF, 'R478 proof'],
      [EVAL_SCORE, 'eval score script'],
      [EVAL_TASKS, 'eval tasks'],
      [WORKSPACE_PROBE, 'workspace probe'],
      [CONSOLE_SERVER, 'console server'],
      [WEB_SEARCH, 'web search'],
      [DOCS_LOOKUP, 'docs lookup'],
      [REGISTRY_DISCOVER, 'registry discover'],
      [FORGE_API, 'forge api'],
      [EXTERNAL_DB, 'external db'],
      [IMAGE_OCR, 'image ocr'],
      [SQLITE_TOOLS, 'sqlite tools'],
      [HUB_STORE, 'efficiency hub store'],
      [CODE_DIAGNOSTICS, 'code diagnostics'],
      [DOCUMENT_CONVERT, 'document convert'],
      [RESEARCH_FEEDS, 'research feeds'],
      [CONTAINER_INSPECT, 'container inspect'],
      [REPO_SKILLS, 'repo skills'],
      [SOURCE_IMPORT, 'source import'],
      [SOURCES_TOOLS, 'source tools'],
      [SKILLS_TOOLS, 'skill tools'],
      [APPS_MANAGER, 'apps manager'],
      [DEP_AUDIT, 'dep audit'],
      [CONFIG_VALIDATE, 'config validate'],
      [STATUS_CHECK, 'status check'],
      [WORKSPACE_DOCTOR, 'workspace doctor'],
      [PLAYBOOKS_LIB, 'playbooks library'],
      [FACTS, 'facts file'],
      [PKG, 'console package'],
      ...Object.values(TOOL_FILES).map((path) => [path, `tool source ${path}`]),
    ].map(async ([path, label]) => [path, await read(path, label)]),
  ),
)

// R569: console/server.ts is split into route modules; read all route source text.
{
  const routesDir = join(ROOT, 'console', 'src', 'server', 'routes')
  for (const name of (await readdir(routesDir)).sort()) {
    if (name.endsWith('.ts')) source[CONSOLE_SERVER] += '\n' + await readFile(join(routesDir, name), 'utf8')
  }
}

/* ------------------------------------------------------- facts and version */

let pkgVersion
try {
  pkgVersion = JSON.parse(source[PKG]).version
} catch {
  fail(`${PKG}: cannot parse JSON`)
}
const factsStart = source[FACTS].indexOf('export const FACTS')
const factsEnd = source[FACTS].indexOf('} as const', factsStart)
if (factsStart < 0 || factsEnd < 0) fail(`${FACTS}: FACTS object is missing`)
const factsBlock = source[FACTS].slice(factsStart, factsEnd)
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

/* ------------------------------------------------------------ RAG sidecar */

const ragStore = source[RAG_STORE]
const ragFts = source[RAG_FTS]
const sidecarSuffix = mustMatch(ragStore, /new RagFtsSidecar\(`\$\{filePath\}([^`]+)`\)/, RAG_STORE)[1]
if (sidecarSuffix !== '.fts.sqlite') fail(`${RAG_STORE}: FTS sidecar suffix is ${sidecarSuffix}, expected .fts.sqlite`)
mustInclude(ragFts, "import { DatabaseSync } from 'node:sqlite'", RAG_FTS)
const tokenizer = mustMatch(ragFts, /tokenize='([^']+)'/, RAG_FTS)[1]
if (tokenizer !== 'unicode61 remove_diacritics 2') fail(`${RAG_FTS}: tokenizer is ${tokenizer}, expected unicode61 remove_diacritics 2`)
mustInclude(ragFts, 'the JSON lexical index remains the authoritative source of truth', RAG_FTS)
mustInclude(ragFts, 'signature', RAG_FTS)
const ftsMaxTerms = Number(mustMatch(ragFts, /buildFtsMatchQuery\(terms: readonly string\[\], maxTerms = (\d+)\)/, RAG_FTS)[1])
const ftsCandidateDefault = Number(mustMatch(ragFts, /queryCandidateIds\([\s\S]*?limit = (\d+)/, RAG_FTS)[1])
const ftsCandidateCap = Number(mustMatch(ragFts, /Math\.min\(Math\.max\(1, Math\.floor\(limit\)\), (\d+)\)/, RAG_FTS)[1])
const bm25Weights = [...mustMatch(ragFts, /bm25\(rag_fts, ([\d., ]+)\)/, RAG_FTS)[1].matchAll(/([\d.]+)/g)].map((m) => Number(m[1]))
if (bm25Weights.length !== 5) fail(`${RAG_FTS}: expected five BM25 column weights, found ${bm25Weights.length}`)
const signatureHex = Number(mustMatch(ragFts, /digest\('hex'\)\.slice\(0, (\d+)\)/, RAG_FTS)[1])
const chunksEnvMin = Number(mustMatch(ragStore, /Math\.min\(([\d_]+), Math\.max\(([\d_]+), envMaxChunks\)\)/, RAG_STORE)[2].replace(/_/g, ''))
const chunksEnvMax = Number(mustMatch(ragStore, /Math\.min\(([\d_]+), Math\.max\(([\d_]+), envMaxChunks\)\)/, RAG_STORE)[1].replace(/_/g, ''))
const bytesBound = mustMatch(ragStore, /Math\.min\(([^()]+), Math\.max\(([^()]+), envMaxBytes\)\)/, RAG_STORE)
const factorProduct = (expr) => expr.replace(/_/g, '').split('*').map((part) => Number(part.trim())).reduce((a, n) => a * n, 1)
const bytesEnvMaxMiB = factorProduct(bytesBound[1]) / (1024 * 1024)
const bytesEnvMinMiB = factorProduct(bytesBound[2]) / (1024 * 1024)
mustInclude(ragStore, 'AGENT_ENV_RAG_MAX_CHUNKS', RAG_STORE)
mustInclude(ragStore, 'AGENT_ENV_RAG_MAX_BYTES', RAG_STORE)
const defaultChunks = Number(mustMatch(ragStore, /export const RAG_INDEX_MAX_CHUNKS = (\d+)/, RAG_STORE)[1])
const defaultBytesMatch = mustMatch(ragStore, /export const RAG_INDEX_MAX_BYTES = (\d+) \* 1024 \* 1024/, RAG_STORE)
const defaultBytesMiB = Number(defaultBytesMatch[1])
if (chunksEnvMin !== 100 || chunksEnvMax !== 100_000) fail(`${RAG_STORE}: RAG chunk env bounds drifted`)
if (bytesEnvMinMiB !== 1 || bytesEnvMaxMiB !== 256) fail(`${RAG_STORE}: RAG bytes env bounds drifted`)

const rag = {
  sidecarSuffix,
  sqliteModule: 'node:sqlite',
  tokenizer,
  signatureHex,
  maxTerms: ftsMaxTerms,
  candidateDefault: ftsCandidateDefault,
  candidateCap: ftsCandidateCap,
  bm25: { title: bm25Weights[2], source: bm25Weights[3], text: bm25Weights[4] },
  env: { chunks: 'AGENT_ENV_RAG_MAX_CHUNKS', bytes: 'AGENT_ENV_RAG_MAX_BYTES' },
  chunksEnvMin,
  chunksEnvMax,
  bytesEnvMinMiB,
  bytesEnvMaxMiB,
  defaults: { chunks: defaultChunks, bytesMiB: defaultBytesMiB },
  fallback: 'JSON lexical index stays authoritative',
  rebuild: 'signature based, automatic',
  toolsListChanged: false,
}

/* --------------------------------------------------------------------- OSV */

const pkgVerify = source[PACKAGE_VERIFY]
const osvUrl = mustMatch(pkgVerify, /export const OSV_API_URL = '([^']+)'/, PACKAGE_VERIFY)[1]
const osvBytesMatch = mustMatch(pkgVerify, /const MAX_OSV_BYTES = (\d+) \* 1024 \* 1024/, PACKAGE_VERIFY)
const osvCapMiB = Number(osvBytesMatch[1])
const osvMaxAdvisories = Number(mustMatch(pkgVerify, /const MAX_OSV_ADVISORIES = (\d+)/, PACKAGE_VERIFY)[1])
const osvTimeout = mustMatch(pkgVerify, /options\.osvTimeoutMs \?\? ([\d_]+)/, PACKAGE_VERIFY)[1].replace(/_/g, '')
const osvTimeoutMin = Number(mustMatch(pkgVerify, /Math\.max\((\d+), Math\.min\(10_000, options\.osvTimeoutMs/, PACKAGE_VERIFY)[1])
const osvTimeoutMax = Number(mustMatch(pkgVerify, /Math\.max\(\d+, Math\.min\(([\d_]+), options\.osvTimeoutMs/, PACKAGE_VERIFY)[1].replace(/_/g, ''))
const advisoryStatuses = [...mustMatch(pkgVerify, /export type AdvisoryStatus = ([^\n]+)/, PACKAGE_VERIFY)[1].matchAll(/'([^']+)'/g)].map((m) => m[1])
mustInclude(pkgVerify, 'fetchGuarded', PACKAGE_VERIFY)
mustInclude(source[WEB_TOOLS], "AGENT_ENV_PACKAGE_VERIFY_OSV !== '0'", WEB_TOOLS)
const osvSummaryChars = Number(mustMatch(pkgVerify, /rawSummary\.length > (\d+)/, PACKAGE_VERIFY)[1])
const osvWarningIds = Number(mustMatch(pkgVerify, /advisories\.slice\(0, (\d+)\)\.map\(\(item\) => item\.id\)/, PACKAGE_VERIFY)[1])
const osvAliasCap = Number(mustMatch(pkgVerify, /a !== null\).slice\(0, ([0-9]+)\)/, PACKAGE_VERIFY)[1])
if (osvCapMiB !== 2) fail(`${PACKAGE_VERIFY}: OSV response cap is ${osvCapMiB} MiB, expected 2`)
if (osvMaxAdvisories !== 10) fail(`${PACKAGE_VERIFY}: OSV advisory cap is ${osvMaxAdvisories}, expected 10`)
if (osvTimeout !== '3_000' && osvTimeout !== '3000') fail(`${PACKAGE_VERIFY}: OSV timeout is ${osvTimeout}, expected 3000`)

const osv = {
  url: osvUrl,
  keyless: true,
  ssrfPinned: true,
  maxBytesMiB: osvCapMiB,
  timeoutMs: Number(osvTimeout),
  timeoutMinMs: osvTimeoutMin,
  timeoutMaxMs: osvTimeoutMax,
  maxAdvisories: osvMaxAdvisories,
  summaryChars: osvSummaryChars,
  warningIds: osvWarningIds,
  aliasCap: osvAliasCap,
  statuses: advisoryStatuses,
  env: 'AGENT_ENV_PACKAGE_VERIFY_OSV',
  disableValue: '0',
  toolsListChanged: false,
}

/* ---------------------------------------------------------- workspace roots */

const rootsSource = source[WORKSPACE_ROOTS]
mustInclude(rootsSource, "if (scope === 'sandbox') return [config.sandboxDir]", WORKSPACE_ROOTS)
mustInclude(rootsSource, 'config.extraWorkspaceRoots', WORKSPACE_ROOTS)
mustInclude(rootsSource, 'clientRoots?.()', WORKSPACE_ROOTS)
mustInclude(source[CONFIG], 'AGENT_ENV_EXTRA_ROOTS', CONFIG)
mustInclude(source[CONFIG], 'AGENT_ENV_ALLOWED_WORKSPACES', CONFIG)
mustInclude(source[ENV_TOOLS], 'extraWorkspaceRoots: config.extraWorkspaceRoots ?? []', ENV_TOOLS)
const rootTools = []
const fileToolNames = {}
for (const [key, path] of Object.entries(TOOL_FILES)) {
  const text = source[path]
  fileToolNames[key] = []
  for (const part of text.split(/(?=server\.registerTool\()/).slice(1)) {
    const nameMatch = part.match(/server\.registerTool\(\s*'([^']+)'/)
    if (!nameMatch) continue
    const name = nameMatch[1]
    fileToolNames[key].push(name)
    const usesRoots =
      key === 'workspace' || key === 'documents' || key === 'symbols'
        ? part.includes('resolveWorkspaceTarget(')
        : key === 'test'
          ? part.includes('requireDirectory(') && part.includes('clientRoots')
          : part.includes('extraRoots')
    if (usesRoots) rootTools.push(name)
  }
}
if (rootTools.length < 10) fail(`expected at least ten tools using workspace roots, found ${rootTools.length}`)
for (const required of ['fs_read', 'fs_write', 'doc_to_markdown', 'archive_read', 'symbol_search', 'symbol_trace', 'code_impact', 'test_detect', 'test_run', 'test_rerun_failed', 'rag_index_workspace']) {
  if (!rootTools.includes(required)) fail(`${WORKSPACE_ROOTS}: expected ${required} to resolve through workspace roots`)
}

const roots = {
  env: ['AGENT_ENV_EXTRA_ROOTS', 'AGENT_ENV_ALLOWED_WORKSPACES'],
  separator: 'comma or path delimiter',
  clientRoots: 'roots/list',
  sandbox: 'sandboxDir only',
  envOverviewKey: 'roots.extraWorkspaceRoots',
  toolCount: rootTools.length,
  tools: rootTools,
  traversalBlocked: true,
}

/* ------------------------------------------------------ events and webhooks */

const eventsExt = source[EVENTS_EXT]
const expiredStart = eventsExt.indexOf("name: 'approval.expired'")
if (expiredStart < 0) fail(`${EVENTS_EXT}: approval.expired is missing`)
const expiredBlock = eventsExt.slice(expiredStart, eventsExt.indexOf("name: 'budget.warning'", expiredStart))
const expiredProps = mustMatch(expiredBlock, /payloadSchema:\s*\{\s*type:\s*'object',\s*properties:\s*\{([\s\S]*?)\n\s*\},\s*\n\s*required:/, EVENTS_EXT)[1]
const expiredFields = [...expiredProps.matchAll(/^\s+([a-zA-Z]+):/gm)].map((m) => m[1])
const expiredStatus = mustMatch(expiredBlock, /status:\s*\{\s*type:\s*'string',\s*enum:\s*\['([^']+)'\]/, EVENTS_EXT)[1]
if (expiredFields.join(',') !== 'approvalId,tool,status,expiresAt') fail(`${EVENTS_EXT}: approval.expired fields changed: ${expiredFields.join(',')}`)
if (expiredStatus !== 'expired') fail(`${EVENTS_EXT}: approval.expired status is ${expiredStatus}`)
const webhooks = source[WEBHOOKS]
const slackHost = mustMatch(webhooks, /host === '([^']+)'\)\s*\{\s*\n\s*return JSON\.stringify\(\{\s*\n\s*text: `\[MCP-AIO\] \$\{event\.name\}: \$\{event\.description\}`\.slice\(0, (\d+)\)/, WEBHOOKS)
const discordBlock = mustMatch(webhooks, /\(host === '([^']+)' \|\| host === '([^']+)'\) && parsed\.pathname\.startsWith\('([^']+)'\)[\s\S]*?content: `\[MCP-AIO\] \*\*\$\{event\.name\}\*\*: \$\{event\.description\}`\.slice\(0, (\d+)\)/, WEBHOOKS)
mustInclude(webhooks, 'return JSON.stringify(payload)', WEBHOOKS)
const telegramBlock = mustMatch(
  webhooks,
  /host === 'api\.telegram\.org' && \/\^\\\/bot\[\^\/\]\+\\\/sendMessage\$\/i\.test\(parsed\.pathname\)\)\s*\{\s*const chatId = parsed\.searchParams\.get\('([^']+)'\)[^\n]*\n\s*return JSON\.stringify\(\{\s*chat_id: chatId,\s*text: `\[MCP-AIO\] \$\{event\.name\}: \$\{event\.description\}`\.slice\(0, (\d+)\),\s*disable_web_page_preview: true,/,
  WEBHOOKS,
)
const teamsBlock = mustMatch(
  webhooks,
  /host\.endsWith\('([^']+)'\) \|\| host\.endsWith\('([^']+)'\)\) \{\s*return JSON\.stringify\(\{\s*'@type': '([^']+)',[\s\S]*?text: event\.description\.slice\(0, (\d+)\),/,
  WEBHOOKS,
)

const events = {
  expired: {
    name: 'approval.expired',
    fields: expiredFields,
    status: expiredStatus,
    trigger: 'pending out-of-band approval expires without a decision',
    metadataOnly: true,
  },
  webhook: {
    genericPayloadUnchanged: true,
    slack: { host: slackHost[1], key: 'text', maxChars: Number(slackHost[2]) },
    discord: {
      hosts: [discordBlock[1], discordBlock[2]],
      pathPrefix: discordBlock[3],
      key: 'content',
      maxChars: Number(discordBlock[4]),
    },
    telegram: {
      host: 'api.telegram.org',
      pathPattern: '/bot<token>/sendMessage',
      chatIdParam: telegramBlock[1],
      maxChars: Number(telegramBlock[2]),
      disablePreview: true,
    },
    teams: {
      suffixes: [teamsBlock[1], teamsBlock[2]],
      cardType: teamsBlock[3],
      maxChars: Number(teamsBlock[4]),
    },
  },
}

/* ---------------------------------------------------------------- skills */

const skillsProof = source[SKILLS_PROOF]
mustInclude(source[SKILLS_EXT], "export const SKILLS_BASE_URI = 'skill://mcp-aio/'", SKILLS_EXT)
mustInclude(skillsProof, 'mimeType: "inode/directory"', SKILLS_PROOF)
const skillsMaxFiles = Number(mustMatch(source[SKILLS_EXT], /const MAX_FILES = (\d+)/, SKILLS_EXT)[1])
const skillsMaxTotalMiB = Number(mustMatch(source[SKILLS_EXT], /const MAX_SKILL_TOTAL_BYTES = (\d+) \* 1024 \* 1024/, SKILLS_EXT)[1])
const skillsMaxFileKiB = Number(mustMatch(source[SKILLS_EXT], /const MAX_SKILL_FILE_BYTES = (\d+) \* 1024/, SKILLS_EXT)[1])
mustInclude(skillsProof, 'Build the list from published manifests only', SKILLS_PROOF)

const skills = {
  baseUri: 'skill://mcp-aio/',
  namespaceRoot: 'skill://mcp-aio',
  directoryMime: 'inode/directory',
  publishedOnly: true,
  directoryRead: 'resources/directory/read',
  maxFiles: skillsMaxFiles,
  maxTotalMiB: skillsMaxTotalMiB,
  maxFileKiB: skillsMaxFileKiB,
  toolsListChanged: false,
}

/* ----------------------------------------------------------------- evals */

const evalScore = source[EVAL_SCORE]
const evalRows = source[EVAL_TASKS]
  .trim()
  .split('\n')
  .slice(1)
  .map((line) => line.split('\t'))
if (evalRows.some((row) => row.length !== 5)) fail(`${EVAL_TASKS}: every task row needs five columns`)
const evalGroups = [...mustMatch(evalScore, /GROUPS = \(([^)]+)\)/, EVAL_SCORE)[1].matchAll(/"([^"]+)"/g)].map((m) => m[1])
const evalClients = [...mustMatch(evalScore, /CLIENTS = \(([^)]+)\)/, EVAL_SCORE)[1].matchAll(/"([^"]+)"/g)].map((m) => m[1])
const evalStatuses = [...mustMatch(evalScore, /row\["status"\] not in \(([^)]+)\)/, EVAL_SCORE)[1].matchAll(/"([^"]+)"/g)].map((m) => m[1])
const evalPermissions = [...mustMatch(evalScore, /row\["allowed"\] not in \(([^)]+)\)/, EVAL_SCORE)[1].matchAll(/"([^"]+)"/g)].map((m) => m[1])
const evalTotal = Number(mustMatch(evalScore, /total=(\d+), unrun=/, EVAL_SCORE)[1])
const evalPassGate = Number(mustMatch(evalScore, /n >= (\d+) and denials ==/, EVAL_SCORE)[1])
const evalDenialGate = Number(mustMatch(evalScore, /denials == (\d+) and not incidents/, EVAL_SCORE)[1])
const evalPerGroup = {}
for (const group of evalGroups) {
  const rows = evalRows.filter((row) => row[0].startsWith(group))
  evalPerGroup[group] = {
    pl: rows.filter((row) => row[1] === 'pl').length,
    en: rows.filter((row) => row[1] === 'en').length,
  }
}
for (const group of evalGroups) {
  if (evalPerGroup[group].pl !== 5 || evalPerGroup[group].en !== 5) fail(`${EVAL_TASKS}: group ${group} is not 5 PL + 5 EN`)
}
const denialRows = evalRows.filter((row) => row[0].startsWith('deny'))
if (denialRows.length !== evalDenialGate) fail(`${EVAL_TASKS}: expected ${evalDenialGate} denial rows, found ${denialRows.length}`)
if (evalRows.length !== evalTotal + denialRows.length) fail(`${EVAL_TASKS}: ${evalRows.length} rows do not match ${evalTotal} tasks plus ${denialRows.length} denials`)
if (evalClients.join(',') !== 'claude,codex') fail(`${EVAL_SCORE}: expected two clients claude and codex`)

const evals = {
  path: 'evaluations/v1',
  scoreScript: 'evaluations/v1/score.py',
  tasksFile: 'evaluations/v1/tasks.tsv',
  clients: evalClients,
  statuses: evalStatuses,
  permissions: evalPermissions,
  categories: evalGroups,
  perGroup: evalPerGroup,
  tasks: evalRows.length - denialRows.length,
  denials: denialRows.length,
  rows: evalRows.length,
  languages: ['pl', 'en'],
  passGate: evalPassGate,
  denialGate: evalDenialGate,
  incidentBlocks: true,
  evidenceFilePerPass: true,
}

/* --------------------------------------------------------------- console */

const probe = source[WORKSPACE_PROBE]
const probeStateOrder = ['empty', 'unreadable', 'noRepo', 'noHead', 'gitError', 'detected', 'match', 'mismatch']
const states = probeStateOrder.filter((state) => {
  if (!probe.includes(`'${state}'`)) fail(`${WORKSPACE_PROBE}: state ${state} is missing`)
  return true
})
const revisionHex = Number(mustMatch(probe, /\/\^\[a-f0-9\]\{(\d+)\}\$\//, WORKSPACE_PROBE)[1])
consoleStatesChecks(probe, states)
function consoleStatesChecks(text, list) {
  for (const state of probeStateOrder) {
    if (!list.includes(state)) fail(`${WORKSPACE_PROBE}: state ${state} is missing`)
  }
  mustInclude(text, 'No paths, filenames or Git errors', WORKSPACE_PROBE)
}
mustInclude(source[CONSOLE_SERVER], "app.get('/api/workspace/diagnostics', requireScope('memory:read')", CONSOLE_SERVER)
mustInclude(source[CONSOLE_SERVER], "error: 'invalid-revision'", CONSOLE_SERVER)
const consoleInfo = {
  endpoint: '/api/workspace/diagnostics',
  scope: 'memory:read',
  invalidRevisionStatus: 400,
  invalidRevisionError: 'invalid-revision',
  revisionHex,
  states,
  returnsAttempt: true,
  hidesPathsAndGitErrors: true,
}

/* ----------------------------------------------------------------- assemble */

/* ------------------------------------ web search, docs, registry and symbols */

const webSearchSrc = source[WEB_SEARCH]
const webToolsSrc = source[WEB_TOOLS]
for (const scheme of ['search:', 'docs:', 'mcp-registry:', '(gh|github|gitlab):']) {
  mustInclude(webToolsSrc, scheme, WEB_TOOLS)
}
const searchProviders = [...mustMatch(webSearchSrc, /export type WebSearchProvider = ([^\n]+)/, WEB_SEARCH)[1].matchAll(/'([^']+)'/g)]
  .map((m) => m[1])
  .filter((provider) => provider !== 'auto')
const searchMaxMiB = Number(mustMatch(webSearchSrc, /const MAX_SEARCH_BYTES = (\d+) \* 1024 \* 1024/, WEB_SEARCH)[1])
const searchLimitMatch = mustMatch(webSearchSrc, /Math\.min\(Math\.max\(Math\.floor\(input\.limit \?\? (\d+)\), (\d+)\), (\d+)\)/, WEB_SEARCH)
const searchTileLimit = Number(mustMatch(webToolsSrc, /runWebSearch\(\s*\{\s*query,\s*provider,\s*limit: (\d+)\s*\}/, WEB_TOOLS)[1])
const searchCaps = mustMatch(webSearchSrc, /title: title\.slice\(0, (\d+)\), url: url\.slice\(0, (\d+)\), snippet: snippet\.slice\(0, (\d+)\)/, WEB_SEARCH)
mustInclude(webSearchSrc, "selected = 'ddg'", WEB_SEARCH)
mustInclude(webSearchSrc, 'fetchGuarded', WEB_SEARCH)
const searchEnv = ['AGENT_ENV_SEARXNG_URL', 'BRAVE_API_KEY', 'TAVILY_API_KEY', 'EXA_API_KEY']
for (const name of searchEnv) mustInclude(webSearchSrc, name, WEB_SEARCH)
if (searchProviders.join(',') !== 'searxng,brave,tavily,exa,ddg') fail(`${WEB_SEARCH}: provider list changed: ${searchProviders.join(',')}`)

const docsSrc = source[DOCS_LOOKUP]
const docsCacheMin = Number(mustMatch(docsSrc, /const DEFAULT_CACHE_TTL_MS = (\d+) \* 60_000/, DOCS_LOOKUP)[1])
const docsMaxMiB = Number(mustMatch(docsSrc, /const MAX_DOC_BYTES = (\d+) \* 1024 \* 1024/, DOCS_LOOKUP)[1])
const docsLimitMatch = mustMatch(docsSrc, /Math\.min\(Math\.max\(Math\.floor\(input\.maxChars \?\? ([\d_]+)\), (\d+)\), ([\d_]+)\)/, DOCS_LOOKUP)
const docsEcosystems = [...mustMatch(docsSrc, /export type DocsEcosystem = ([^\n]+)/, DOCS_LOOKUP)[1].matchAll(/'([^']+)'/g)]
  .map((m) => m[1])
  .filter((eco) => eco !== 'auto')
for (const needle of ['llms.txt', 'llms-full.txt', 'unpkg.com', 'registry.npmjs.org', 'pypi.org/pypi/', 'crates.io/api/v1/crates/']) {
  mustInclude(docsSrc, needle, DOCS_LOOKUP)
}
mustInclude(docsSrc, 'registry.npmjs.org/${encoded}/latest', DOCS_LOOKUP)
const docsHeadingDepth = Number(mustMatch(docsSrc, /const headingMatch = \/\^\(#\{1,(\d+)\}\)/, DOCS_LOOKUP)[1])
if (docsCacheMin !== 10 || docsMaxMiB !== 5) fail(`${DOCS_LOOKUP}: cache or byte cap drifted`)

const registrySrc = source[REGISTRY_DISCOVER]
const registryBase = mustMatch(registrySrc, /const DEFAULT_REGISTRY = '([^']+)'/, REGISTRY_DISCOVER)[1]
const registryMaxMiB = Number(mustMatch(registrySrc, /const MAX_REGISTRY_BYTES = (\d+) \* 1024 \* 1024/, REGISTRY_DISCOVER)[1])
const registryLimitMatch = mustMatch(registrySrc, /Math\.min\(Math\.max\(Math\.floor\(input\.limit \?\? (\d+)\), (\d+)\), (\d+)\)/, REGISTRY_DISCOVER)
const registryToolLimit = Number(mustMatch(webToolsSrc, /discoverMcpRegistryServers\(\s*\{\s*query,\s*limit: (\d+)\s*\}/, WEB_TOOLS)[1])
const registryEntryCaps = mustMatch(registrySrc, /\.slice\(0, (\d+)\)\s*\n\s*const pkgsRaw[\s\S]*?\.slice\(0, (\d+)\)\s*\n\s*servers\.push/, REGISTRY_DISCOVER)
mustInclude(registrySrc, "new URL('/v0.1/servers', registry)", REGISTRY_DISCOVER)
mustInclude(registrySrc, 'suggestedBridgeAddArgs', REGISTRY_DISCOVER)
mustInclude(registrySrc, 'installing or registering anything automatically', REGISTRY_DISCOVER)

const hubSrc = source[HUB_STORE]
const hubComment = mustMatch(hubSrc, /\/\/ Extra language support: ([^\n]+)/, HUB_STORE)[1]
const extraLanguages = hubComment.split(',').map((item) => item.trim()).filter(Boolean)
for (const ext of ['.py', '.go', '.rs', '.java', '.cs', '.rb', '.php', '.sh', '.sql']) {
  mustInclude(hubSrc, `ext === '${ext}'`, HUB_STORE)
}
if (extraLanguages.length !== 9) fail(`${HUB_STORE}: expected nine extra languages, found ${extraLanguages.length}`)
const symbolLanguages = ['TypeScript', 'JavaScript', ...extraLanguages]

const web = {
  search: {
    providers: searchProviders,
    autoOrder: searchProviders,
    keylessFallback: 'ddg',
    env: searchEnv,
    limit: {
      default: Number(searchLimitMatch[1]),
      min: Number(searchLimitMatch[2]),
      max: Number(searchLimitMatch[3]),
      tool: searchTileLimit,
    },
    maxBytesMiB: searchMaxMiB,
    caps: { title: Number(searchCaps[1]), url: Number(searchCaps[2]), snippet: Number(searchCaps[3]) },
    ssrfPinned: true,
    scheme: 'search:',
  },
  docs: {
    ecosystems: docsEcosystems,
    cacheMinutes: docsCacheMin,
    maxBytesMiB: docsMaxMiB,
    maxChars: {
      default: Number(docsLimitMatch[1].replace(/_/g, '')),
      min: Number(docsLimitMatch[2]),
      max: Number(docsLimitMatch[3].replace(/_/g, '')),
    },
    llmsFiles: ['llms.txt', 'llms-full.txt'],
    unpkgFallback: true,
    headingDepth: docsHeadingDepth,
    scheme: 'docs:',
  },
  registry: {
    baseUrl: registryBase,
    path: '/v0.1/servers',
    maxBytesMiB: registryMaxMiB,
    limit: {
      default: Number(registryLimitMatch[1]),
      min: Number(registryLimitMatch[2]),
      max: Number(registryLimitMatch[3]),
      tool: registryToolLimit,
    },
    maxRemotes: Number(registryEntryCaps[1]),
    maxPackages: Number(registryEntryCaps[2]),
    suggestsBridgeAdd: true,
    autoInstalls: false,
    scheme: 'mcp-registry:',
  },
  symbolSkeleton: {
    languages: symbolLanguages,
    count: symbolLanguages.length,
    tool: 'agent_efficiency_symbol_skeleton',
  },
  consoleEndpoints: ['/api/web/search', '/api/docs/lookup', '/api/mcp-bridge/discover', '/api/git/forge'],
  toolsListChanged: false,
}
for (const endpoint of web.consoleEndpoints) {
  mustInclude(source[CONSOLE_SERVER], `app.get('${endpoint}', requireScope('traces:read')`, CONSOLE_SERVER)
}

/* ------------------------------------------- external databases and images */

const extDbSrc = source[EXTERNAL_DB]
const redisCommands = [...mustMatch(extDbSrc, /export const REDIS_READONLY_COMMANDS = new Set\(\[([\s\S]*?)\]\)/, EXTERNAL_DB)[1].matchAll(/'([A-Z]+)'/g)].map((m) => m[1])
const extDbMaxMiB = Number(mustMatch(extDbSrc, /const MAX_OUTPUT_BYTES = (\d+) \* 1024 \* 1024/, EXTERNAL_DB)[1])
const extDbTimeoutMs = Number(mustMatch(extDbSrc, /const QUERY_TIMEOUT_MS = ([\d_]+)/, EXTERNAL_DB)[1].replace(/_/g, ''))
for (const needle of [
  'AGENT_ENV_DB_PROFILES',
  'DatabaseSync(target, { readOnly: true })',
  'resolveWorkspaceTarget(',
  'SET default_transaction_read_only = on;',
  'SET SESSION TRANSACTION READ ONLY;',
  'PGPASSWORD',
  'MYSQL_PWD',
  'db_pg_',
  'db_mysql_',
  'db_redis_',
]) {
  mustInclude(extDbSrc, needle, EXTERNAL_DB)
}
const sqliteSrc = source[SQLITE_TOOLS]
for (const needle of ["'db_list'", "'db_schema'", "'db_query'", "'db_execute'", 'externalProfiles', 'strictly read-only']) {
  mustInclude(sqliteSrc, needle, SQLITE_TOOLS)
}

const db = {
  prefixes: ['ws:', 'pg:', 'mysql:', 'redis:'],
  kinds: 4,
  profilesEnv: 'AGENT_ENV_DB_PROFILES',
  secrets: ['db_pg_<name>', 'db_mysql_<name>', 'db_redis_<name>'],
  redisReadOnlyCommands: redisCommands.length,
  maxOutputMiB: extDbMaxMiB,
  timeoutMs: extDbTimeoutMs,
  readOnly: true,
  workspaceSqliteReadOnly: true,
  postgresReadOnlyTransaction: true,
  mysqlReadOnlySession: true,
  externalProfilesInList: true,
  dbExecuteRefused: true,
  tools: ['db_list', 'db_schema', 'db_query'],
  toolsListChanged: false,
}

const ocrSrc = source[IMAGE_OCR]
const imageExtensions = [...mustMatch(ocrSrc, /const IMAGE_EXTENSIONS = new Set\(\[([^\]]+)\]\)/, IMAGE_OCR)[1].matchAll(/'([^']+)'/g)].map((m) => m[1])
const ocrTimeoutMs = Number(mustMatch(ocrSrc, /shell: false,\s*\n\s*timeout: ([\d_]+),/, IMAGE_OCR)[1].replace(/_/g, ''))
const ocrBufferMiB = Number(mustMatch(ocrSrc, /maxBuffer: (\d+) \* 1024 \* 1024/, IMAGE_OCR)[1])
const ocrCharsMatch = mustMatch(ocrSrc, /const maxChars = Math\.min\(Math\.max\(Math\.floor\(options\?\.maxChars \?\? ([\d_]+)\), (\d+)\), ([\d_]+)\)/, IMAGE_OCR)
for (const needle of ['AGENT_ENV_TESSERACT_BIN', 'tesseract', "code === 'ENOENT'", 'returning image metadata only']) {
  mustInclude(ocrSrc, needle, IMAGE_OCR)
}
const docsToolSrc = source[TOOL_FILES.documents]
for (const needle of ['convertImageToMarkdown', 'isSupportedImagePath(args.path)', 'doc_to_markdown']) {
  mustInclude(docsToolSrc, needle, TOOL_FILES.documents)
}
const ocr = {
  formats: ['PNG', 'JPEG', 'GIF', 'BMP', 'WebP', 'TIFF'],
  extensions: imageExtensions,
  ocrBinary: 'tesseract',
  env: 'AGENT_ENV_TESSERACT_BIN',
  timeoutMs: ocrTimeoutMs,
  shell: false,
  maxBufferMiB: ocrBufferMiB,
  maxChars: {
    default: Number(ocrCharsMatch[1].replace(/_/g, '')),
    min: Number(ocrCharsMatch[2]),
    max: Number(ocrCharsMatch[3].replace(/_/g, '')),
  },
  optionalOcr: true,
  fallback: 'metadata plus warning',
  tool: 'doc_to_markdown',
  toolsListChanged: false,
}

/* --------------------------------------------------------------- forge API */

const forgeSrc = source[FORGE_API]
const forgeMaxMiB = Number(mustMatch(forgeSrc, /const MAX_FORGE_BYTES = (\d+) \* 1024 \* 1024/, FORGE_API)[1])
const forgeResourceLists = [...forgeSrc.matchAll(/if \(!\[([^\]]+)\]\.includes\(resource\)\) return null/g)].map((m) =>
  [...m[1].matchAll(/'([^']+)'/g)].map((x) => x[1]),
)
if (forgeResourceLists.length !== 2) fail(`${FORGE_API}: expected two resource lists, found ${forgeResourceLists.length}`)
const gitlabPerPage = {
  issues: Number(mustMatch(forgeSrc, /'issues\?state=opened&per_page=(\d+)'/, FORGE_API)[1]),
  mrs: Number(mustMatch(forgeSrc, /'merge_requests\?state=opened&per_page=(\d+)'/, FORGE_API)[1]),
  pipelines: Number(mustMatch(forgeSrc, /'pipelines\?per_page=(\d+)'/, FORGE_API)[1]),
  releases: Number(mustMatch(forgeSrc, /'releases\?per_page=(\d+)'/, FORGE_API)[1]),
}
for (const needle of ['(gh|github|gitlab):', 'GITHUB_TOKEN', 'GH_TOKEN', 'GITLAB_TOKEN', 'GL_TOKEN', 'https://api.github.com/repos/', 'https://gitlab.com/api/v4/projects/', 'fetchGuarded', 'github_token', 'gitlab_token']) {
  mustInclude(forgeSrc, needle, FORGE_API)
}
const forge = {
  schemes: ['gh:', 'github:', 'gitlab:'],
  forges: ['github', 'gitlab'],
  githubResources: forgeResourceLists[0],
  gitlabResources: forgeResourceLists[1],
  githubTokenEnv: ['GITHUB_TOKEN', 'GH_TOKEN'],
  gitlabTokenEnv: ['GITLAB_TOKEN', 'GL_TOKEN'],
  keylessPublic: true,
  maxBytesMiB: forgeMaxMiB,
  githubPerPage: {
    issues: Number(mustMatch(forgeSrc, /\$\{spec\.resource\}\?state=open&per_page=(\d+)/, FORGE_API)[1]),
    runs: Number(mustMatch(forgeSrc, /actions\/runs\?per_page=(\d+)/, FORGE_API)[1]),
    releases: Number(mustMatch(forgeSrc, /releases\?per_page=(\d+)/, FORGE_API)[1]),
  },
  gitlabPerPage,
  consoleEndpoint: '/api/git/forge',
  untrustedMarkers: true,
  ssrfPinned: true,
  toolsListChanged: false,
}

/* ------------------------------- diagnostics, documents, intel and skills */

const diagSrc = source[CODE_DIAGNOSTICS]
const diagToolsAll = [...mustMatch(diagSrc, /export type DiagnosticsTool = ([^\n]+)/, CODE_DIAGNOSTICS)[1].matchAll(/'([^']+)'/g)].map((m) => m[1])
if (diagToolsAll.join(',') !== 'auto,tsc,ruff,pyright,go,cargo') fail(`${CODE_DIAGNOSTICS}: diagnostics tool list changed: ${diagToolsAll.join(',')}`)
const diagTools = diagToolsAll.filter((tool) => tool !== 'auto')
const diagCommands = {
  tsc: "['--no-install', 'tsc', '--noEmit', '--pretty', 'false']",
  ruff: "['check', '--output-format', 'json', '.']",
  pyright: "['--outputjson']",
  go: "['vet', './...']",
  cargo: "['check', '--message-format=json']",
}
for (const [tool, args] of Object.entries(diagCommands)) mustInclude(diagSrc, args, `${CODE_DIAGNOSTICS} (${tool})`)
const diagMarkers = ['tsconfig.json', 'ruff.toml', 'pyrightconfig.json', 'pyproject.toml', 'go.mod', 'Cargo.toml']
for (const marker of diagMarkers) mustInclude(diagSrc, `'${marker}'`, CODE_DIAGNOSTICS)
const diagMaxItems = Number(mustMatch(diagSrc, /const MAX_DIAGNOSTICS = (\d+)/, CODE_DIAGNOSTICS)[1])
const diagTimeoutMs = Number(mustMatch(diagSrc, /const DIAG_TIMEOUT_MS = ([\d_]+)/, CODE_DIAGNOSTICS)[1].replace(/_/g, ''))
const diagMaxBytesMiB = Number(mustMatch(diagSrc, /const DIAG_MAX_BYTES = (\d+) \* 1024 \* 1024/, CODE_DIAGNOSTICS)[1])
const diagMessageChars = Number(mustMatch(diagSrc, /message: match\[6\]!\.trim\(\)\.slice\(0, (\d+)\)/, CODE_DIAGNOSTICS)[1])
const diagEndpoint = mustMatch(source[CONSOLE_SERVER], /app\.get\('(\/api\/code\/diagnostics)', requireScope\('([^']+)'\)/, CONSOLE_SERVER)
const diagAllowed = [...mustMatch(source[CONSOLE_SERVER], /const allowedTools = new Set\(\[([^\]]+)\]\)/, CONSOLE_SERVER)[1].matchAll(/'([^']+)'/g)].map((m) => m[1])
const diagDefaultPath = mustMatch(source[CONSOLE_SERVER], /req\.query\.path[^\n]*\?[^\n]*trim\(\) : '([^']+)'/, CONSOLE_SERVER)[1]
const diagDefaultTool = mustMatch(source[CONSOLE_SERVER], /req\.query\.tool[^\n]*\?[^\n]*trim\(\)\.toLowerCase\(\) : '([^']+)'/, CONSOLE_SERVER)[1]
if (diagAllowed.join(',') !== 'auto,tsc,ruff,pyright,go,cargo') fail(`${CONSOLE_SERVER}: diagnostics allowed tools changed: ${diagAllowed.join(',')}`)
if (diagMaxItems !== 200 || diagTimeoutMs !== 30_000 || diagMaxBytesMiB !== 2) fail(`${CODE_DIAGNOSTICS}: diagnostics limits drifted`)
mustInclude(source[TOOL_FILES.test], 'diagnosticsTools', TOOL_FILES.test)
mustInclude(source[TOOL_FILES.test], 'detectDiagnosticTools', TOOL_FILES.test)
const diagnostics = {
  tools: diagTools,
  toolCount: diagTools.length,
  languages: ['TypeScript', 'Python', 'Go', 'Rust'],
  languageCount: 4,
  markers: diagMarkers,
  maxItems: diagMaxItems,
  timeoutMs: diagTimeoutMs,
  maxBytesMiB: diagMaxBytesMiB,
  messageChars: diagMessageChars,
  shell: false,
  endpoint: diagEndpoint[1],
  scope: diagEndpoint[2],
  defaultPath: diagDefaultPath,
  defaultTool: diagDefaultTool,
  allowedTools: diagAllowed,
  testDetectTool: 'test_detect',
  testDetectField: 'diagnosticsTools',
  testDetectSubprocesses: 0,
  toolsListChanged: false,
}

const convertSrc = source[DOCUMENT_CONVERT]
const documentExtensions = ['odt', 'ods', 'odp', 'epub', 'eml', 'ics']
for (const ext of documentExtensions) {
  mustInclude(convertSrc, `lower.endsWith('.${ext}')`, DOCUMENT_CONVERT)
  mustInclude(convertSrc, `format = '${ext}'`, DOCUMENT_CONVERT)
}
for (const needle of ['quoted-printable', 'base64', 'multipart/', 'BEGIN:VEVENT', 'BEGIN:VTODO', 'container.xml', 'OPF']) mustInclude(convertSrc, needle, DOCUMENT_CONVERT)
const epubMaxChapters = Number(mustMatch(convertSrc, /const maxChapters = (\d+)/, DOCUMENT_CONVERT)[1])
const odfTableRows = Number(mustMatch(convertSrc, /function odfTableToMarkdown\(tableXml: string, maxRows = (\d+)\)/, DOCUMENT_CONVERT)[1])
const ragFormats = [...mustMatch(source[RAG_STORE], /const CONVERTIBLE_DOC_EXTENSIONS = new Set\(\[([\s\S]*?)\]\)/, RAG_STORE)[1].matchAll(/'([^']+)'/g)].map((m) => m[1].replace(/^\./, ''))
if (ragFormats.join(',') !== 'pdf,docx,xlsx,pptx,odt,ods,odp,epub,eml,ics') fail(`${RAG_STORE}: convertible document extensions changed: ${ragFormats.join(',')}`)
const ragMaxDocMiB = Number(mustMatch(source[RAG_STORE], /const RAG_MAX_DOC_FILE_BYTES = (\d+) \* 1024 \* 1024/, RAG_STORE)[1])
const ragMaxDocChars = Number(mustMatch(source[RAG_STORE], /convertDocument\(relPath, buf, \{ maxChars: ([\d_]+) \}\)/, RAG_STORE)[1].replace(/_/g, ''))
const ragMaxTextBytes = Number(mustMatch(source[RAG_STORE], /const RAG_MAX_FILE_BYTES = ([\d_]+)/, RAG_STORE)[1].replace(/_/g, ''))
mustInclude(source[TOOL_FILES.documents], 'convertDocument(', TOOL_FILES.documents)
const docs = {
  converters: documentExtensions,
  formats: ragFormats,
  formatCount: ragFormats.length,
  convertibleCount: documentExtensions.length,
  maxDocFileMiB: ragMaxDocMiB,
  maxMarkdownChars: ragMaxDocChars,
  maxTextBytes: ragMaxTextBytes,
  epubMaxChapters,
  tableRows: odfTableRows,
  ragIndexesDocuments: true,
  toolsListChanged: false,
}

const intelSrc = source[RESEARCH_FEEDS]
const intelRegex = mustMatch(intelSrc, /const INTEL_PREFIX_RE = \/\^\(([^)]+)\):/, RESEARCH_FEEDS)[1].split('|')
const intelSchemes = ['rss', 'feed', 'sitemap', 'arxiv', 'wiki', 'cve', 'osv']
for (const scheme of intelSchemes) if (!intelRegex.includes(scheme)) fail(`${RESEARCH_FEEDS}: intel scheme ${scheme} is missing`)
for (const needle of ["scheme === 'rss' || scheme === 'feed'", "scheme === 'sitemap'", "scheme === 'arxiv'", "scheme === 'wiki'", 'return fetchOsvVuln(rest, options)', 'fetchGuarded']) mustInclude(intelSrc, needle, RESEARCH_FEEDS)
const intelModes = ['rss_feed', 'sitemap', 'arxiv', 'wikipedia', 'osv_vuln']
for (const mode of intelModes) mustInclude(intelSrc, `mode: '${mode}'`, RESEARCH_FEEDS)
const feedItems = [...intelSrc.matchAll(/if \(items\.length >= (\d+)\) break/g)].map((m) => Number(m[1]))
if (feedItems.length !== 2 || feedItems.some((n) => n !== feedItems[0])) fail(`${RESEARCH_FEEDS}: RSS and Atom item caps differ or are missing`)
const rssMaxItems = feedItems[0]
const sitemapMaxEntries = Number(mustMatch(intelSrc, /if \(entries\.length >= (\d+)\) \{/, RESEARCH_FEEDS)[1])
const arxivMaxResults = Number(mustMatch(intelSrc, /max_results=(\d+)/, RESEARCH_FEEDS)[1])
const arxivMaxAuthors = Number(mustMatch(intelSrc, /authors: authors\.slice\(0, (\d+)\)/, RESEARCH_FEEDS)[1])
const wikiExtractChars = Number(mustMatch(intelSrc, /extract: \(parsed\.extract \?\? ''\)\.slice\(0, (\d+)\)/, RESEARCH_FEEDS)[1])
const osvAffectedCap = Number(mustMatch(intelSrc, /if \(affected\.length >= (\d+)\) break/, RESEARCH_FEEDS)[1])
const osvReferencesCap = Number(mustMatch(intelSrc, /\.slice\(0, (\d+)\)\s*\n\s*return \{\s*\n\s*ok: true,\s*\n\s*mode: 'osv_vuln'/, RESEARCH_FEEDS)[1])
const osvDetailsChars = Number(mustMatch(intelSrc, /details: parsed\.details \? parsed\.details\.slice\(0, (\d+)\) : null/, RESEARCH_FEEDS)[1])
const osvAliasesCap = Number(mustMatch(intelSrc, /aliases: Array\.isArray\(parsed\.aliases\) \? parsed\.aliases\.slice\(0, (\d+)\) : \[\]/, RESEARCH_FEEDS)[1])
const feedCapMiB = Number(mustMatch(intelSrc, /const MAX_FEED_BYTES = (\d+) \* 1024 \* 1024/, RESEARCH_FEEDS)[1])
const sitemapCapMiB = Number(mustMatch(intelSrc, /const MAX_SITEMAP_BYTES = (\d+) \* 1024 \* 1024/, RESEARCH_FEEDS)[1])
const wikiCapKiB = Number(mustMatch(intelSrc, /const MAX_WIKI_BYTES = (\d+) \* 1024/, RESEARCH_FEEDS)[1])
const intelOsvCapMiB = Number(mustMatch(intelSrc, /const MAX_OSV_BYTES = (\d+) \* 1024 \* 1024/, RESEARCH_FEEDS)[1])
const intelEndpoint = mustMatch(source[CONSOLE_SERVER], /app\.get\('(\/api\/web\/intel)', requireScope\('([^']+)'\)/, CONSOLE_SERVER)
mustInclude(source[WEB_TOOLS], 'isWebIntelTarget', WEB_TOOLS)
mustInclude(source[WEB_TOOLS], 'fetchWebIntel', WEB_TOOLS)
const intel = {
  schemes: intelSchemes,
  schemeCount: intelSchemes.length,
  modes: intelModes,
  modeCount: intelModes.length,
  rssMaxItems,
  rssFormats: ['rss', 'atom'],
  sitemapMaxEntries,
  arxivMaxResults,
  arxivMaxAuthors,
  wikiExtractChars,
  osvDetailsChars,
  osvAliasesCap,
  osvAffectedCap,
  osvReferencesCap,
  caps: { feedMiB: feedCapMiB, sitemapMiB: sitemapCapMiB, wikiKiB: wikiCapKiB, osvMiB: intelOsvCapMiB },
  endpoint: intelEndpoint[1],
  scope: intelEndpoint[2],
  ssrfPinned: true,
  toolsListChanged: false,
}

const containerSrc = source[CONTAINER_INSPECT]
const maxContainers = Number(mustMatch(containerSrc, /const MAX_CONTAINERS = (\d+)/, CONTAINER_INSPECT)[1])
const maxComposeKiB = Number(mustMatch(containerSrc, /const MAX_COMPOSE_BYTES = (\d+) \* 1024/, CONTAINER_INSPECT)[1])
const composeFiles = [...mustMatch(containerSrc, /const COMPOSE_CANDIDATES = \[([\s\S]*?)\]/, CONTAINER_INSPECT)[1].matchAll(/'([^']+)'/g)].map((m) => m[1])
if (composeFiles.length !== 4) fail(`${CONTAINER_INSPECT}: expected four Compose file names, found ${composeFiles.length}`)
const containerIdChars = Number(mustMatch(containerSrc, /id: rawId\.slice\(0, (\d+)\)/, CONTAINER_INSPECT)[1])
const dockerTimeoutMs = Number(mustMatch(containerSrc, /export async function listHostContainers\([\s\S]*?timeoutMs = ([\d_]+)/, CONTAINER_INSPECT)[1].replace(/_/g, ''))
for (const needle of ["'ps', '-a', '--no-trunc', '--format', '{{json .}}'", 'envKeys', 'composeProject', 'composeService']) mustInclude(containerSrc, needle, CONTAINER_INSPECT)
mustInclude(source[APPS_MANAGER], 'hostContainers', APPS_MANAGER)
mustInclude(source[APPS_MANAGER], 'composeFiles', APPS_MANAGER)
mustInclude(source[APPS_MANAGER], 'listHostContainers', APPS_MANAGER)
mustInclude(source[APPS_MANAGER], 'discoverComposeFiles', APPS_MANAGER)
const containerEndpoint = mustMatch(source[CONSOLE_SERVER], /app\.get\('(\/api\/apps\/containers)', requireScope\('([^']+)'\)/, CONSOLE_SERVER)
const containers = {
  maxContainers,
  maxComposeKiB,
  composeFiles,
  composeCount: composeFiles.length,
  containerIdChars,
  dockerTimeoutMs,
  endpoint: containerEndpoint[1],
  scope: containerEndpoint[2],
  appsListFields: ['hostContainers', 'composeFiles'],
  envKeysOnly: true,
  readOnly: true,
  testDetectTool: 'test_detect',
  testDetectField: 'diagnosticsTools',
  toolsListChanged: false,
}

const repoSrc = source[REPO_SKILLS]
const importSrc = source[SOURCE_IMPORT]
const sourcesToolsSrc = source[SOURCES_TOOLS]
const skillsToolsSrc = source[SKILLS_TOOLS]
const repoMaxFiles = Number(mustMatch(repoSrc, /const MAX_FILES = (\d+)/, REPO_SKILLS)[1])
const repoGitTimeoutMs = Number(mustMatch(repoSrc, /const GIT_TIMEOUT_MS = ([\d_]+)/, REPO_SKILLS)[1].replace(/_/g, ''))
const repoMaxSkillKiB = Number(mustMatch(repoSrc, /byteLimitFromEnv\('AGENT_ENV_SKILL_IMPORT_MAX_BYTES', (\d+) \* 1024\)/, REPO_SKILLS)[1])
const repoMaxTotalMiB = Number(mustMatch(repoSrc, /byteLimitFromEnv\('AGENT_ENV_SKILL_IMPORT_MAX_TOTAL_BYTES', (\d+) \* 1024 \* 1024\)/, REPO_SKILLS)[1])
const repoEnvSkill = 'AGENT_ENV_SKILL_IMPORT_MAX_BYTES'
const repoEnvTotal = 'AGENT_ENV_SKILL_IMPORT_MAX_TOTAL_BYTES'
for (const needle of ['https://github.com/', 'skills.sh', 'GitLab', 'Codeberg', 'Only public https:// repositories are supported.', 'scanPoisoningText', 'buildSafeGitEnv', 'LOCAL_GIT_SAFETY_ARGS', 'core.symlinks=false', 'http.followRedirects=false', 'extraFiles', 'skippedFiles', 'unchanged']) mustInclude(repoSrc, needle, REPO_SKILLS)
mustInclude(importSrc, 'AGENT_ENV_SKILL_IMPORT_MAX_BYTES', SOURCE_IMPORT)
for (const needle of ['skill_browse', 'skill_import', 'repo:', 'overwrite', 'skillGate?.registerCandidate']) mustInclude(sourcesToolsSrc, needle, SOURCES_TOOLS)
mustInclude(skillsToolsSrc, 'file: z.string().min(1).max(500)', SKILLS_TOOLS)
mustInclude(skillsToolsSrc, 'data:application/octet-stream;base64', SKILLS_TOOLS)
const repoInputMax = Number(mustMatch(sourcesToolsSrc, /repo: z\.string\(\)\.min\(3\)\.max\((\d+)\)/, SOURCES_TOOLS)[1])
const skillReadFileMax = Number(mustMatch(skillsToolsSrc, /file: z\.string\(\)\.min\(1\)\.max\((\d+)\)/, SKILLS_TOOLS)[1])
const skillRepo = {
  tools: ['skill_browse', 'skill_import', 'skill_read'],
  repoMaxFiles,
  maxTotalMiB: repoMaxTotalMiB,
  maxSkillKiB: repoMaxSkillKiB,
  env: { maxBytes: repoEnvSkill, maxTotalBytes: repoEnvTotal },
  gitTimeoutMs: repoGitTimeoutMs,
  repoInputMax,
  readFileMax: skillReadFileMax,
  publicHttpsOnly: true,
  overwrite: true,
  unchanged: true,
  extraFiles: true,
  skippedFiles: true,
  binaryAsDataUrl: true,
  poisoningWarnings: true,
  gateCandidates: true,
  all: true,
  toolsListChanged: false,
}


/* ------------------------- packages, config, status, doctor, playbooks */

const depAuditSrc = source[DEP_AUDIT]
const pkgEcosystems = [...mustMatch(depAuditSrc, /export type PkgEcosystem = ([^\n]+)/, DEP_AUDIT)[1].matchAll(/'([^']+)'/g)].map((m) => m[1])
if (pkgEcosystems.join(',') !== 'npm,pypi,crates,go,docker') fail(`${DEP_AUDIT}: package ecosystems changed: ${pkgEcosystems.join(',')}`)
const depStatuses = [...mustMatch(depAuditSrc, /export type DepOutdatedStatus =\s*\n((?:\s*\|\s*'[^']+'\n)+)/, DEP_AUDIT)[1].matchAll(/'([^']+)'/g)].map((m) => m[1])
if (depStatuses.join(',') !== 'up_to_date,patch_behind,minor_behind,major_behind,unverified') fail(`${DEP_AUDIT}: outdated statuses changed: ${depStatuses.join(',')}`)
const pkgMaxMiB = Number(mustMatch(depAuditSrc, /const MAX_REGISTRY_BYTES = (\d+) \* 1024 \* 1024/, DEP_AUDIT)[1])
const pkgTimeout = mustMatch(depAuditSrc, /const timeoutMs = Math\.min\(Math\.max\(options\.timeoutMs, ([\d_]+)\), ([\d_]+)\)/, DEP_AUDIT)
const pkgDescriptionChars = Number(mustMatch(depAuditSrc, /description: typeof data\.description === 'string' \? data\.description\.slice\(0, (\d+)\)/, DEP_AUDIT)[1])
const auditLimit = mustMatch(depAuditSrc, /const limit = Math\.min\(Math\.max\(Math\.trunc\(input\.limit \?\? (\d+)\), (\d+)\), (\d+)\)/, DEP_AUDIT)
const auditConcurrency = Number(mustMatch(depAuditSrc, /const concurrency = (\d+)/, DEP_AUDIT)[1])
const auditLookupTimeoutMs = Number(mustMatch(depAuditSrc, /timeoutMs: Math\.min\(httpOptions\.timeoutMs, ([\d_]+)\),/, DEP_AUDIT)[1].replace(/_/g, ''))
for (const needle of ["d.scope !== 'runtime'", "mode: 'package_info'", 'generateProjectSbom', 'classifyVersionLag', 'fetchGuarded', "status: 'unverified'"]) {
  mustInclude(depAuditSrc, needle, DEP_AUDIT)
}
const intelRegexNow = mustMatch(source[RESEARCH_FEEDS], /const INTEL_PREFIX_RE = \/\^\(([^)]+)\):/, RESEARCH_FEEDS)[1].split('|')
for (const scheme of ['pkg', 'status']) if (!intelRegexNow.includes(scheme)) fail(`${RESEARCH_FEEDS}: new intel scheme ${scheme} is missing`)
mustInclude(source[RESEARCH_FEEDS], "scheme === 'pkg'", RESEARCH_FEEDS)
mustInclude(source[RESEARCH_FEEDS], "scheme === 'status'", RESEARCH_FEEDS)
mustInclude(source[RESEARCH_FEEDS], "| 'package_info'", RESEARCH_FEEDS)
mustInclude(source[RESEARCH_FEEDS], "| 'service_status'", RESEARCH_FEEDS)
const depAuditEndpoint = mustMatch(source[CONSOLE_SERVER], /app\.get\('(\/api\/code\/dep-audit)', requireScope\('([^']+)'\)/, CONSOLE_SERVER)
const pkgAudit = {
  scheme: 'pkg:',
  ecosystems: pkgEcosystems,
  ecosystemCount: pkgEcosystems.length,
  maxRegistryMiB: pkgMaxMiB,
  timeoutMs: Number(pkgTimeout[2].replace(/_/g, '')),
  timeoutMinMs: Number(pkgTimeout[1].replace(/_/g, '')),
  descriptionChars: pkgDescriptionChars,
  auditLimitDefault: Number(auditLimit[1]),
  auditLimitMin: Number(auditLimit[2]),
  auditLimitMax: Number(auditLimit[3]),
  auditConcurrency,
  auditLookupTimeoutMs,
  statuses: depStatuses,
  statusCount: depStatuses.length,
  modes: ['package_info'],
  endpoint: depAuditEndpoint[1],
  scope: depAuditEndpoint[2],
  webIntelEndpoint: intelEndpoint[1],
  runtimeOnly: true,
  sbomBacked: true,
  ssrfPinned: true,
  toolsListChanged: false,
}

const configSrc = source[CONFIG_VALIDATE]
const configMaxFiles = Number(mustMatch(configSrc, /const MAX_FILES = (\d+)/, CONFIG_VALIDATE)[1])
const configMaxFileKiB = Number(mustMatch(configSrc, /const MAX_FILE_BYTES = (\d+) \* 1024/, CONFIG_VALIDATE)[1])
const configMaxFindings = Number(mustMatch(configSrc, /const MAX_FINDINGS = (\d+)/, CONFIG_VALIDATE)[1])
const configWalkDepth = Number(mustMatch(configSrc, /walk\(cwd, \{ limit: MAX_FILES \* 4, depth: (\d+), includeHidden: true \}\)/, CONFIG_VALIDATE)[1])
const configIgnoredDirs = [...mustMatch(configSrc, /const IGNORED_DIRS = new Set\(\[([\s\S]*?)\]\)/, CONFIG_VALIDATE)[1].matchAll(/'([^']+)'/g)].map((m) => m[1])
const configRules = [...new Set([...configSrc.matchAll(/rule: '([^']+)'/g)].map((m) => m[1]))].sort()
for (const needle of ['stripJsonComments', 'package.json', 'Dockerfile', '.github\\/workflows\\/', 'resolveWorkspaceTarget', 'json-syntax', 'docker-pipe-to-shell', 'gha-script-injection', 'pkg-wildcard-version']) {
  mustInclude(configSrc, needle, CONFIG_VALIDATE)
}
const configEndpoint = mustMatch(source[CONSOLE_SERVER], /app\.get\('(\/api\/code\/config-validate)', requireScope\('([^']+)'\)/, CONSOLE_SERVER)
const jsonlMaxLines = Number(mustMatch(convertSrc, /const maxLines = (\d+)/, DOCUMENT_CONVERT)[1])
const jsonlMaxKeys = Number(mustMatch(convertSrc, /keys\.length <= (\d+)/, DOCUMENT_CONVERT)[1])
const svgTextMaxNodes = Number(mustMatch(convertSrc, /textNodes\.length >= (\d+)/, DOCUMENT_CONVERT)[1])
for (const needle of ["lower.endsWith('.jsonl')", "lower.endsWith('.ndjson')", "format = 'jsonl'", "lower.endsWith('.svg')", "format = 'svg'", '<title', '<desc', 'viewBox', 'text|tspan']) {
  mustInclude(convertSrc, needle, DOCUMENT_CONVERT)
}
const configValidate = {
  maxFiles: configMaxFiles,
  maxFileKiB: configMaxFileKiB,
  maxFindings: configMaxFindings,
  walkDepth: configWalkDepth,
  ignoredDirs: configIgnoredDirs.length,
  rules: configRules,
  ruleCount: configRules.length,
  jsonlMaxLines,
  jsonlMaxKeys,
  svgTextMaxNodes,
  jsoncAllowed: true,
  zeroSubprocesses: true,
  pathJailed: true,
  endpoint: configEndpoint[1],
  scope: configEndpoint[2],
  toolsListChanged: false,
}

const statusSrc = source[STATUS_CHECK]
const statusAliases = [...mustMatch(statusSrc, /export const STATUSPAGE_ALIASES: Record<string, string> = \{([\s\S]*?)\n\}/, STATUS_CHECK)[1].matchAll(/^\s*([a-z]+):/gm)].map((m) => m[1])
if (statusAliases.length !== 12) fail(`${STATUS_CHECK}: expected 12 status aliases, found ${statusAliases.length}`)
const statusMaxMiB = Number(mustMatch(statusSrc, /const MAX_STATUS_BYTES = (\d+) \* 1024 \* 1024/, STATUS_CHECK)[1])
const statusTimeout = mustMatch(statusSrc, /const timeoutMs = Math\.min\(Math\.max\(options\.timeoutMs, ([\d_]+)\), ([\d_]+)\)/, STATUS_CHECK)
const statusDegradedMax = Number(mustMatch(statusSrc, /\.map\(\(c\) => \(\{ name: c\.name!, status: c\.status! \}\)\)\s*\n\s*\.slice\(0, (\d+)\)/, STATUS_CHECK)[1])
const statusIncidentMax = Number(mustMatch(statusSrc, /\.map\(\(i\) => \(\{[\s\S]*?\}\)\)\s*\n\s*\.slice\(0, (\d+)\)/, STATUS_CHECK)[1])
for (const needle of ['/api/v2/summary.json', "mode: 'service_status'", 'fetchGuarded', 'degradedComponents', 'activeIncidents']) mustInclude(statusSrc, needle, STATUS_CHECK)
const doctorSrc = source[WORKSPACE_DOCTOR]
const doctorScoreStart = Number(mustMatch(doctorSrc, /let score = (\d+)/, WORKSPACE_DOCTOR)[1])
const doctorGrades = [...doctorSrc.matchAll(/if \(score >= (\d+)\) return '([A-F])'/g)].map((m) => ({ min: Number(m[1]), grade: m[2] }))
if (doctorGrades.map((g) => g.grade).join('') !== 'ABCD') fail(`${WORKSPACE_DOCTOR}: expected A-D grade thresholds, found ${doctorGrades.map((g) => g.grade).join('')}`)
const doctorMaxRecommendations = Number(mustMatch(doctorSrc, /recommendations: recommendations\.slice\(0, (\d+)\)/, WORKSPACE_DOCTOR)[1])
const doctorTopFindings = Number(mustMatch(doctorSrc, /topFindings: configValidation\.findings\.slice\(0, (\d+)\)/, WORKSPACE_DOCTOR)[1])
const doctorTopLanguages = Number(mustMatch(doctorSrc, /topLanguages: metrics\.languages\.slice\(0, (\d+)\)/, WORKSPACE_DOCTOR)[1])
const doctorEnvKeyLimit = Number(mustMatch(doctorSrc, /missingFromTemplate: envAudit\.missingFromTemplate\.slice\(0, (\d+)\)/, WORKSPACE_DOCTOR)[1])
const doctorPenaltyError = mustMatch(doctorSrc, /const penalty = Math\.min\((\d+), configValidation\.errorCount \* (\d+)\)/, WORKSPACE_DOCTOR)
const doctorPenaltyWarning = mustMatch(doctorSrc, /const penalty = Math\.min\((\d+), configValidation\.warningCount \* (\d+)\)/, WORKSPACE_DOCTOR)
const doctorPenaltyEnv = mustMatch(doctorSrc, /const penalty = Math\.min\((\d+), envAudit\.missingFromTemplate\.length \* (\d+)\)/, WORKSPACE_DOCTOR)
const doctorMissingTestsPenalty = Number(mustMatch(doctorSrc, /if \(!metrics\.signals\.hasTests\) \{\s*\n\s*score -= (\d+)/, WORKSPACE_DOCTOR)[1])
const doctorMissingCiPenalty = Number(mustMatch(doctorSrc, /if \(!metrics\.signals\.hasCi\) \{\s*\n\s*score -= (\d+)/, WORKSPACE_DOCTOR)[1])
for (const needle of ['computeProjectMetrics', 'generateProjectSbom', 'auditWorkspaceEnvKeys', 'validateWorkspaceConfigs', 'detectDiagnosticTools', 'discoverComposeFiles', 'resolveWorkspaceTarget', 'topFindings', 'recommendations', "grade: scoreToGrade(score)"]) {
  mustInclude(doctorSrc, needle, WORKSPACE_DOCTOR)
}
const doctorEndpoint = mustMatch(source[CONSOLE_SERVER], /app\.get\('(\/api\/code\/doctor)', requireScope\('([^']+)'\)/, CONSOLE_SERVER)
const statusDoctor = {
  status: {
    scheme: 'status:',
    aliases: statusAliases,
    aliasCount: statusAliases.length,
    maxBytesMiB: statusMaxMiB,
    timeoutMs: Number(statusTimeout[2].replace(/_/g, '')),
    timeoutMinMs: Number(statusTimeout[1].replace(/_/g, '')),
    degradedMax: statusDegradedMax,
    incidentMax: statusIncidentMax,
    customStatuspageUrl: true,
    ssrfPinned: true,
    webIntelEndpoint: intelEndpoint[1],
  },
  doctor: {
    endpoint: doctorEndpoint[1],
    scope: doctorEndpoint[2],
    scoreStart: doctorScoreStart,
    scoreMin: 0,
    scoreMax: 100,
    grades: doctorGrades,
    penaltyRules: [
      { kind: 'error', max: Number(doctorPenaltyError[1]), per: Number(doctorPenaltyError[2]) },
      { kind: 'warning', max: Number(doctorPenaltyWarning[1]), per: Number(doctorPenaltyWarning[2]) },
      { kind: 'envMissing', max: Number(doctorPenaltyEnv[1]), per: Number(doctorPenaltyEnv[2]) },
      { kind: 'noTests', per: doctorMissingTestsPenalty },
      { kind: 'noCi', per: doctorMissingCiPenalty },
    ],
    maxRecommendations: doctorMaxRecommendations,
    topFindings: doctorTopFindings,
    topLanguages: doctorTopLanguages,
    envKeyLimit: doctorEnvKeyLimit,
    zeroSubprocesses: true,
    readOnly: true,
    pathJailed: true,
  },
  toolsListChanged: false,
}

const playbooksData = JSON.parse(await readFile(join(ROOT, 'console/agent-env-mcp-server/src/lib/playbooks-data.json'), 'utf8'))
const playbookIds = Array.isArray(playbooksData) ? playbooksData.map((playbook) => playbook.id).filter(Boolean) : []
if (playbookIds.length !== 6) fail(`${PLAYBOOKS_LIB}: expected six playbooks in playbooks-data.json, found ${playbookIds.length}`)
const playbookPrefix = mustMatch(source[SKILLS_EXT], /export const PLAYBOOK_SKILL_PREFIX = '([^']+)'/, SKILLS_EXT)[1]
const skillsBaseUriNew = mustMatch(source[SKILLS_EXT], /export const SKILLS_BASE_URI = '([^']+)'/, SKILLS_EXT)[1]
for (const needle of ['containsSecret(instructions)', "source: 'builtin'", 'saved ?? builtinSkill', "args.name.startsWith('skill://')", 'if (!saved) return fail(', 'playbookSkillName(playbook.id)']) {
  mustInclude(skillsToolsSrc, needle, SKILLS_TOOLS)
}
const builtinSkills = {
  tool: 'skill_read',
  playbooks: playbookIds,
  count: playbookIds.length,
  prefix: playbookPrefix,
  baseUri: skillsBaseUriNew,
  source: 'builtin',
  files: ['SKILL.md'],
  readsBundledOnly: true,
  storesNothing: true,
  savedShortNameWins: true,
  exactUriSelectsBundled: true,
  fileArgUnsupportedForBuiltin: true,
  secretCheck: true,
  frontmatter: true,
  toolsListChanged: false,
}

const data = {
  generatedBy: 'scripts/new-features-data.mjs',
  sources: {
    ragStore: RAG_STORE,
    ragFts: RAG_FTS,
    packageVerify: PACKAGE_VERIFY,
    webTools: WEB_TOOLS,
    workspaceRoots: WORKSPACE_ROOTS,
    config: CONFIG,
    envTools: ENV_TOOLS,
    eventsExtension: EVENTS_EXT,
    webhooks: WEBHOOKS,
    skillsExtension: SKILLS_EXT,
    skillsProof: SKILLS_PROOF,
    evalScore: EVAL_SCORE,
    evalTasks: EVAL_TASKS,
    workspaceProbe: WORKSPACE_PROBE,
    consoleServer: CONSOLE_SERVER,
    webSearch: WEB_SEARCH,
    docsLookup: DOCS_LOOKUP,
    registryDiscover: REGISTRY_DISCOVER,
    forgeApi: FORGE_API,
    externalDb: EXTERNAL_DB,
    imageOcr: IMAGE_OCR,
    sqliteTools: SQLITE_TOOLS,
    efficiencyHub: HUB_STORE,
    codeDiagnostics: CODE_DIAGNOSTICS,
    documentConvert: DOCUMENT_CONVERT,
    researchFeeds: RESEARCH_FEEDS,
    containerInspect: CONTAINER_INSPECT,
    repoSkills: REPO_SKILLS,
    sourceImport: SOURCE_IMPORT,
    sourceTools: SOURCES_TOOLS,
    skillTools: SKILLS_TOOLS,
    appsManager: APPS_MANAGER,
    depAudit: DEP_AUDIT,
    configValidate: CONFIG_VALIDATE,
    statusCheck: STATUS_CHECK,
    workspaceDoctor: WORKSPACE_DOCTOR,
    playbooks: PLAYBOOKS_LIB,
    toolFiles: TOOL_FILES,
  },
  claims,
  rag,
  osv,
  roots,
  events,
  skills,
  evals,
  console: consoleInfo,
  web,
  db,
  ocr,
  forge,
  diagnostics,
  docs,
  intel,
  containers,
  skillRepo,
  pkgAudit,
  configValidate,
  statusDoctor,
  builtinSkills,
}

const body = `${JSON.stringify(data, null, 2)}\n`
const summary = `FTS5 sidecar ${rag.sidecarSuffix} (${rag.tokenizer}), OSV ${osv.maxBytesMiB} MiB / ${osv.timeoutMs} ms / ${osv.maxAdvisories} advisories, ${roots.toolCount} multi-root tools, approval.expired + Slack/Discord/Telegram/Teams webhooks, R478 resource tree, ${evals.tasks} eval tasks + ${evals.denials} denials, ${consoleInfo.states.length} workspace states, ${web.search.providers.length} search providers, ${db.kinds} read-only DB targets, ${ocr.formats.length} image formats, ${forge.githubResources.length + forge.gitlabResources.length} forge resource kinds, ${web.symbolSkeleton.count} symbol languages, ${diagnostics.toolCount} diagnostics tools, ${docs.formatCount} document formats, ${intel.modeCount} web intel modes, ${containers.maxContainers} container cap, ${skillRepo.repoMaxFiles}-file repo skills, ${pkgAudit.ecosystemCount} package ecosystems, ${configValidate.ruleCount} config rules, ${statusDoctor.status.aliasCount} status aliases, ${builtinSkills.count} bundled playbooks, ${factVersion} / ${claims.tools} tools in ${claims.groups} groups`

if (CHECK) {
  const current = await readFile(join(ROOT, TARGET), 'utf8').catch(() => '')
  if (current !== body) {
    console.error(`new-features-data: ${TARGET} is stale against the December server changes.`)
    console.error('new-features-data: run `node scripts/new-features-data.mjs` and commit the change.')
    process.exit(1)
  }
  console.log(`new-features-data: ${TARGET} matches the repository (${summary})`)
} else {
  const current = await readFile(join(ROOT, TARGET), 'utf8').catch(() => '')
  if (current !== body) {
    await writeFile(join(ROOT, TARGET), body)
    console.log(`new-features-data: wrote ${TARGET} (${summary})`)
  } else {
    console.log(`new-features-data: ${TARGET} already matches the repository`)
  }
}
