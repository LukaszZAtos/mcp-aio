/*
  Site release sync gate.

  Fails when:
  - console/CHANGELOG.md has a released version newer than the site footer
    (FACTS.version in src/facts.ts or PRODUCT.version in src/product.ts);
  - the generated site release history does not contain the last two
    CHANGELOG entries (or is stale against CHANGELOG.md);
  - the site tool count or context cost differs from check:facts
    (scripts/check-facts.mjs run against the local checkout);
  - the generated site tool catalogue is missing, stale against the tool
    registry and tools/list snapshot, or its tool/group counts differ from
    check:facts;
  - the generated site host catalogue is missing, stale against the installer
    host tables and console host config specs, or its host count differs from
    check:facts.

  node scripts/check-release-sync.mjs
*/
import { spawnSync } from 'node:child_process'
import { readFile } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { evaluateReleaseSync } from './lib/release-history.mjs'
import {
  REGISTRY_PATH,
  SNAPSHOT_PATH,
  TOOLS_CATALOG_PATH,
  buildToolsCatalog,
  toolsCatalogSource,
} from './lib/tools-catalog.mjs'
import {
  CONFIG_HOSTS_PATH,
  HOST_CONFIGS_PATH,
  HOSTS_CATALOG_PATH,
  LEGACY_HOSTS_PATH,
  SETUP_HOSTS_PATH,
  buildHostsCatalog,
  hostsCatalogSource,
} from './lib/hosts-catalog.mjs'

const scriptDir = dirname(fileURLToPath(import.meta.url))
const root = resolve(process.env.MCP_AIO_DIR || process.cwd())
const factsPath = join(root, 'src/facts.ts')
const productPath = join(root, 'src/product.ts')
const historyPath = join(root, 'src/release-history.generated.json')
const changelogPath = join(root, 'console/CHANGELOG.md')
const toolsCatalogPath = join(root, TOOLS_CATALOG_PATH)
const registryPath = join(root, REGISTRY_PATH)
const snapshotPath = join(root, SNAPSHOT_PATH)
const hostsCatalogPath = join(root, HOSTS_CATALOG_PATH)
const hostConfigsPath = join(root, HOST_CONFIGS_PATH)
const setupInstallerPath = join(root, SETUP_HOSTS_PATH)
const configSnippetsPath = join(root, CONFIG_HOSTS_PATH)
const legacyHostsPath = join(root, LEGACY_HOSTS_PATH)
const factsScript = join(scriptDir, 'check-facts.mjs')

const [
  changelog,
  historyText,
  factsSource,
  productSource,
  toolsCatalogText,
  registrySource,
  snapshotText,
  hostsCatalogText,
  hostConfigsSource,
  setupInstallerSource,
  configSnippetsSource,
  legacyHostsSource,
] = await Promise.all([
  readFile(changelogPath, 'utf8'),
  readFile(historyPath, 'utf8').catch(() => ''),
  readFile(factsPath, 'utf8'),
  readFile(productPath, 'utf8').catch(() => ''),
  readFile(toolsCatalogPath, 'utf8').catch(() => ''),
  readFile(registryPath, 'utf8').catch(() => ''),
  readFile(snapshotPath, 'utf8').catch(() => ''),
  readFile(hostsCatalogPath, 'utf8').catch(() => ''),
  readFile(hostConfigsPath, 'utf8').catch(() => ''),
  readFile(setupInstallerPath, 'utf8').catch(() => ''),
  readFile(configSnippetsPath, 'utf8').catch(() => ''),
  readFile(legacyHostsPath, 'utf8').catch(() => ''),
])

let history = null
try {
  history = historyText ? JSON.parse(historyText) : null
} catch {
  history = null
}
const factsVersion = factsSource.match(/version:\s*'([^']+)'/)?.[1]
const productVersion = productSource.match(/version:\s*'([^']+)'/)?.[1]

let toolsCatalog = null
try {
  toolsCatalog = toolsCatalogText ? JSON.parse(toolsCatalogText) : null
} catch {
  toolsCatalog = null
}
let toolsCatalogFresh = false
let toolsCatalogError = ''
try {
  const snapshot = JSON.parse(snapshotText)
  const expected = buildToolsCatalog({ registry: registrySource, snapshot })
  toolsCatalogFresh = toolsCatalogText === toolsCatalogSource(expected)
} catch (error) {
  toolsCatalogError = error instanceof Error ? error.message : String(error)
}

let hostsCatalog = null
try {
  hostsCatalog = hostsCatalogText ? JSON.parse(hostsCatalogText) : null
} catch {
  hostsCatalog = null
}
let hostsCatalogFresh = false
let hostsCatalogError = ''
try {
  const expected = await buildHostsCatalog({
    hostConfigsSource,
    setupInstallerSource,
    configSnippetsSource,
    legacyHostsSource,
  })
  hostsCatalogFresh = hostsCatalogText === hostsCatalogSource(expected)
} catch (error) {
  hostsCatalogError = error instanceof Error ? error.message : String(error)
}

const factsRun = spawnSync(process.execPath, [factsScript], {
  cwd: root,
  encoding: 'utf8',
  timeout: 120_000,
  env: { ...process.env, MCP_AIO_DIR: root, NO_UPDATE_NOTIFIER: '1' },
})
const factsOutput = `${factsRun.stdout ?? ''}${factsRun.stderr ?? ''}`
const checkFacts = {
  ok: !factsRun.error && factsRun.status === 0,
  exitCode: factsRun.status,
  command: 'MCP_AIO_DIR=. node scripts/check-facts.mjs',
  output: factsRun.error ? `${factsOutput}\n${String(factsRun.error)}` : factsOutput,
}

const result = evaluateReleaseSync({
  changelog,
  history,
  factsVersion,
  productVersion,
  checkFacts,
  toolsCatalog,
  toolsCatalogFresh,
  toolsCatalogError,
  hostsCatalog,
  hostsCatalogFresh,
  hostsCatalogError,
})

if (result.ok) {
  console.log(`ok   CHANGELOG.md latest ${result.latest.version} (${result.latest.date}) is not newer than the site footer ${factsVersion} (product ${productVersion ?? 'missing'})`)
  for (const line of result.details) console.log(`ok   ${line}`)
  if (!result.details.some((line) => line.includes('last two CHANGELOG entries'))) {
    console.log('ok   history contains last two CHANGELOG entries')
  }
  if (!result.details.some((line) => line.includes('tools catalogue matches check:facts'))) {
    console.log(`ok   tools catalogue ${TOOLS_CATALOG_PATH} is fresh and matches check:facts`)
  }
  if (!result.details.some((line) => line.includes('hosts catalogue matches check:facts'))) {
    console.log(`ok   hosts catalogue ${HOSTS_CATALOG_PATH} is fresh and matches check:facts`)
  }
  console.log(`ok   site tool count and context cost match check:facts (${result.changelogCount} releases from CHANGELOG.md)`)
  console.log('Site release sync: PASS')
  process.exit(0)
}

console.error(`FAIL Site release sync: ${result.failures.length} problem(s)`)
for (const failure of result.failures) console.error(`  - ${failure}`)
for (const line of result.details) console.error(`  ${line}`)
console.error('Site release sync: FAIL')
process.exit(1)
