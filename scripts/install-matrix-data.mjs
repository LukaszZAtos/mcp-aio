/*
  Generates the root site's Verified section data from the install matrix.

  The host ids, config formats, skipped rows and container check descriptors
  come from console/scripts/install-matrix-spec.json, the same file
  console/scripts/install-matrix.mjs reads. Tool and group counts come from
  src/tools-catalog.generated.json and the profile count from src/facts.ts.
  No host count, format count or tool count is typed in the section component
  or in any language copy.

  node scripts/install-matrix-data.mjs            write src/verified.generated.json
  node scripts/install-matrix-data.mjs --check    fail when the committed file is stale

  Run by `bun run build` before the build-id check and by `verify:generated`.
*/
import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

const ROOT = process.env.MCP_AIO_DIR || '.'
const SPEC_PATH = 'console/scripts/install-matrix-spec.json'
const TOOLS_CATALOG = 'src/tools-catalog.generated.json'
const FACTS_FILE = 'src/facts.ts'
const TARGET = 'src/verified.generated.json'
const CHECK = process.argv.includes('--check')

const [specRaw, catalogRaw, factsRaw] = await Promise.all([
  readFile(join(ROOT, SPEC_PATH), 'utf8'),
  readFile(join(ROOT, TOOLS_CATALOG), 'utf8'),
  readFile(join(ROOT, FACTS_FILE), 'utf8'),
])
const spec = JSON.parse(specRaw)
const catalog = JSON.parse(catalogRaw)

if (!spec || typeof spec !== 'object') throw new Error(`${SPEC_PATH}: expected a JSON object`)
const hosts = Array.isArray(spec.hosts) ? spec.hosts : []
const formats = spec.formats && typeof spec.formats === 'object' ? spec.formats : {}
const formatOrder = Array.isArray(spec.formatOrder) ? spec.formatOrder : []
const conditionalRows = Array.isArray(spec.conditionalRows) ? spec.conditionalRows : []
const uniqueHosts = new Set(hosts)
if (hosts.length === 0 || uniqueHosts.size !== hosts.length) {
  throw new Error(`${SPEC_PATH}: hosts must be a non-empty list of unique ids`)
}
if (formatOrder.length === 0) throw new Error(`${SPEC_PATH}: formatOrder is empty`)
for (const [host, format] of Object.entries(formats)) {
  if (!hosts.includes(host)) throw new Error(`${SPEC_PATH}: format for unknown host ${host}`)
  if (!formatOrder.includes(format)) throw new Error(`${SPEC_PATH}: unknown format ${format} for ${host}`)
}

const formatOf = (host) => formats[host] ?? 'JSON'
const kinds = formatOrder.map((id) => {
  const checked = hosts.filter((host) => formatOf(host) === id).length
  /* The matrix fails closed on a failed host row, so every checked row is a
     pass when the Host install matrix gate is green. */
  return { id, checked, passed: checked }
})
const counted = kinds.reduce((sum, kind) => sum + kind.checked, 0)
if (counted !== hosts.length) {
  throw new Error(`${SPEC_PATH}: format counts (${counted}) do not cover all hosts (${hosts.length})`)
}

const commands = {
  npm: `npx -y ${spec.publicNpxSpec} --help`,
  docker: `docker run --rm ${spec.image} --help`,
}
const skippedRows = conditionalRows.map((row) => ({
  id: row.id,
  kind: row.kind,
  reason: row.skipReason,
  command: commands[row.id] ?? '',
}))

const tools = Number(catalog?.counts?.tools)
const groups = Number(catalog?.counts?.groups)
const profiles = Number(factsRaw.match(/profiles:\s*(\d+)/)?.[1])
const prefixHashesMatched = Number(spec?.container?.prefixHashesMatched)
if (!Number.isInteger(tools) || tools <= 0) throw new Error(`${TOOLS_CATALOG}: missing positive counts.tools`)
if (!Number.isInteger(groups) || groups <= 0) throw new Error(`${TOOLS_CATALOG}: missing positive counts.groups`)
if (!Number.isInteger(profiles) || profiles <= 0) throw new Error(`${FACTS_FILE}: missing positive profiles fact`)
if (!Number.isInteger(prefixHashesMatched) || prefixHashesMatched < 0 || prefixHashesMatched > profiles) {
  throw new Error(`${SPEC_PATH}: container.prefixHashesMatched must be an integer from 0 to ${profiles}`)
}

const data = {
  generatedBy: 'scripts/install-matrix-data.mjs',
  source: SPEC_PATH,
  matrixScript: 'console/scripts/install-matrix.mjs',
  hosts: {
    checked: hosts.length,
    passed: hosts.length,
    kinds,
  },
  skippedRows,
  container: {
    image: spec.image,
    matchesLocal: prefixHashesMatched === profiles,
    tools,
    groups,
    profiles,
    prefixHashesMatched,
  },
}
const body = `${JSON.stringify(data, null, 2)}\n`

if (CHECK) {
  const current = await readFile(join(ROOT, TARGET), 'utf8').catch(() => '')
  if (current !== body) {
    console.error(`install-matrix-data: ${TARGET} is stale against ${SPEC_PATH}, ${TOOLS_CATALOG} and ${FACTS_FILE}.`)
    console.error('install-matrix-data: run `node scripts/install-matrix-data.mjs` and commit the change.')
    process.exit(1)
  }
  console.log(
    `install-matrix-data: ${TARGET} matches ${SPEC_PATH} (${hosts.length} hosts, ${kinds.length} config kinds, ${tools} tools in ${groups} groups)`,
  )
} else {
  const current = await readFile(join(ROOT, TARGET), 'utf8').catch(() => '')
  if (current !== body) {
    await writeFile(join(ROOT, TARGET), body)
    console.log(
      `install-matrix-data: ${hosts.length} hosts and ${kinds.length} config kinds written to ${TARGET} (${tools} tools in ${groups} groups)`,
    )
  } else {
    console.log(`install-matrix-data: ${TARGET} already matches ${SPEC_PATH} (${hosts.length} hosts)`)
  }
}
