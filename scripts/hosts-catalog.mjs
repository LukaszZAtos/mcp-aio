/*
  Generates the root site's host catalogue from the installer host tables and
  the console's host config specs.

  node scripts/hosts-catalog.mjs            write src/hosts.generated.json
  node scripts/hosts-catalog.mjs --check    fail when the committed file is stale

  Run by `bun run build` before the build-id check and by the Site release sync
  gate. The generated file is imported only by the lazy Hosts section.
*/
import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

import {
  CONFIG_HOSTS_PATH,
  HOST_CONFIGS_PATH,
  HOSTS_CATALOG_PATH,
  LEGACY_HOSTS_PATH,
  SETUP_HOSTS_PATH,
  buildHostsCatalog,
  hostsCatalogSource,
} from './lib/hosts-catalog.mjs'

const ROOT = process.env.MCP_AIO_DIR || '.'
const CHECK = process.argv.includes('--check')
const [hostConfigsSource, setupInstallerSource, configSnippetsSource, legacyHostsSource] = await Promise.all([
  readFile(join(ROOT, HOST_CONFIGS_PATH), 'utf8'),
  readFile(join(ROOT, SETUP_HOSTS_PATH), 'utf8'),
  readFile(join(ROOT, CONFIG_HOSTS_PATH), 'utf8'),
  readFile(join(ROOT, LEGACY_HOSTS_PATH), 'utf8'),
])
const catalog = await buildHostsCatalog({
  hostConfigsSource,
  setupInstallerSource,
  configSnippetsSource,
  legacyHostsSource,
})
const body = hostsCatalogSource(catalog)
const target = join(ROOT, HOSTS_CATALOG_PATH)
const count = catalog.counts.hosts

if (CHECK) {
  const current = await readFile(target, 'utf8').catch(() => '')
  if (current !== body) {
    console.error(`hosts-catalog: ${HOSTS_CATALOG_PATH} is stale against the host sources (${SETUP_HOSTS_PATH}, ${HOST_CONFIGS_PATH}).`)
    console.error('hosts-catalog: run `node scripts/hosts-catalog.mjs` and commit the change.')
    process.exit(1)
  }
  console.log(`hosts-catalog: ${HOSTS_CATALOG_PATH} matches the host sources (${count} hosts, ${catalog.endpoint})`)
} else {
  const current = await readFile(target, 'utf8').catch(() => '')
  if (current !== body) {
    await writeFile(target, body)
    console.log(`hosts-catalog: ${count} hosts written to ${HOSTS_CATALOG_PATH} (${catalog.endpoint})`)
  } else {
    console.log(`hosts-catalog: ${HOSTS_CATALOG_PATH} already matches the host sources (${count} hosts)`)
  }
}
