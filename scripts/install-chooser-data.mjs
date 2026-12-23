/*
  Generates the root site's install chooser data from the host registry, the
  installer candidate paths and the host docs.

  node scripts/install-chooser-data.mjs            write src/install-chooser.generated.json
  node scripts/install-chooser-data.mjs --check    fail when the committed file is stale

  Run by `bun run build` before the build-id check and by `verify:generated`.
*/
import { existsSync } from 'node:fs'
import { readFile, readdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

import {
  CONFIG_HOSTS_PATH,
  HOST_CONFIGS_PATH,
  LEGACY_HOSTS_PATH,
  SETUP_HOSTS_PATH,
} from './lib/hosts-catalog.mjs'
import {
  HOST_DOCS_DIR,
  HOST_DOCS_README_PATH,
  INSTALL_CHOOSER_PATH,
  INSTALL_MATRIX_PATH,
  buildInstallChooserData,
  installChooserDataSource,
} from './lib/install-chooser-data.mjs'

const ROOT = process.env.MCP_AIO_DIR || '.'
const CHECK = process.argv.includes('--check')

async function readDocs(root) {
  const dir = join(root, HOST_DOCS_DIR)
  const names = (await readdir(dir)).filter((name) => name.endsWith('.md')).sort()
  const docs = {}
  await Promise.all(
    names.map(async (name) => {
      const relative = `${HOST_DOCS_DIR}/${name}`
      docs[relative] = await readFile(join(dir, name), 'utf8')
    }),
  )
  return docs
}

const [hostConfigsSource, setupInstallerSource, configSnippetsSource, legacyHostsSource, installMatrixSource, docs] =
  await Promise.all([
    readFile(join(ROOT, HOST_CONFIGS_PATH), 'utf8'),
    readFile(join(ROOT, SETUP_HOSTS_PATH), 'utf8'),
    readFile(join(ROOT, CONFIG_HOSTS_PATH), 'utf8'),
    readFile(join(ROOT, LEGACY_HOSTS_PATH), 'utf8'),
    readFile(join(ROOT, INSTALL_MATRIX_PATH), 'utf8'),
    readDocs(ROOT),
  ])

// `console/dist-server/stdio.mjs` is a gitignored build output. A clean
// checkout has its source and builder, so accept either the built entry or the
// source pair that `console/scripts/build-server.mts` bundles into it.
const localStdioEntryExists =
  existsSync(join(ROOT, 'console/dist-server/stdio.mjs')) ||
  (existsSync(join(ROOT, 'console/agent-env-mcp-server/src/index.ts')) &&
    existsSync(join(ROOT, 'console/scripts/build-server.mts')))

const data = await buildInstallChooserData({
  hostConfigsSource,
  setupInstallerSource,
  configSnippetsSource,
  legacyHostsSource,
  installMatrixSource,
  docs,
  localStdioEntryExists,
})
const body = installChooserDataSource(data)
const target = join(ROOT, INSTALL_CHOOSER_PATH)
const { registry, included, excluded } = data.counts

if (CHECK) {
  const current = await readFile(target, 'utf8').catch(() => '')
  if (current !== body) {
    console.error(
      `install-chooser-data: ${INSTALL_CHOOSER_PATH} is stale against the host registry, host docs and install matrix.`,
    )
    console.error('install-chooser-data: run `node scripts/install-chooser-data.mjs` and commit the change.')
    if (current) {
      const previous = JSON.parse(current)
      if (previous?.counts?.included !== included || previous?.counts?.excluded !== excluded) {
        console.error(
          `install-chooser-data: host counts changed from ${previous?.counts?.included}/${previous?.counts?.excluded} to ${included}/${excluded}.`,
        )
      }
    }
    process.exit(1)
  }
  console.log(
    `install-chooser-data: ${INSTALL_CHOOSER_PATH} matches the host registry and host docs (${included} hosts, ${excluded} excluded, ${data.endpoint})`,
  )
} else {
  const current = await readFile(target, 'utf8').catch(() => '')
  if (current !== body) {
    await writeFile(target, body)
    console.log(
      `install-chooser-data: ${included} hosts and ${excluded} excluded hosts written to ${INSTALL_CHOOSER_PATH} (${data.endpoint})`,
    )
  } else {
    console.log(`install-chooser-data: ${INSTALL_CHOOSER_PATH} already matches the host registry (${included} hosts)`)
  }
}
