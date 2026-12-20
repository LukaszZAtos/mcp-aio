/*
  Generates the root site release history from console/CHANGELOG.md.

  Every released `## x.y.z - YYYY-MM-DD` entry becomes one object with its
  version, date and change list (each `###` section with its text, lists and
  code blocks). `## Unreleased` is ignored. The generated file is imported
  only by the lazy Releases chunk, so it never enters the initial JS.

  node scripts/release-history.mjs            write src/release-history.generated.json
  node scripts/release-history.mjs --check    fail when the committed file is stale

  Run by `bun run build` before the build-id check.
*/
import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

import { parseChangelog, releaseHistorySource } from './lib/release-history.mjs'

const ROOT = process.env.MCP_AIO_DIR || '.'
const CHANGELOG = join(ROOT, 'console/CHANGELOG.md')
const TARGET = 'src/release-history.generated.json'
const CHECK = process.argv.includes('--check')

const changelog = await readFile(CHANGELOG, 'utf8')
const releases = parseChangelog(changelog)
if (releases.length === 0) {
  console.error(`release-history: no released entries found in ${CHANGELOG}`)
  process.exit(1)
}
const body = releaseHistorySource(releases)

if (CHECK) {
  const current = await readFile(TARGET, 'utf8').catch(() => '')
  if (current !== body) {
    console.error(`release-history: ${TARGET} is stale against ${CHANGELOG}.`)
    console.error('release-history: run `node scripts/release-history.mjs` and commit the change.')
    process.exit(1)
  }
  console.log(`release-history: ${TARGET} matches ${CHANGELOG} (${releases.length} releases, latest ${releases[0].version})`)
} else {
  const current = await readFile(TARGET, 'utf8').catch(() => '')
  if (current !== body) {
    await writeFile(TARGET, body)
    console.log(`release-history: ${releases.length} releases written to ${TARGET} (latest ${releases[0].version} ${releases[0].date})`)
  } else {
    console.log(`release-history: ${TARGET} already matches ${CHANGELOG} (${releases.length} releases)`)
  }
}
