#!/usr/bin/env tsx
/**
 * R540: rotate the task archive manifest signing key. The old key stays in the
 * key file ring and in the manifest anchor key history with validity periods.
 *
 *   npm run rotate:task-archive-key -- [--dir <archive-dir>] [--json]
 */
import { resolve } from 'node:path'

import { rotateTaskArchiveSigningKey } from '../agent-env-mcp-server/src/lib/task-archive.js'

const args = process.argv.slice(2)
let dir = ''
let jsonOutput = false
for (let i = 0; i < args.length; i += 1) {
  const arg = args[i]!
  if (arg === '--help' || arg === '-h') {
    console.log('Usage: npm run rotate:task-archive-key -- [--dir <archive-dir>] [--json]')
    process.exit(0)
  }
  if (arg === '--json') { jsonOutput = true; continue }
  if (arg === '--dir' || arg === '--archive-dir') {
    const value = args[i + 1]
    if (!value || value.startsWith('--')) { console.error('rotate:task-archive-key: missing value for --dir'); process.exit(2) }
    dir = value
    i += 1
    continue
  }
  console.error(`rotate:task-archive-key: unknown argument: ${arg}`)
  process.exit(2)
}
const envHome = process.env.AGENT_ENV_HOME?.trim()
const workspaceDir = resolve(process.env.AGENT_ENV_WORKSPACE_DIR?.trim() || process.cwd())
const home = envHome ? resolve(envHome) : resolve(workspaceDir, '.agent-env')
const archiveDir = dir ? resolve(dir) : resolve(home, 'observability-tasks-archive')
try {
  const result = await rotateTaskArchiveSigningKey(archiveDir)
  const output = { ok: true, dir: archiveDir, ...result }
  if (jsonOutput) console.log(JSON.stringify(output, null, 2))
  else {
    console.log(`rotated: ${result.previousKeyId ?? 'none'} -> ${result.activeKeyId} at ${result.rotatedAt}`)
    console.log(`keys: ${result.keys.map((key) => `${key.keyId}(${key.validFrom}..${key.validUntil ?? 'active'})`).join(', ')}`)
    console.log('OK')
  }
} catch (error) {
  console.error(`rotate:task-archive-key: ${error instanceof Error ? error.message : String(error)}`)
  process.exit(error instanceof Error && error.message.startsWith('TASK_ARCHIVE_SIGNING_KEY_INVALID') ? 1 : 2)
}
