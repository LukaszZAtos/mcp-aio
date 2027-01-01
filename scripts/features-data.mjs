/*
  Generates the root site's Round 36 feature data from repository documents:

  - src/features.generated.json: app-only MCP Apps tools (R409 proof and
    host-capabilities.md), approval events (events.md) and the SEP-3371
    conformance watchlist (mcp-conformance-watchlist.md and .json).

  node scripts/features-data.mjs            write src/features.generated.json
  node scripts/features-data.mjs --check    fail when the committed file is stale

  Run by `bun run build` before the build-id check and by `verify:generated`.
  Every number, host row, event field and requirement row comes from the
  repository files; nothing is typed in the section components or the copy.
*/
import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

const ROOT = process.env.MCP_AIO_DIR || '.'
const APP_ONLY_PROOF = 'console/docs/proof/r409-app-only-tools.md'
const HOST_CAPABILITIES = 'console/docs/host-capabilities.md'
const EVENTS_DOC = 'console/docs/events.md'
const WATCHLIST_MD = 'console/docs/mcp-conformance-watchlist.md'
const WATCHLIST_JSON = 'console/docs/mcp-conformance-watchlist.json'
const TOOLS_CATALOG = 'src/tools-catalog.generated.json'
const TARGET = 'src/features.generated.json'
const CHECK = process.argv.includes('--check')

const [r409, hostDoc, eventsDoc, watchMd, watchJsonRaw, catalogRaw] = await Promise.all([
  readFile(join(ROOT, APP_ONLY_PROOF), 'utf8'),
  readFile(join(ROOT, HOST_CAPABILITIES), 'utf8'),
  readFile(join(ROOT, EVENTS_DOC), 'utf8'),
  readFile(join(ROOT, WATCHLIST_MD), 'utf8'),
  readFile(join(ROOT, WATCHLIST_JSON), 'utf8'),
  readFile(join(ROOT, TOOLS_CATALOG), 'utf8'),
])
const watchJson = JSON.parse(watchJsonRaw)
const catalog = JSON.parse(catalogRaw)

function fail(message) {
  throw new Error(`features-data: ${message}`)
}

function tableRows(markdown) {
  return markdown
    .split('\n')
    .filter((line) => line.startsWith('| ') && !/^\|\s*-+/.test(line))
    .map((line) => line.split('|').slice(1, -1).map((cell) => cell.trim()))
}

