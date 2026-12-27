#!/usr/bin/env tsx
/**
 * R540: rotate the task archive manifest signing key. The old key stays in the
 * key file ring and in the manifest anchor key history with validity periods.
 *
 *   npm run rotate:task-archive-key -- [--dir <archive-dir>] [--json]
 */
import { mkdir, writeFile } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'

import { rotateTaskArchiveSigningKey, resignTaskArchiveManifest } from '../agent-env-mcp-server/src/lib/task-archive.js'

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
  const resign = await resignTaskArchiveManifest(archiveDir)
  const at = new Date().toISOString()
  const state = {
    version: 1,
    status: resign.resigned ? 'resigned' : resign.skipped === 'no_manifest' ? 'idle' : 'skipped',
    resigned: resign.resigned,
    skipped: resign.skipped,
    lastAttemptAt: at,
    lastResignAt: resign.resigned ? at : null,
    previousKeyId: resign.previousKeyId,
    activeKeyId: resign.activeKeyId,
    manifestHashBefore: resign.manifestHashBefore,
    manifestHashAfter: resign.manifestHashAfter,
    backupFile: resign.backupFile,
    signedAt: resign.signedAt,
    keyId: resign.keyId,
    lastEventId: null,
    lastError: null,
  }
  try {
    await mkdir(dirname(archiveDir), { recursive: true })
    await writeFile(resolve(dirname(archiveDir), 'task-archive-resign-state.json'), `${JSON.stringify(state, null, 2)}\n`, { mode: 0o600 })
  } catch { /* state file is best effort outside the server home */ }
  const output = { ok: true, dir: archiveDir, ...result, resign, resigned: resign.resigned }
  if (jsonOutput) console.log(JSON.stringify(output, null, 2))
  else {
    console.log(`rotated: ${result.previousKeyId ?? 'none'} -> ${result.activeKeyId} at ${result.rotatedAt}`)
    console.log(`keys: ${result.keys.map((key) => `${key.keyId}(${key.validFrom}..${key.validUntil ?? 'active'})`).join(', ')}`)
    console.log(`resign: ${resign.status}${resign.skipped ? ` (${resign.skipped})` : ''} hash=${resign.manifestHashBefore ?? 'none'} -> ${resign.manifestHashAfter ?? 'none'} backup=${resign.backupFile ?? 'none'}`)
    console.log('OK')
  }
} catch (error) {
  console.error(`rotate:task-archive-key: ${error instanceof Error ? error.message : String(error)}`)
  process.exit(error instanceof Error && error.message.startsWith('TASK_ARCHIVE_SIGNING_KEY_INVALID') ? 1 : 2)
}
