import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { HostCliOpError, HostCliOpLedger } from '../agent-env-mcp-server/src/lib/host-cli-ops.js'
import { previewCronSchedule } from '../agent-env-mcp-server/src/lib/schedule-preview.js'
import type { HostCliProbeResult } from '../agent-env-mcp-server/src/lib/host-cli-probe.js'

function mockProbe(tool: 'claude' | 'codex', version: string): HostCliProbeResult {
  return {
    checkedAt: '2026-12-23T12:00:00.000Z',
    readOnly: true,
    rejected: [],
    allowed: ['claude', 'codex'],
    tools: [
      {
        tool,
        installed: true,
        rawVersion: version,
        installedVersion: version,
        latestVersion: '2.2.0',
        updateAvailable: version !== '2.2.0',
        updateCheckStatus: 'checked',
        readOnly: true,
      },
    ],
  }
}

const tempDir = await mkdtemp(join(tmpdir(), 'host-cli-ops-'))
try {
  const ledger = new HostCliOpLedger(tempDir)

  // 1. Disallowed CLI rejected (400).
  await assert.rejects(
    ledger.planOperation({ tool: 'rm', targetVersion: '1.0.0' }),
    (err: unknown) => err instanceof HostCliOpError && err.statusCode === 400,
  )

  // 2. Catalog / skill self-approval rejected (403).
  await assert.rejects(
    ledger.planOperation({ tool: 'claude', targetVersion: '2.2.0', approvalSource: 'catalog' }),
    (err: unknown) => err instanceof HostCliOpError && err.statusCode === 403,
  )

  // 3. Invalid target version rejected (400).
  await assert.rejects(
    ledger.planOperation({ tool: 'claude', targetVersion: '2.2.0; rm -rf /' }),
    (err: unknown) => err instanceof HostCliOpError && err.statusCode === 400,
  )

  // 4. First plan records operation; duplicate idempotencyKey replays without creating a second entry.
  const first = await ledger.planOperation({
    tool: 'claude',
    targetVersion: '2.2.0',
    hostId: 'host-a',
    idempotencyKey: 'upgrade-claude-220',
    probeFn: async () => mockProbe('claude', '2.1.357'),
  })
  assert.equal(first.replayed, false)
  assert.equal(first.status, 'planned')
  assert.equal(first.requiresApproval, true)
  assert.equal(first.catalogSelfApprovalAllowed, false)
  assert.deepEqual(first.commandPreview, ['npm', 'install', '-g', '@anthropic-ai/claude-code@2.2.0'])

  const replay = await ledger.planOperation({
    tool: 'claude',
    targetVersion: '2.2.0',
    hostId: 'host-a',
    idempotencyKey: 'upgrade-claude-220',
    probeFn: async () => mockProbe('claude', '2.1.357'),
  })
  assert.equal(replay.replayed, true)
  assert.equal(replay.opId, first.opId)
  assert.equal((await ledger.listOperations()).length, 1)

  // 5. Post-interruption verification reports mismatch before update, verified after update.
  const beforeUpdate = await ledger.verifyOperation(first.opId, {
    probeFn: async () => mockProbe('claude', '2.1.357'),
  })
  assert.ok(beforeUpdate)
  assert.equal(beforeUpdate.verified, false)
  assert.equal(beforeUpdate.record.status, 'mismatch')

  const afterUpdate = await ledger.verifyOperation(first.opId, {
    probeFn: async () => mockProbe('claude', '2.2.0'),
  })
  assert.ok(afterUpdate)
  assert.equal(afterUpdate.verified, true)
  assert.equal(afterUpdate.record.status, 'verified')
  assert.equal(afterUpdate.proof.installedVersion, '2.2.0')

  // 6. Cron schedule preview & downtime catchUpMissedRuns simulation.
  const invalid = previewCronSchedule({ expression: 'not a cron' })
  assert.equal(invalid.ok, false)

  const skip = previewCronSchedule({
    expression: '0 9 * * *',
    count: 3,
    fromIso: '2026-12-23T08:00:00Z',
    downtimeStartIso: '2026-12-23T08:00:00Z',
    downtimeEndIso: '2026-12-24T10:00:00Z',
    catchUpMissedRuns: false,
  })
  assert.equal(skip.ok, true)
  if (skip.ok) {
    assert.equal(skip.nextRunsUtc.length, 3)
    assert.equal(skip.nextRunsUtc[0], '2026-12-23T09:00:00.000Z')
    assert.equal(skip.downtimeWindow?.missedRunsCount, 2)
    assert.equal(skip.downtimeWindow?.effectiveAction, 'skip_and_wait_for_next')
  }

  const catchUp = previewCronSchedule({
    expression: '0 9 * * *',
    count: 2,
    fromIso: '2026-12-23T08:00:00Z',
    downtimeStartIso: '2026-12-23T08:00:00Z',
    downtimeEndIso: '2026-12-24T10:00:00Z',
    catchUpMissedRuns: true,
  })
  assert.equal(catchUp.ok, true)
  if (catchUp.ok) {
    assert.equal(catchUp.downtimeWindow?.effectiveAction, 'run_once_on_recovery')
  }

  console.log('PASS host-cli-ops-and-schedule-preview tests (allowlist, catalog block, idempotency, verify proof, cron preview)')
} finally {
  await rm(tempDir, { recursive: true, force: true })
}