function stripTicks(text) {
  return text.replace(/`/g, '').trim()
}

function cleanCell(text) {
  return stripTicks(text).replace(/\*\*/g, '').replace(/\s+/g, ' ').trim()
}

function hasFact(text, marker) {
  return text.replace(/\s+/g, ' ').includes(marker.replace(/\s+/g, ' '))
}

/* ---------------------------------------------------------------- app-only */

const r409HostRows = tableRows(r409.slice(r409.indexOf('## 4. Host table')))
if (r409HostRows.length < 2 || !/^Host \|/.test(r409HostRows[0].join(' | '))) {
  fail(`${APP_ONLY_PROOF}: host table is missing or has an unexpected shape`)
}
const hostRows = r409HostRows.slice(1)
if (hostRows.length !== 3) fail(`${APP_ONLY_PROOF}: expected 3 host rows, found ${hostRows.length}`)
const hostRowIds = ['claude-code', 'inspector', 'other-hosts']
const r409Hosts = hostRows.map((cells, index) => {
  if (cells.length !== 5) fail(`${APP_ONLY_PROOF}: host row ${index + 1} has ${cells.length} cells, expected 5`)
  const [host, versionDate, metadata, appCall, limit] = cells.map(cleanCell)
  const comma = versionDate.indexOf(',')
  const checkedOnly = versionDate.match(/^checked\s+(\d{4}-\d{2}-\d{2})$/i)
  if (comma < 0 && !checkedOnly) fail(`${APP_ONLY_PROOF}: host row ${host} has no version/date pair`)
  const version = comma >= 0 ? versionDate.slice(0, comma).trim() : '20-host matrix'
  const date = comma >= 0
    ? versionDate.slice(comma + 1).trim().replace(/^advisory\s+/i, '').trim()
    : checkedOnly[1]
  return { id: hostRowIds[index], host, version, date, metadata, appCall, limit }
})
if (r409Hosts[0].host !== 'Claude Code') fail(`${APP_ONLY_PROOF}: first host row must be Claude Code`)
if (r409Hosts[1].host !== 'MCP Inspector') fail(`${APP_ONLY_PROOF}: second host row must be MCP Inspector`)
if (!r409Hosts[2].host.startsWith('Other 20-host matrix hosts')) {
  fail(`${APP_ONLY_PROOF}: third host row must be the other 20-host matrix hosts`)
}

const refusalMatch = r409.match(/```json\n(\{[\s\S]*?\})\n```/)
if (!refusalMatch) fail(`${APP_ONLY_PROOF}: refusal JSON block is missing`)
let refusal
try {
  refusal = JSON.parse(refusalMatch[1])
} catch (error) {
  fail(`${APP_ONLY_PROOF}: refusal JSON is invalid: ${error}`)
}
if (refusal.code !== 'APP_ONLY_TOOL' || !refusal.message || !refusal.hint) {
  fail(`${APP_ONLY_PROOF}: refusal must carry code APP_ONLY_TOOL with message and hint`)
}
for (const marker of [
  "no production tool opts in",
  "`MCP_APPS_APP_ONLY_VISIBILITY = ['app']`",
  "`MCP_APPS_DEFAULT_VISIBILITY = ['model', 'app']`",
  'before policy, approval or the handler',
  'policy permission, approvals, the trace/audit log and the read-only floor',
  '`UI_HOST_READ_ONLY` for write or side-effect',
  'marker `_meta["io.modelcontextprotocol/ui"].initiator = "app"`',
  'the issue #738 app-origin marker is still a proposal',
]) {
  if (!hasFact(r409, marker)) fail(`${APP_ONLY_PROOF}: expected fact is missing: ${marker.replace(/\n/g, ' ')}`)
}
const mcpAppsToolsMatch = r409.match(/(\d+) of them carrying `_meta\.ui`/)
if (!mcpAppsToolsMatch) fail(`${APP_ONLY_PROOF}: cannot find the existing MCP Apps tool count`)
const existingTools = Number(catalog?.counts?.tools)
if (!Number.isInteger(existingTools) || existingTools <= 0) fail(`${TOOLS_CATALOG}: missing positive counts.tools`)

const hostCapDetailStart = hostDoc.indexOf('## Per-host detail table')
if (hostCapDetailStart < 0) fail(`${HOST_CAPABILITIES}: per-host detail table is missing`)
const hostDetailRows = tableRows(hostDoc.slice(hostCapDetailStart)).slice(1)
if (hostDetailRows.length !== 20) {
  fail(`${HOST_CAPABILITIES}: expected 20 per-host detail rows, found ${hostDetailRows.length}`)
}
const hostDetail = hostDetailRows.map((cells) => {
  if (cells.length !== 10) fail(`${HOST_CAPABILITIES}: detail row has ${cells.length} cells, expected 10`)
  const idMatch = cells[0].match(/^`([a-z0-9-]+)`$/)
  if (!idMatch) fail(`${HOST_CAPABILITIES}: detail row has an unknown host id: ${cells[0]}`)
  return {
    id: idMatch[1],
    visibility: cleanCell(cells[1]),
    marker: cleanCell(cells[2]),
    limits: cleanCell(cells[8]),
    source: cleanCell(cells[9]),
  }
})
const hostDetailIds = new Set(hostDetail.map((row) => row.id))
for (const id of ['claude-code', 'inspector']) {
  if (!hostDetailIds.has(id)) fail(`${HOST_CAPABILITIES}: detail table is missing ${id}`)
}
const visibilitySummary = {}
for (const row of hostDetail) visibilitySummary[row.visibility] = (visibilitySummary[row.visibility] ?? 0) + 1
const markerDocumented = hostDetail.filter((row) => row.marker !== 'undocumented').length
if (!hostDoc.includes('`claude-code` | yes | undocumented') || !hostDoc.includes('`inspector` | partial | undocumented')) {
  fail(`${HOST_CAPABILITIES}: Claude Code must be yes and Inspector partial for _meta.ui.visibility`)
}

const appOnly = {
  visibility: ['app'],
  defaultVisibility: ['model', 'app'],
  optIn: true,
  productionToolsOptIn: 0,
  existingTools,
  existingMcpAppsTools: Number(mcpAppsToolsMatch[1]),
  refusal: { code: refusal.code, message: refusal.message, hint: refusal.hint },
  originMarker: '_meta["io.modelcontextprotocol/ui"].initiator = "app"',
  readOnlyCode: 'UI_HOST_READ_ONLY',
  safeguards: ['policy permission', 'approvals', 'trace/audit log', 'read-only floor'],
  markerStatus: 'proposed (ext-apps issue #738 open)',
  hosts: r409Hosts,
  hostMatrix: {
    total: hostDetail.length,
    visibilitySummary,
    markerDocumented,
    rows: hostDetail,
  },
  sources: {
    proof: APP_ONLY_PROOF,
    hostCapabilities: HOST_CAPABILITIES,
    mcpApps: 'console/docs/mcp-apps.md',
  },
}

/* ------------------------------------------------------------- approvals */

const eventTableHeaderIndex = eventsDoc.indexOf('| Type | Source in the server | Data (triage only) |')
if (eventTableHeaderIndex < 0) fail(`${EVENTS_DOC}: event types table is missing`)
const rawEventRows = tableRows(eventsDoc.slice(eventTableHeaderIndex)).slice(1)
if (rawEventRows.length !== 12) fail(`${EVENTS_DOC}: expected 12 event types, found ${rawEventRows.length}`)
if (!eventsDoc.includes('events/list` returns the twelve types')) {
  fail(`${EVENTS_DOC}: expected the twelve event types statement`)
}
const eventTypes = rawEventRows.map((cells) => {
  if (cells.length !== 3) fail(`${EVENTS_DOC}: event row has ${cells.length} cells, expected 3`)
  const nameMatch = cells[0].match(/^`([a-z0-9_.]+)`$/)
  if (!nameMatch) fail(`${EVENTS_DOC}: event row has an invalid type: ${cells[0]}`)
  return { name: nameMatch[1], trigger: cleanCell(cells[1]), data: cleanCell(cells[2]) }
})

function parseFieldCell(cell) {
  return cell.split(/,\s*/).map((part) => {
    const match = part.trim().match(/^`([a-z][a-z0-9_]*)(?::\s*([^`]+))?`(?:\s*\(([^)]*)\))?$/i)
    if (!match) fail(`${EVENTS_DOC}: cannot parse field cell part: ${part}`)
    const name = match[1]
    const inline = match[2] ? stripTicks(match[2]).trim() : ''
    const note = match[3] ? stripTicks(match[3]).trim() : ''
    return { name, ...(inline ? { value: inline } : {}), ...(note ? { note } : {}) }
  })
}

const approvalRows = eventTypes.filter((row) => row.name === 'approval.requested' || row.name === 'approval.decided')
if (approvalRows.length !== 2) fail(`${EVENTS_DOC}: expected approval.requested and approval.decided`)
const approvalEvents = approvalRows.map((row) => {
  const rawCells = rawEventRows.find((cells) => cells[0] === `\`${row.name}\``)
  if (!rawCells) fail(`${EVENTS_DOC}: approval event row ${row.name} is missing`)
  const fields = parseFieldCell(rawCells[2])
  const statusField = fields.find((field) => field.name === 'status')
  if (!statusField) fail(`${EVENTS_DOC}: approval event ${row.name} has no status field`)
  const statuses =
    row.name === 'approval.requested'
      ? [statusField.value?.replace(/^"|"$/g, '')]
      : statusField.note?.replace(/^`|`$/g, '').split(/\s+or\s+/).map((item) => stripTicks(item))
  if (!statuses || statuses.some((item) => !item)) fail(`${EVENTS_DOC}: cannot read status values for ${row.name}`)
  return {
    name: row.name,
    source: row.trigger,
    fields,
    statuses,
    safeData: row.data,
  }
})
const requested = approvalEvents.find((item) => item.name === 'approval.requested')
const decided = approvalEvents.find((item) => item.name === 'approval.decided')
if (requested.fields.map((field) => field.name).join(',') !== 'approvalId,tool,status,requestedBy,expiresAt') {
  fail(`${EVENTS_DOC}: approval.requested fields changed`)
}
if (decided.fields.map((field) => field.name).join(',') !== 'approvalId,tool,status,decidedAt') {
  fail(`${EVENTS_DOC}: approval.decided fields changed`)
}
if (!hasFact(eventsDoc, '`tool` and `status` for `task.finished`, `approval.requested` and `approval.decided`')) {
  fail(`${EVENTS_DOC}: approval filters tool and status are not documented`)
}
for (const marker of [
  'Webhook delivery is **off by default**',
  '`AGENT_ENV_EVENTS_WEBHOOK_ENABLED=1`',
  'events/poll',
  'events/stream',
  'events/subscribe',
  'approval events (R402) are covered in `console/tests/execution-security.test.ts`',
  'The requester token and operators see an approval event; other\ntokens do not.',
  'Approval events carry only the id, tool, status and timestamps; arguments, parameters digests, decision notes and secrets never\n  enter them.',
  'only the schema fields (`approval.requested`:\n  `approvalId`, `tool`, `status`, `requestedBy`, `expiresAt`;\n  `approval.decided`: `approvalId`, `tool`, `status`, `decidedAt`)',
]) {
  if (!hasFact(eventsDoc, marker)) fail(`${EVENTS_DOC}: expected approval event fact is missing: ${marker.slice(0, 60)}`)
}
const omittedMatch = eventsDoc.replace(/\s+/g, ' ').match(/Approval events carry only the id, tool, status and timestamps; ([^.]+) never enter them\./)
if (!omittedMatch) fail(`${EVENTS_DOC}: omitted approval event fields statement is missing`)
const omitted = omittedMatch[1]
  .replace(/\s+/g, ' ')
  .replace(/\.$/, '')
  .split(/,?\s+and\s+|,\s*/)
  .map((item) => item.trim())
  .filter(Boolean)
