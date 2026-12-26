import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import {
  FleetCoordinatorStore,
  pathsOverlap,
} from '../agent-env-mcp-server/src/lib/fleet-coordinator.js'

const tempDir = await mkdtemp(join(tmpdir(), 'fleet-coordinator-'))
try {
  // 1. Path normalization & overlap checks.
  assert.equal(pathsOverlap('src/auth', 'src/auth/login.ts'), true)
  assert.equal(pathsOverlap('./src/auth/token.ts', 'src/auth/'), true)
  assert.equal(pathsOverlap('src/./api/server.ts', 'src/api'), true)
  assert.equal(pathsOverlap('src/auth', 'src/auth-extra/file.ts'), false)
  assert.equal(pathsOverlap('src/ui/app.tsx', 'src/api/server.ts'), false)
  // Dot-segment aliases refer to the same file and must overlap.
  assert.equal(pathsOverlap('src/auth/./token.ts', 'src/auth/token.ts'), true)
  assert.equal(pathsOverlap('src/ui/../auth/token.ts', 'src/auth'), true)
  assert.equal(pathsOverlap('src/other/../auth/token.ts', 'src/auth/token.ts'), true)

  const fleet = new FleetCoordinatorStore(tempDir)
  await assert.rejects(
    () => fleet.enqueueTask({ title: 'Escape workspace', paths: ['../outside/secret.txt'], nowMs: 1_000_000 }),
    /inside the workspace root|traversal/i,
  )
  let now = 1_000_000

  // Reject path traversal and NUL bytes in enqueueTask.
  await assert.rejects(
    () => fleet.enqueueTask({ id: 'bad-trav-1', title: 'Escape root', paths: ['../secret'], nowMs: now }),
    /\.\./,
  )
  await assert.rejects(
    () => fleet.enqueueTask({ id: 'bad-trav-2', title: 'Interior escape', paths: ['src/a/../b'], nowMs: now }),
    /\.\./,
  )
  await assert.rejects(
    () => fleet.enqueueTask({ id: 'bad-nul', title: 'NUL path', paths: ['src/a\0b'], nowMs: now }),
    /NUL/i,
  )

  await fleet.registerMachine({ machineId: 'm1', hostname: 'node-1', capabilities: ['ts', 'node'], maxConcurrent: 2, heartbeatTimeoutMs: 10_000, nowMs: now })
  await fleet.registerMachine({ machineId: 'm2', hostname: 'node-2', capabilities: ['ts', 'node'], maxConcurrent: 2, heartbeatTimeoutMs: 10_000, nowMs: now })
  await fleet.registerMachine({ machineId: 'm3', hostname: 'node-3', capabilities: ['ts', 'node'], maxConcurrent: 2, heartbeatTimeoutMs: 10_000, nowMs: now })

  // 2. E1 acceptance: 10 tasks with overlapping paths across 3 machines.
  const taskSpecs = [
    { id: 't1', title: 'Auth dir refactor', paths: ['src/auth'] },
    { id: 't2', title: 'Auth login fix', paths: ['src/auth/login.ts'] },
    { id: 't3', title: 'Auth token fix', paths: ['src/auth/token.ts'] },
    { id: 't4', title: 'UI app update', paths: ['src/ui/app.tsx'] },
    { id: 't5', title: 'API router update', paths: ['src/api/router.ts'] },
    { id: 't6', title: 'Docs refresh', paths: ['docs/readme.md'] },
    { id: 't7', title: 'UI dir cleanup', paths: ['src/ui'] },
    { id: 't8', title: 'Tests core', paths: ['tests/core.test.ts'] },
    { id: 't9', title: 'Scripts build', paths: ['scripts/build.mjs'] },
    { id: 't10', title: 'API router test', paths: ['src/api'] },
  ]
  for (const spec of taskSpecs) {
    await fleet.enqueueTask({ ...spec, nowMs: now })
  }

  const assertNoOverlappingLeases = async () => {
    const snap = await fleet.snapshot(now)
    for (let i = 0; i < snap.activeLeases.length; i += 1) {
      for (let j = i + 1; j < snap.activeLeases.length; j += 1) {
        for (const pa of snap.activeLeases[i]!.paths) {
          for (const pb of snap.activeLeases[j]!.paths) {
            assert.equal(
              pathsOverlap(pa, pb),
              false,
              `overlapping active leases detected: ${pa} (${snap.activeLeases[i]!.taskId}) vs ${pb} (${snap.activeLeases[j]!.taskId})`,
            )
          }
        }
      }
    }
  }

  // Initial claims across m1, m2, m3.
  const c1 = await fleet.claimNextTask({ machineId: 'm1', nowMs: now })
  assert.equal(c1.code, 'claimed')
  assert.equal(c1.task?.id, 't1')

  // m2 must skip t2 and t3 (overlap src/auth) and grab t4 (src/ui/app.tsx)!
  const c2 = await fleet.claimNextTask({ machineId: 'm2', nowMs: now })
  assert.equal(c2.code, 'claimed')
  assert.equal(c2.task?.id, 't4')

  // m3 grabs t5 (src/api/router.ts).
  const c3 = await fleet.claimNextTask({ machineId: 'm3', nowMs: now })
  assert.equal(c3.code, 'claimed')
  assert.equal(c3.task?.id, 't5')
  await assertNoOverlappingLeases()

  // 3. Simulate m2 going offline past heartbeatTimeoutMs while m1 and m3 keep heartbeating.
  now += 6_000
  await fleet.heartbeat({ machineId: 'm1', nowMs: now })
  await fleet.heartbeat({ machineId: 'm3', nowMs: now })
  now += 6_000
  // m2 has been silent for 12s (> 10s timeout); m1 and m3 heartbeated 6s ago and stay online.

  // Wrong owner completion must fail (409).
  const wrongOwner = await fleet.completeTask({ taskId: 't1', machineId: 'm3', status: 'completed', nowMs: now })
  assert.equal(wrongOwner.ok, false)
  assert.equal(wrongOwner.statusCode, 409)

  // m3 claims again -> sweeps m2 offline, steals t4 back to queue, and claims highest-priority free task (t4!).
  const stealClaim = await fleet.claimNextTask({ machineId: 'm3', nowMs: now })
  assert.equal(stealClaim.ok, true)
  assert.equal(stealClaim.stolenTasksCount, 1)
  assert.equal(stealClaim.task?.id, 't4')
  assert.equal(stealClaim.task?.lastStolenFrom, 'm2')
  assert.equal(stealClaim.task?.attempts, 2)
  await assertNoOverlappingLeases()

  // Drain all remaining tasks across m1 and m3 verifying zero overlapping leases at every step.
  const active: Array<{ taskId: string; machineId: string }> = [
    { taskId: c1.task!.id, machineId: 'm1' },
    { taskId: c3.task!.id, machineId: 'm3' },
    { taskId: stealClaim.task!.id, machineId: 'm3' },
  ]
  for (let round = 0; round < 30; round += 1) {
    if (active.length > 0) {
      const done = active.shift()!
      const res = await fleet.completeTask({ taskId: done.taskId, machineId: done.machineId, status: 'completed', nowMs: now })
      assert.equal(res.ok, true)
    }
    for (const m of ['m1', 'm3']) {
      now += 100
      await fleet.heartbeat({ machineId: m, nowMs: now })
      const next = await fleet.claimNextTask({ machineId: m, nowMs: now })
      if (next.code === 'claimed' && next.task) {
        active.push({ taskId: next.task.id, machineId: m })
      }
      await assertNoOverlappingLeases()
    }
    const snap = await fleet.snapshot(now)
    if (snap.counts.completed === 10) break
  }

  const finalSnap = await fleet.snapshot(now)
  assert.equal(finalSnap.counts.completed, 10)
  assert.equal(finalSnap.counts.queued, 0)
  assert.equal(finalSnap.counts.inProgress, 0)
  assert.equal(finalSnap.counts.failed, 0)
  assert.equal(finalSnap.counts.offlineMachines, 1)
  assert.equal(finalSnap.counts.stolenCount, 1)

  // 4. Ghost-lease revival guard: returning via heartbeat or registerMachine after timeout sweeps stale tasks first.
  const ghostDir = await mkdtemp(join(tmpdir(), 'fleet-ghost-'))
  try {
    const gf = new FleetCoordinatorStore(ghostDir)
    await gf.registerMachine({ machineId: 'ma', hostname: 'ha', heartbeatTimeoutMs: 5_000, nowMs: 1_000 })
    await gf.enqueueTask({ id: 'gt1', title: 'Ghost task 1', paths: ['pkg/a.ts'], nowMs: 1_000 })
    const gClaim1 = await gf.claimNextTask({ machineId: 'ma', leaseTtlMs: 60_000, nowMs: 1_000 })
    assert.equal(gClaim1.code, 'claimed')

    // Past heartbeatTimeoutMs (1000 + 5000 < 10000): heartbeat must sweep gt1 back to queued, not revive it.
    await gf.heartbeat({ machineId: 'ma', nowMs: 10_000 })
    const afterHb = await gf.snapshot(10_000)
    assert.equal(afterHb.counts.queued, 1)
    assert.equal(afterHb.counts.inProgress, 0)
    assert.equal(afterHb.counts.stolenCount, 1)

    // Re-claim gt1, let ma time out again, then call registerMachine -> must also sweep gt1 first.
    const gClaim2 = await gf.claimNextTask({ machineId: 'ma', leaseTtlMs: 60_000, nowMs: 10_000 })
    assert.equal(gClaim2.code, 'claimed')
    await gf.registerMachine({ machineId: 'ma', hostname: 'ha', heartbeatTimeoutMs: 5_000, nowMs: 20_000 })
    const afterReg = await gf.snapshot(20_000)
    assert.equal(afterReg.counts.queued, 1)
    assert.equal(afterReg.counts.inProgress, 0)
    assert.equal(afterReg.counts.stolenCount, 2)
  } finally {
    await rm(ghostDir, { recursive: true, force: true })
  }

  // 4. Reserved object keys are safe machine ids and must not pollute prototypes.
  const protoMachine = await fleet.registerMachine({
    machineId: '__proto__',
    hostname: 'proto-node',
    capabilities: ['ts'],
    nowMs: now,
  })
  assert.equal(protoMachine.machineId, '__proto__')
  const protoHeartbeat = await fleet.heartbeat({ machineId: '__proto__', nowMs: now + 1000 })
  assert.equal(protoHeartbeat?.hostname, 'proto-node')
  assert.equal(({} as { hostname?: string }).hostname, undefined)

  console.log('PASS fleet-coordinator tests (3 machines, 10 overlapping tasks, 0 collisions, offline heartbeat work stealing, traversal reject, ghost-lease sweep, path aliases and reserved keys)')
} finally {
  await rm(tempDir, { recursive: true, force: true })
}
