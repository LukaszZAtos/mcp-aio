/*
  Generates the root site's troubleshooting data from repository files:

  - src/troubleshooting.generated.json: the R426 "Connected but no tools"
    checklist in console/docs/self-setup.md (five causes and the doctor
    boundary) and the real gateway profile tools from
    console/agent-env-mcp-server/src/tools/env.ts.

  node scripts/troubleshooting-data.mjs            write src/troubleshooting.generated.json
  node scripts/troubleshooting-data.mjs --check    fail when the committed file is stale

  Run by `bun run build` before the build-id check and by `verify:generated`.
  The heading, the five causes, the gateway tool list and the doctor boundary
  are checked against the doc and the code; nothing is typed in the section
  component or the copy.
*/
import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

const ROOT = process.env.MCP_AIO_DIR || '.'
const DOCS = 'console/docs/self-setup.md'
const CODE = 'console/agent-env-mcp-server/src/tools/env.ts'
const TARGET = 'src/troubleshooting.generated.json'
const CHECK = process.argv.includes('--check')

const HEADING = 'Connected but no tools: troubleshooting checklist (R426, read 2026-12-21)'

const [docs, code] = await Promise.all([
  readFile(join(ROOT, DOCS), 'utf8'),
  readFile(join(ROOT, CODE), 'utf8'),
])

function fail(message) {
  throw new Error(`troubleshooting-data: ${message}`)
}

function hasFact(text, marker) {
  return text.replace(/\s+/g, ' ').includes(marker.replace(/\s+/g, ' '))
}

function mustMatch(text, regex, label) {
  const match = text.match(regex)
  if (!match) fail(`${label}: expected pattern is missing: ${regex}`)
  return match
}

