import { readFileSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { renderCapabilityMapMarkdown } from '../agent-env-mcp-server/src/lib/capabilities.js'

const target = resolve(dirname(fileURLToPath(import.meta.url)), '../docs/capability-map.md')
const rendered = renderCapabilityMapMarkdown()
if (process.argv.includes('--write')) {
  writeFileSync(target, rendered)
  console.log(`WROTE ${target}`)
} else {
  const current = readFileSync(target, 'utf8')
  if (current !== rendered) {
    console.error('capability-map.md is stale; run npm run capability-map -- --write from console/.')
    process.exit(1)
  }
  console.log('capability map is fresh')
}
