#!/usr/bin/env tsx
/**
 * R557: rotate the persisted config audit signing key with optional immediate
 * removal of old keys. Removal requires the explicit --confirm flag; without
 * it the rotation still succeeds and old keys stay in the keyring.
 *
 * Run from console/:
 *   tsx scripts/rotate-config-audit-key.mts --keyring-file <path> --new-key-id k2 \
 *     [--new-secret <16..512 chars>] [--transition-until <iso>] [--remove-old] [--confirm] [--json]
 */
import { homedir } from 'node:os'
import { join } from 'node:path'

import { ConfigAuditKeyringStore } from '../agent-env-mcp-server/src/store/config-audit-keyring.js'

function usage(message?: string): never {
  if (message) process.stderr.write(`ERROR ${message}\n`)
  process.stderr.write(
    'USAGE tsx scripts/rotate-config-audit-key.mts (--keyring-file <path> | --home <dir>) --new-key-id <id> [--new-secret <secret>] [--transition-until <iso>] [--remove-old] [--confirm] [--json]\n',
  )
  process.exit(2)
}

const args = process.argv.slice(2)
const opts: Record<string, string> = {}
const booleans = new Set(['remove-old', 'confirm', 'json'])
for (let i = 0; i < args.length; i += 1) {
  const arg = args[i]!
  if (!arg.startsWith('--')) usage(`unexpected argument: ${arg}`)
  const key = arg.slice(2)
  if (booleans.has(key)) {
    opts[key] = 'true'
    continue
  }
  const value = args[i + 1]
  if (value === undefined) usage(`missing value for --${key}`)
  opts[key] = value
  i += 1
}

const home = opts.home ?? process.env.AGENT_ENV_HOME ?? join(homedir(), '.agent-env')
const keyringFile = opts['keyring-file'] ?? join(home, 'config-audit-keyring.json')
const newKeyId = opts['new-key-id']?.trim()
if (!newKeyId) usage('--new-key-id is required')

const store = new ConfigAuditKeyringStore(keyringFile)
await store.init()
try {
  const result = await store.rotate(
    {
      newKeyId,
      ...(opts['new-secret'] ? { newSecret: opts['new-secret'] } : {}),
      ...(opts['transition-until'] ? { transitionUntil: opts['transition-until'] } : {}),
    },
    'cli:rotate-config-audit-key',
  )
  let removedKeyIds: string[] = []
  let removalSkipped = false
  if (opts['remove-old'] === 'true') {
    if (opts.confirm === 'true') {
      const removed = await store.removeOldKeys('cli:rotate-config-audit-key')
      removedKeyIds = removed.removedKeyIds
    } else {
      removalSkipped = true
    }
  }
  const state = store.getState()
  if (opts.json === 'true') {
    process.stdout.write(
      `${JSON.stringify({
        ok: true,
        activeKeyId: result.activeKeyId,
        keyIds: state.keyIds,
        transitionUntil: result.transitionUntil,
        generatedSecret: result.generatedSecret,
        removedKeyIds,
        removalSkipped,
        historyCount: state.history.length,
      })}\n`,
    )
  } else {
    process.stdout.write(
      `ROTATED activeKeyId=${result.activeKeyId} keyIds=${state.keyIds.join(',')} transitionUntil=${result.transitionUntil ?? 'none'} history=${state.history.length}\n`,
    )
    if (result.generatedSecret) process.stdout.write(`GENERATED_SECRET ${result.generatedSecret}\n`)
    if (removalSkipped) process.stdout.write('OLD_KEYS_KEPT removal requires --confirm\n')
    if (removedKeyIds.length > 0) process.stdout.write(`REMOVED_OLD_KEYS ${removedKeyIds.join(',')}\n`)
  }
  process.exit(0)
} catch (error) {
  process.stderr.write(`ERROR ${error instanceof Error ? error.message : String(error)}\n`)
  process.exit(1)
}
