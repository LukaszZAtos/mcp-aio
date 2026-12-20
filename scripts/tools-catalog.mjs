/*
  Generates the root site's compact tool catalogue from the server's registry.

  Groups and tool names come from TOOL_GROUPS in
  console/agent-env-mcp-server/src/tools/env.ts; one-line summaries come from
  the server tools/list snapshot titles at
  console/docs/proof-agent-ux/tools-snapshot.json.

  node scripts/tools-catalog.mjs            write src/tools-catalog.generated.json
  node scripts/tools-catalog.mjs --check    fail when the committed file is stale

  Run by `bun run build` before the build-id check and by the Site release sync
  gate. The generated file is imported only by the lazy Tools section.
*/
import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

import {
  REGISTRY_PATH,
  SNAPSHOT_PATH,
  TOOLS_CATALOG_PATH,
  buildToolsCatalog,
  toolsCatalogSource,
} from './lib/tools-catalog.mjs'

const ROOT = process.env.MCP_AIO_DIR || '.'
const CHECK = process.argv.includes('--check')
const registry = await readFile(join(ROOT, REGISTRY_PATH), 'utf8')
const snapshot = JSON.parse(await readFile(join(ROOT, SNAPSHOT_PATH), 'utf8'))
const catalog = buildToolsCatalog({ registry, snapshot })
const body = toolsCatalogSource(catalog)
const target = join(ROOT, TOOLS_CATALOG_PATH)
const { tools, groups, entries } = catalog.counts

if (CHECK) {
  const current = await readFile(target, 'utf8').catch(() => '')
  if (current !== body) {
    console.error(`tools-catalog: ${TOOLS_CATALOG_PATH} is stale against ${REGISTRY_PATH} and ${SNAPSHOT_PATH}.`)
    console.error('tools-catalog: run `node scripts/tools-catalog.mjs` and commit the change.')
    process.exit(1)
  }
  console.log(`tools-catalog: ${TOOLS_CATALOG_PATH} matches the registry (${tools} tools in ${groups} groups, ${entries} entries)`)
} else {
  const current = await readFile(target, 'utf8').catch(() => '')
  if (current !== body) {
    await writeFile(target, body)
    console.log(`tools-catalog: ${tools} tools in ${groups} groups written to ${TOOLS_CATALOG_PATH} (${entries} entries)`)
  } else {
    console.log(`tools-catalog: ${TOOLS_CATALOG_PATH} already matches the registry (${tools} tools in ${groups} groups)`)
  }
}
