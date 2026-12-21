/*
  Generates the root site's agent skill data from repository documents:

  - src/agent-skill.generated.json: the shipped mcp-aio Agent Skill
    (.agents/skills/mcp-aio/SKILL.md and its .claude mirror), its server facts
    (tools, groups, profiles, default profile, pickup paths and hosts) from
    console/docs/agent-skill.md, the tool catalogue and the profile data.

  node scripts/agent-skill-data.mjs            write src/agent-skill.generated.json
  node scripts/agent-skill-data.mjs --check    fail when the committed file is stale

  Run by `bun run build` before the build-id check and by `verify:generated`.
  Every number, host row and path comes from the repository files; nothing is
  typed in the section component or the copy.
*/
import { createHash } from 'node:crypto'
import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

const ROOT = process.env.MCP_AIO_DIR || '.'
const SKILL = '.agents/skills/mcp-aio/SKILL.md'
const CLAUDE_SKILL = '.claude/skills/mcp-aio/SKILL.md'
const DOCS = 'console/docs/agent-skill.md'
const TOOLS_CATALOG = 'src/tools-catalog.generated.json'
const PROFILE_DATA = 'src/profile-data.ts'
const TARGET = 'src/agent-skill.generated.json'
const CHECK = process.argv.includes('--check')
const MAX_SKILL_LINES = 500

const [skill, claudeSkill, docs, catalogRaw, profileRaw] = await Promise.all([
  readFile(join(ROOT, SKILL), 'utf8'),
  readFile(join(ROOT, CLAUDE_SKILL), 'utf8'),
  readFile(join(ROOT, DOCS), 'utf8'),
  readFile(join(ROOT, TOOLS_CATALOG), 'utf8'),
  readFile(join(ROOT, PROFILE_DATA), 'utf8'),
])
const catalog = JSON.parse(catalogRaw)

function fail(message) {
  throw new Error(`agent-skill-data: ${message}`)
}

function hasFact(text, marker) {
  return text.replace(/\s+/g, ' ').includes(marker.replace(/\s+/g, ' '))
}

function mustMatch(text, regex, label) {
  const match = text.match(regex)
  if (!match) fail(`${label}: expected pattern is missing`)
  return match
}

function splitHosts(list) {
  return list
    .split(/,\s*/)
    .map((item) => item.trim())
    .filter(Boolean)
}

/* -------------------------------------------------------------- skill files */

const skillSha = createHash('sha256').update(skill).digest('hex')
if (skill !== claudeSkill) {
  fail(`${CLAUDE_SKILL} differs from ${SKILL}; the two skill copies must be identical bytes`)
}
const skillLines = skill.split('\n').length - (skill.endsWith('\n') ? 1 : 0)
if (skillLines <= 0 || skillLines >= MAX_SKILL_LINES) {
  fail(`${SKILL}: ${skillLines} lines is outside the 1..${MAX_SKILL_LINES - 1} range`)
}
const frontmatter = mustMatch(skill, /^---\nname: ([a-z0-9-]+)\ndescription: "([^"\n]+)"\n---\n/, SKILL)
const skillName = frontmatter[1]
if (skillName !== 'mcp-aio') fail(`${SKILL}: frontmatter name must be mcp-aio, found ${skillName}`)
if (frontmatter[2].trim().length === 0) fail(`${SKILL}: description must not be empty`)

const serverSentence = mustMatch(
  skill,
  /The current server has (\d+) tools in (\d+) groups and (\d+) profiles\./,
  SKILL,
)
const skillTools = Number(serverSentence[1])
const skillGroups = Number(serverSentence[2])
const skillProfiles = Number(serverSentence[3])

const catalogTools = Number(catalog?.counts?.tools)
const catalogGroups = Number(catalog?.counts?.groups)
if (!Number.isInteger(catalogTools) || catalogTools <= 0) fail(`${TOOLS_CATALOG}: missing positive counts.tools`)
if (!Number.isInteger(catalogGroups) || catalogGroups <= 0) fail(`${TOOLS_CATALOG}: missing positive counts.groups`)
if (skillTools !== catalogTools) {
  fail(`${SKILL}: ${skillTools} tools does not match ${TOOLS_CATALOG} (${catalogTools})`)
}
if (skillGroups !== catalogGroups) {
  fail(`${SKILL}: ${skillGroups} groups does not match ${TOOLS_CATALOG} (${catalogGroups})`)
}