if (omitted.join('|') !== 'arguments|parameters digests|decision notes|secrets') {
  fail(`${EVENTS_DOC}: omitted approval event fields changed: ${omitted.join(', ')}`)
}
const approvalEventData = {
  totalEventTypes: eventTypes.length,
  allTypeNames: eventTypes.map((row) => row.name),
  types: approvalEvents,
  filters: ['tool', 'status'],
  filterNote: 'arguments: { tool, status } applies to events/poll, events/stream and webhook subscriptions',
  deliveryModes: ['poll', 'stream', 'webhook'],
  methods: { poll: 'events/poll', stream: 'events/stream', webhook: 'events/subscribe' },
  webhookDefaultEnabled: false,
  webhookEnv: 'AGENT_ENV_EVENTS_WEBHOOK_ENABLED=1',
  privacy: {
    omitted,
    requesterTokenSees: true,
    operatorsSee: true,
    otherTokensSee: false,
    description: 'only the id, tool, status and timestamps; arguments, parameter digests, decision notes and secrets never enter the event',
  },
  sources: { events: EVENTS_DOC },
}

/* --------------------------------------------------------- watchlist */

if (!watchJson || typeof watchJson !== 'object' || !Array.isArray(watchJson.requirements)) {
  fail(`${WATCHLIST_JSON}: requirements list is missing`)
}
const w = watchJson.watch ?? {}
const counts = watchJson.counts ?? {}
const requirements = watchJson.requirements
if (requirements.length !== 36) fail(`${WATCHLIST_JSON}: expected 36 requirements, found ${requirements.length}`)
if (counts.total !== 36 || counts.tested !== 19 || counts.notTestable !== 11 || counts.excludedByChoice !== 6 || counts.watched !== 36 || counts.resolved !== 0) {
  fail(`${WATCHLIST_JSON}: expected counts 36 / 19 / 11 / 6 / watched 36 / resolved 0`)
}
const classificationCounts = {}
for (const row of requirements) classificationCounts[row.classification] = (classificationCounts[row.classification] ?? 0) + 1
if (
  classificationCounts.tested !== counts.tested ||
  classificationCounts.not_testable !== counts.notTestable ||
  classificationCounts.excluded_by_choice !== counts.excludedByChoice
) {
  fail(`${WATCHLIST_JSON}: requirement classifications do not match counts`)
}
const mdRequirementLines = watchMd.split('\n').filter((line) => /^\|\s*\d+\s*\|/.test(line))
if (mdRequirementLines.length !== requirements.length) {
  fail(`${WATCHLIST_MD}: expected ${requirements.length} requirement rows, found ${mdRequirementLines.length}`)
}
const mdRowsByIndex = new Map()
for (const line of mdRequirementLines) {
  const match = line.match(/^\|\s*(\d+)\s*\|/)
  if (match) mdRowsByIndex.set(Number(match[1]), line)
}
for (const row of requirements) {
  if (!Number.isInteger(row.index) || row.index < 1 || row.index > 36) fail(`${WATCHLIST_JSON}: invalid requirement index ${row.index}`)
  if (row.earliestBinding !== w.earliestBinding) fail(`${WATCHLIST_JSON}: requirement ${row.index} binding date differs from the watchlist`)
  if (!row.id || !row.text || !row.serverImpact || !Array.isArray(row.areas)) fail(`${WATCHLIST_JSON}: requirement ${row.index} is incomplete`)
  const mdRow = mdRowsByIndex.get(row.index)
  if (!mdRow) fail(`${WATCHLIST_MD}: requirement ${row.index} is missing from the markdown document`)
  if (!hasFact(mdRow, row.text.slice(0, 60))) fail(`${WATCHLIST_MD}: requirement ${row.index} text differs from the JSON document`)
  if (!mdRow.includes(row.earliestBinding)) fail(`${WATCHLIST_MD}: requirement ${row.index} has a different earliest binding date`)
}
for (const marker of [
  'This watchlist tracks the 36 SEP-3371 requirements in conformance PR #632',
  'earliest possible binding date is **2027-03-30**',
  'Next review: **2027-01-08**',
  '| Total requirements | 36 |',
  '| Tested over the wire (server and client share checks) | 19 |',
  '| Not testable over the wire | 11 |',
  '| Left out by choice | 6 |',
  '| Watched / resolved | 36 / 0 |',
  'proof/t136-conformance-watchlist.md',
  'mcp-conformance-watchlist.json',
]) {
  if (!watchMd.includes(marker)) fail(`${WATCHLIST_MD}: expected watchlist fact is missing: ${marker}`)
}
if (w.sep !== 3371 || w.earliestBinding !== '2027-03-30' || w.nextReview !== '2027-01-08') {
  fail(`${WATCHLIST_JSON}: watch metadata changed`)
}
if (!w.sepPr || !w.conformancePr || !w.pinnedBaseline) fail(`${WATCHLIST_JSON}: watch source metadata is incomplete`)
const areaCounts = {}
for (const area of ['tools', 'resources', 'prompts', 'events', 'auth', 'discovery']) {
  areaCounts[area] = requirements.filter((row) => row.areas.includes(area)).length
}
const watchlist = {
  reviewDate: watchJson.reviewDate,
  sep: w.sep,
  sepTitle: w.title,
  sepState: w.sepState,
  sepAccepted: w.sepAccepted,
  sepPr: { url: w.sepPr.url, state: w.sepPr.state, merged: w.sepPr.merged, updatedAt: w.sepPr.updatedAt },
  conformancePr: {
    number: w.conformancePr.number,
    url: w.conformancePr.url,
    title: w.conformancePr.title,
    state: w.conformancePr.state,
    merged: w.conformancePr.merged,
    mergeableState: w.conformancePr.mergeableState,
    head: w.conformancePr.head,
    changedFiles: w.conformancePr.changedFiles,
  },
  baseline: {
    package: w.pinnedBaseline.package,
    version: w.pinnedBaseline.version,
    releasedAt: w.pinnedBaseline.releasedAt,
    gitHead: w.pinnedBaseline.gitHead,
    entries: w.pinnedBaseline.entries,
    containsSep3371: w.pinnedBaseline.containsSep3371,
  },
  earliestBinding: w.earliestBinding,
  bindingRule: w.bindingRule,
  timeline: w.timeline,
  nextReview: w.nextReview,
  sepVotes: (watchJson.relatedPullRequests ?? []).map((pr) => ({
    number: pr.number,
    url: pr.url,
    title: pr.title,
    sep: pr.sep,
    state: pr.state,
    merged: pr.merged,
    updatedAt: pr.updatedAt,
    requirement: pr.requirement,
  })),
  d15Open: w.d15Open,
  liveSuiteManual: w.liveSuiteManual,
  workflowJobAdded: w.workflowJobAdded,
  workflowJob: w.workflowJob,
  informationalJob: w.informationalJob,
  informationalUntil: w.informationalUntil,
  blockingJob: w.blockingJob,
  counts,
  classificationCounts,
  areas: Object.keys(areaCounts),
  areaCounts,
  requirements: requirements.map((row) => ({
    index: row.index,
    id: row.id,
    classification: row.classification,
    category: row.category,
    areas: row.areas,
    earliestBinding: row.earliestBinding,
    text: row.text,
    serverImpact: row.serverImpact,
  })),
  sources: {
    markdown: WATCHLIST_MD,
    json: WATCHLIST_JSON,
    links: (w.sources ?? []).map((source) => ({ label: source.label, url: source.url })),
  },
}