function backticks(text) {
  return [...text.matchAll(/`([^`]+)`/g)].map((match) => match[1])
}

/* ------------------------------------------------------------- docs facts */

const headingLine = `## ${HEADING}`
const headingAt = docs.indexOf(headingLine)
if (headingAt < 0) fail(`${DOCS}: checklist heading is missing: ${headingLine}`)
const afterHeading = docs.slice(headingAt + headingLine.length)
const nextHeadingAt = afterHeading.search(/\n## /)
if (nextHeadingAt < 0) fail(`${DOCS}: the section after the checklist heading is missing`)
const section = afterHeading.slice(0, nextHeadingAt)

const CAUSES = [
  {
    id: 'lazy-auth',
    lead: 'Lazy auth: the client never saw a `401` with `WWW-Authenticate`.',
    markers: ['401', 'WWW-Authenticate', '/.well-known/oauth-protected-resource', 'Authorization: Bearer <token>'],
  },
  {
    id: 'initialized-202',
    lead: '`notifications/initialized` is not answered with `202`.',
    markers: ['notifications/initialized', 'HTTP `202` with an empty body', 'middleware'],
  },
  {
    id: 'cached-list',
    lead: 'A cached list after `notifications/tools/list_changed`.',
    markers: ['notifications/tools/list_changed', 'cached list', 'restart'],
  },
  {
    id: 'schema',
    lead: 'A tool schema the client rejects.',
    markers: ['schema or validation errors', 'gateway'],
  },
  {
    id: 'long-list',
    lead: 'A host that truncates or hides a long list (some hosts stop around 100 entries).',
    markers: ['hidden-tools or load-more', '`gateway` profile', '?profile=gateway', '`tools/list` short'],
  },
]

const causeMatches = [...section.matchAll(/^([1-5])\. \*\*([\s\S]*?)\*\*/gm)]
if (causeMatches.length !== CAUSES.length) {
  fail(`${DOCS}: expected ${CAUSES.length} numbered causes in the checklist, found ${causeMatches.length}`)
}
for (let index = 0; index < causeMatches.length; index += 1) {
  const match = causeMatches[index]
  const expectedNumber = index + 1
  if (Number(match[1]) !== expectedNumber) {
    fail(`${DOCS}: checklist cause ${expectedNumber} is numbered ${match[1]}`)
  }
  const spec = CAUSES[index]
  const lead = match[2].replace(/\s+/g, ' ').trim()
  if (lead !== spec.lead) {
    fail(`${DOCS}: cause ${expectedNumber} (${spec.id}) changed from "${spec.lead}" to "${lead}"`)
  }
}

const doctorStart = section.indexOf('**Where `doctor` fits.**')
if (doctorStart < 0) fail(`${DOCS}: the "Where doctor fits" paragraph is missing`)
const causesRegion = section.slice(causeMatches[0].index, doctorStart)
const causeBlocks = causeMatches.map((match, index) => {
  const start = match.index - causeMatches[0].index
  const end = index + 1 < causeMatches.length ? causeMatches[index + 1].index - causeMatches[0].index : causesRegion.length
  return causesRegion.slice(start, end)
})
const causes = CAUSES.map((spec, index) => {
  const block = causeBlocks[index]
  for (const marker of spec.markers) {
    if (!hasFact(block, marker)) {
      fail(`${DOCS}: cause ${index + 1} (${spec.id}) is missing the fact: ${marker}`)
    }
  }
  return { id: spec.id, docLead: spec.lead }
})

const sourcesStart = section.indexOf('Sources (read 2026-12-21):')
if (sourcesStart < 0) fail(`${DOCS}: the dated sources block in the checklist is missing`)
const doctorParagraph = section.slice(doctorStart, sourcesStart)
for (const marker of [
  'Node',
  'home',
  'state files',
  'host config entry',
  'the token',
  'one `tools/list` call',
  'its tool count',
  'host-side caching',
  "the host's own schema validation",
  'truncates or hides tools',
]) {
  if (!hasFact(doctorParagraph, marker)) {
    fail(`${DOCS}: the doctor paragraph is missing the fact: ${marker}`)
  }
}

const oauthUrl = mustMatch(section, /`(https:\/\/your-server\.example\/mcp\?profile=gateway)`/, DOCS)[1]
const fullProfileTools = Number(mustMatch(causesRegion, /The full profile lists (\d+) tools\./, DOCS)[1])
if (fullProfileTools !== 399) {
  fail(`${DOCS}: the full profile tool count changed to ${fullProfileTools}; update the site copy and this generator`)
}

/* ---------------------------------------------------- gateway tools in code */

const groupMatch = mustMatch(
  code,
  /\{\s*group: 'gateway',\s*tools: \[([^\]]+)\],?\s*\}/,
  CODE,
)
const groupTools = backticks(groupMatch[1].replace(/'/g, '`'))
const profileStart = code.indexOf("id: 'gateway',")
if (profileStart < 0) fail(`${CODE}: the gateway profile is missing`)
const profileEnd = code.indexOf("id: 'minimal',", profileStart)
if (profileEnd < 0) fail(`${CODE}: the profile after gateway (minimal) is missing`)
const gatewayProfile = code.slice(profileStart, profileEnd)
const gatewayGroups = backticks(mustMatch(gatewayProfile, /groups: \[([^\]]+)\]/, CODE)[1].replace(/'/g, '`'))
if (gatewayGroups.length !== 1 || gatewayGroups[0] !== 'gateway') {
  fail(`${CODE}: the gateway profile groups changed to [${gatewayGroups.join(', ')}]`)
}
const gatewayExtras = backticks(mustMatch(gatewayProfile, /extraTools: \[([^\]]+)\]/, CODE)[1].replace(/'/g, '`'))
const codeTools = new Set([...groupTools, ...gatewayExtras])
if (codeTools.size !== 5) {
  fail(`${CODE}: the gateway profile has ${codeTools.size} tools, expected 5`)
}

const causeFive = causeBlocks[4]
const ignoredTokens = new Set(['gateway', '?profile=gateway', 'tools/list'])
const gatewayTools = backticks(causeFive).filter((token) => !ignoredTokens.has(token))
if (gatewayTools.length !== codeTools.size) {
  fail(
    `${DOCS}: the checklist gateway tool list has ${gatewayTools.length} tool(s) (${gatewayTools.join(', ') || 'none'}) but ${CODE} defines ${codeTools.size} (${[...codeTools].join(', ')})`,
  )
}
for (const tool of gatewayTools) {
  if (!codeTools.has(tool)) {
    fail(`${DOCS}: checklist gateway tool "${tool}" is not in ${CODE} (${[...codeTools].join(', ')})`)
  }
}
for (const tool of codeTools) {
  if (!gatewayTools.includes(tool)) {
    fail(`${DOCS}: ${CODE} gateway tool "${tool}" is missing from the checklist gateway list`)
  }
}

/* ------------------------------------------------------------------- write */

const data = {
  generatedBy: 'scripts/troubleshooting-data.mjs',
  sources: {
    docs: DOCS,
    code: CODE,
  },
  docs: DOCS,
  heading: HEADING,
  causes,
  gateway: {
    profile: 'gateway',
    url: oauthUrl,
    tools: gatewayTools,
    toolCount: gatewayTools.length,
    fullProfileTools,
  },
  doctor: {
    checks: ['config', 'token', 'reachability', 'tools/list count'],
    cannotSee: ['host-side caching', 'schema validation', 'truncation'],
  },
}
const body = `${JSON.stringify(data, null, 2)}\n`
const summary = `${causes.length} causes, ${gatewayTools.length} gateway tools (${gatewayTools.join(', ')}), ${fullProfileTools} full-profile tools`

if (CHECK) {
  const current = await readFile(join(ROOT, TARGET), 'utf8').catch(() => '')
  if (current !== body) {
    console.error(`troubleshooting-data: ${TARGET} is stale against ${DOCS} and ${CODE}.`)
    console.error('troubleshooting-data: run `node scripts/troubleshooting-data.mjs` and commit the change.')
    process.exit(1)
  }
  console.log(`troubleshooting-data: ${TARGET} matches the repository (${summary})`)
} else {
  const current = await readFile(join(ROOT, TARGET), 'utf8').catch(() => '')
  if (current !== body) {
    await writeFile(join(ROOT, TARGET), body)
    console.log(`troubleshooting-data: wrote ${TARGET} (${summary})`)
  } else {
    console.log(`troubleshooting-data: ${TARGET} already matches the repository`)
  }
}