const profileIds = [...profileRaw.matchAll(/\{ id: '([a-z]+)'/g)].map((match) => match[1])
if (profileIds.length !== skillProfiles) {
  fail(`${SKILL}: ${skillProfiles} profiles does not match ${PROFILE_DATA} (${profileIds.length})`)
}

const profileSection = skill.slice(skill.indexOf('## 2. Profiles and tool groups'), skill.indexOf('## 3.'))
const profileRows = [...profileSection.matchAll(/^\| `([a-z]+)` \| (\d+) \| (.+) \|$/gm)].map((match) => ({
  id: match[1],
  tools: Number(match[2]),
  note: match[3].trim(),
}))
if (profileRows.length !== skillProfiles) {
  fail(`${SKILL}: profile table has ${profileRows.length} rows, expected ${skillProfiles}`)
}
const profileCounts = Object.fromEntries(profileRows.map((row) => [row.id, row.tools]))
if (profileIds.slice().sort().join(',') !== profileRows.map((row) => row.id).slice().sort().join(',')) {
  fail(`${SKILL}: profile ids differ from ${PROFILE_DATA}`)
}
const defaultRow = profileRows.find((row) => /^Default\./.test(row.note))
if (!defaultRow) fail(`${SKILL}: no profile row starts with Default.`)
const defaultProfile = defaultRow.id
const gatewayTools = profileCounts[defaultProfile]
if (gatewayTools !== defaultRow.tools) fail(`${SKILL}: default profile count is inconsistent`)
const fullRow = profileRows.find((row) => row.id === 'full')
if (!fullRow || fullRow.tools !== skillTools) {
  fail(`${SKILL}: full profile count must equal the total tool count (${skillTools})`)
}

const endpoint = mustMatch(skill, /^- Endpoint: `([^`]+)`$/m, SKILL)[1]
if (!endpoint.includes(`profile=${defaultProfile}`)) {
  fail(`${SKILL}: endpoint does not carry the default profile ${defaultProfile}`)
}
const stdioCommand = mustMatch(skill, /^node console\/dist-server\/stdio\.mjs --profile ([a-z]+)$/m, SKILL)
if (stdioCommand[1] !== defaultProfile) {
  fail(`${SKILL}: stdio command profile differs from the default profile ${defaultProfile}`)
}
const stdioLine = stdioCommand[0]

const searchTool = mustMatch(skill, /Search: `([a-z_]+)/, SKILL)[1]
const describeTool = mustMatch(skill, /Describe: `([a-z_]+)/, SKILL)[1]
const dispatchTool = mustMatch(skill, /Dispatch one call: `([a-z_]+)/, SKILL)[1]
const codeModeTool = mustMatch(skill, /use `([a-z_]+)` for several calls in one turn/, SKILL)[1]
for (const marker of [
  '## 1. Connect with zero config',
  '### Hosted endpoint (recommended)',
  '### Local stdio',
  '## 2. Profiles and tool groups',
  'Start with `gateway` and widen only when a task needs it.',
  '## 3. Find the right tool with tool search',
  'Never guess a tool name',
  'skills/list` and `skills/get` are JSON-RPC methods, not tools',
  'resources/read',
  'skill://mcp-aio/mcp-aio/SKILL.md',
  SKILL,
  CLAUDE_SKILL,
  'console/docs/agent-skill.md',
]) {
  if (!hasFact(skill, marker)) fail(`${SKILL}: expected skill fact is missing: ${marker}`)
}

/* --------------------------------------------------------------- docs facts */

for (const marker of [
  'MCP AIO ships one standard Agent Skill so an AI agent knows how to use the',
  'product the moment it starts, with no manual configuration.',
  `Canonical file: \`${SKILL}\`.`,
  `Claude Code mirror: \`${CLAUDE_SKILL}\` (identical bytes;`,
  '## How an agent picks it up on launch',
  '| Project skill folders |',
  '| Skills over MCP |',
  '| Server build and image |',
  '| Host setup CLI |',
  'publishes the same bytes as',
  'no file copy is needed',
  'no separate copy step exists',
  'A host that supports project skills or Skills over MCP then gets the skill automatically',
]) {
  if (!hasFact(docs, marker)) fail(`${DOCS}: expected pickup fact is missing: ${marker}`)
}