/* ---------------------------------------------------------------- write */

const data = {
  generatedBy: 'scripts/features-data.mjs',
  sources: {
    appOnly: APP_ONLY_PROOF,
    hostCapabilities: HOST_CAPABILITIES,
    events: EVENTS_DOC,
    watchlistMarkdown: WATCHLIST_MD,
    watchlistJson: WATCHLIST_JSON,
  },
  appOnly,
  approvalEvents: approvalEventData,
  watchlist,
}
const body = `${JSON.stringify(data, null, 2)}\n`

if (CHECK) {
  const current = await readFile(join(ROOT, TARGET), 'utf8').catch(() => '')
  if (current !== body) {
    console.error(`features-data: ${TARGET} is stale against ${APP_ONLY_PROOF}, ${HOST_CAPABILITIES}, ${EVENTS_DOC} and the conformance watchlist.`)
    console.error('features-data: run `node scripts/features-data.mjs` and commit the change.')
    process.exit(1)
  }
  console.log(
    `features-data: ${TARGET} matches the repository (${existingTools} tools, ${hostDetail.length} hosts, ${approvalEventData.types.length} approval events of ${approvalEventData.totalEventTypes}, ${requirements.length} watchlist requirements)`,
  )
} else {
  const current = await readFile(join(ROOT, TARGET), 'utf8').catch(() => '')
  if (current !== body) {
    await writeFile(join(ROOT, TARGET), body)
    console.log(
      `features-data: wrote ${TARGET} (${existingTools} tools, ${hostDetail.length} hosts, ${approvalEventData.types.length} approval events of ${approvalEventData.totalEventTypes}, ${requirements.length} watchlist requirements)`,
    )
  } else {
    console.log(`features-data: ${TARGET} already matches the repository`)
  }
}