const foldersLine = mustMatch(
  docs,
  /Hosts that scan the repository load `([^`]+)` on launch \(([^)]+)\)\. Claude Code loads `([^`]+)`; ([A-Za-z ]+) also reads `([^`]+)` for compatibility\./,
  DOCS,
)
const agentsFolderPath = foldersLine[1]
const agentsFolderHosts = splitHosts(foldersLine[2])
const claudeFolderPath = foldersLine[3]
const claudeCompatHost = foldersLine[4].trim()
const claudeCompatFolder = foldersLine[5]
if (agentsFolderPath !== SKILL) fail(`${DOCS}: shared pickup path is ${agentsFolderPath}, expected ${SKILL}`)
if (claudeFolderPath !== CLAUDE_SKILL) {
  fail(`${DOCS}: Claude Code pickup path is ${claudeFolderPath}, expected ${CLAUDE_SKILL}`)
}
if (claudeCompatFolder !== '.claude/skills') {
  fail(`${DOCS}: compatibility folder is ${claudeCompatFolder}, expected .claude/skills`)
}
if (!claudeFolderPath.startsWith(`${claudeCompatFolder}/`)) {
  fail(`${DOCS}: compatibility folder does not cover ${CLAUDE_SKILL}`)
}

const skillHostsLine = mustMatch(
  skill,
  /load this skill from `([^`]+)` \(([^)]+)\) or `([^`]+)` \(([^)]+)\)\./,
  SKILL,
)
if (skillHostsLine[1] !== agentsFolderPath || skillHostsLine[3] !== claudeFolderPath) {
  fail(`${SKILL}: pickup paths differ from ${DOCS}`)
}
if (skillHostsLine[2] !== foldersLine[2]) {
  fail(`${SKILL}: shared pickup hosts differ from ${DOCS}`)
}
const claudeHosts = splitHosts(skillHostsLine[4])

const resourceLine = mustMatch(
  docs,
  /publishes the same bytes as `([^`]+)`\.[^\n]*call `([^`]+)` on connect and read the file with `([^`]+)`; no file copy is needed\./,
  DOCS,
)
const resourceUri = resourceLine[1]
const resourceMethods = [resourceLine[2], resourceLine[3]]
if (resourceUri !== 'skill://mcp-aio/mcp-aio/SKILL.md') {
  fail(`${DOCS}: server resource URI is ${resourceUri}, expected skill://mcp-aio/mcp-aio/SKILL.md`)
}
if (resourceMethods.join(',') !== 'skills/list,resources/read') {
  fail(`${DOCS}: server resource methods changed: ${resourceMethods.join(', ')}`)
}
const packageMatch = docs.match(/dist-server\/skills\/[a-z0-9-]+\/SKILL\.md/)
if (!packageMatch) fail(`${DOCS}: dist-server skill path is missing`)
for (const marker of [
  'writes the OAuth URL and the default `gateway` profile.',
  `node agent-env-mcp-server/dist/index.js setup --host <id> --apply`,
]) {
  if (!hasFact(docs, marker)) fail(`${DOCS}: expected setup fact is missing: ${marker}`)
}

const pickup = [
  {
    id: 'agents-folder',
    kind: 'folder',
    path: agentsFolderPath,
    hosts: agentsFolderHosts,
  },
  {
    id: 'claude-folder',
    kind: 'folder',
    path: claudeFolderPath,
    hosts: claudeHosts,
    alsoReadBy: [claudeCompatHost],
  },
  {
    id: 'server-resource',
    kind: 'resource',
    path: resourceUri,
    methods: resourceMethods,
  },
]

/* ---------------------------------------------------------------- write */

const data = {
  generatedBy: 'scripts/agent-skill-data.mjs',
  sources: {
    skill: SKILL,
    claudeSkill: CLAUDE_SKILL,
    docs: DOCS,
    toolsCatalog: TOOLS_CATALOG,
    profileData: PROFILE_DATA,
  },
  skill: {
    name: skillName,
    canonical: SKILL,
    mirror: CLAUDE_SKILL,
    identical: true,
    lineCount: skillLines,
    maxLines: MAX_SKILL_LINES,
    sha256: skillSha,
    packagePath: packageMatch[0],
  },
  server: {
    tools: skillTools,
    groups: skillGroups,
    profiles: skillProfiles,
    defaultProfile,
    gatewayTools,
    profileCounts,
    searchTool,
    describeTool,
    dispatchTool,
    codeModeTool,
    endpoint,
    stdioCommand: stdioLine,
  },
  pickup,
  docs: DOCS,
}
const body = `${JSON.stringify(data, null, 2)}\n`
const summary = `${skillName} skill ${skillLines} lines, ${skillTools} tools in ${skillGroups} groups across ${skillProfiles} profiles, ${pickup.length} pickup paths`

if (CHECK) {
  const current = await readFile(join(ROOT, TARGET), 'utf8').catch(() => '')
  if (current !== body) {
    console.error(`agent-skill-data: ${TARGET} is stale against ${SKILL}, ${CLAUDE_SKILL}, ${DOCS}, ${TOOLS_CATALOG} and ${PROFILE_DATA}.`)
    console.error('agent-skill-data: run `node scripts/agent-skill-data.mjs` and commit the change.')
    process.exit(1)
  }
  console.log(`agent-skill-data: ${TARGET} matches the repository (${summary})`)
} else {
  const current = await readFile(join(ROOT, TARGET), 'utf8').catch(() => '')
  if (current !== body) {
    await writeFile(join(ROOT, TARGET), body)
    console.log(`agent-skill-data: wrote ${TARGET} (${summary})`)
  } else {
    console.log(`agent-skill-data: ${TARGET} already matches the repository`)
  }
}
