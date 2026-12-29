import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import {
  BridgePolicyStore,
  filterBridgeEgressArgs,
  matchesToolPattern,
  runWithBridgePolicy,
} from '../agent-env-mcp-server/src/lib/bridge-policy.js'
import type { BridgedServerRecord } from '../agent-env-mcp-server/src/store/bridge.js'
import { fileURLToPath } from 'node:url'
import { readServerSource } from './server-source.js'

const tempDir = await mkdtemp(join(tmpdir(), 'bridge-policy-'))
try {
  // 1. Safe wildcard matching (exact, prefix, suffix, middle, catch-all).
  assert.equal(matchesToolPattern('read_file', 'read_*'), true)
  assert.equal(matchesToolPattern('write_file', 'read_*'), false)
  assert.equal(matchesToolPattern('repo_get_pr', '*_pr'), true)
  assert.equal(matchesToolPattern('a_mid_b', 'a*b'), true)
  assert.equal(matchesToolPattern('anything', '*'), true)
  assert.equal(matchesToolPattern('exact_only', 'exact_only'), true)
  assert.equal(matchesToolPattern('exact_only_2', 'exact_only'), false)

  // 2. Egress field filter canary checks (reject & strip modes, nested dot-paths).
  const canary = 'CANARY_DO_NOT_LEAK_9f8e7d'
  const rejected = filterBridgeEgressArgs(
    { query: 'open PRs', filter: { status: 'open', secretCanary: canary }, secretCanary: canary },
    ['query', 'filter.status'],
    'reject',
  )
  assert.equal(rejected.ok, false)
  assert.deepEqual(rejected.blockedFields.sort(), ['filter.secretCanary', 'secretCanary'])
  assert.equal(JSON.stringify(rejected.sanitizedArgs).includes(canary), false)

  const stripped = filterBridgeEgressArgs(
    { query: 'open PRs', filter: { status: 'open', secretCanary: canary }, internalNotes: canary },
    ['query', 'filter.status'],
    'strip',
  )
  assert.equal(stripped.ok, true)
  assert.deepEqual(stripped.sanitizedArgs, { query: 'open PRs', filter: { status: 'open' } })
  assert.deepEqual(stripped.blockedFields.sort(), ['filter.secretCanary', 'internalNotes'])
  assert.equal(JSON.stringify(stripped.sanitizedArgs).includes(canary), false)

  // 2b. A JSON "__proto__" key stays an ordinary blocked field and never changes the prototype.
  const protoArgs = JSON.parse('{"query":"open PRs","__proto__":{"polluted":true}}') as Record<string, unknown>
  const protoFiltered = filterBridgeEgressArgs(protoArgs, ['query'], 'strip')
  assert.equal(protoFiltered.ok, true)
  assert.deepEqual(protoFiltered.sanitizedArgs, { query: 'open PRs' })
  assert.equal(Object.getPrototypeOf(protoFiltered.sanitizedArgs), Object.prototype)
  assert.equal(({} as Record<string, unknown>).polluted, undefined)
  const protoAllowed = filterBridgeEgressArgs(protoArgs, ['__proto__'], 'strip')
  assert.equal(Object.getPrototypeOf(protoAllowed.sanitizedArgs), Object.prototype)
  assert.equal(Object.prototype.hasOwnProperty.call(protoAllowed.sanitizedArgs, '__proto__'), true)

  // 3. Tool allowlist, deniedTools precedence, and persistence across store instances.
  const store = new BridgePolicyStore(tempDir)
  await store.setPolicy('srv-gh', {
    allowedTools: ['read_*', 'list_*', 'delete_repo'],
    deniedTools: ['delete_*'],
    allowedEgressFields: ['query', 'filter.status'],
    egressMode: 'reject',
    maxCallsPerWindow: 2,
    windowMs: 10_000,
    timeoutMs: 8_000,
    circuitBreaker: { failureThreshold: 3, cooldownMs: 5_000 },
  })

  // Reload from disk with a fresh instance.
  const reloaded = new BridgePolicyStore(tempDir)
  const loadedPolicy = await reloaded.getPolicy('srv-gh')
  assert.deepEqual(loadedPolicy.allowedTools, ['read_*', 'list_*', 'delete_repo'])
  assert.equal(loadedPolicy.maxCallsPerWindow, 2)
  assert.equal(loadedPolicy.timeoutMs, 8_000)

  const t0 = 1_700_000_000_000
  const denyTakesPrecedence = await reloaded.evaluateCall('srv-gh', 'delete_repo', { query: 'x' }, { nowMs: t0 })
  assert.equal(denyTakesPrecedence.allowed, false)
  assert.equal(denyTakesPrecedence.code, 'tool_denied')
  assert.equal(denyTakesPrecedence.statusCode, 403)

  const notAllowlisted = await reloaded.evaluateCall('srv-gh', 'write_issue', { query: 'x' }, { nowMs: t0 })
  assert.equal(notAllowlisted.allowed, false)
  assert.equal(notAllowlisted.code, 'tool_not_in_allowlist')
  assert.equal(notAllowlisted.statusCode, 403)

  const canaryBlocked = await reloaded.evaluateCall(
    'srv-gh',
    'read_issues',
    { query: 'bugs', secretCanary: canary },
    { nowMs: t0 },
  )
  assert.equal(canaryBlocked.allowed, false)
  assert.equal(canaryBlocked.code, 'egress_field_blocked')
  assert.equal(canaryBlocked.statusCode, 403)

  // Empty allowlist denies everything.
  await reloaded.setPolicy('srv-locked', { allowedTools: [] })
  const lockedEval = await reloaded.evaluateCall('srv-locked', 'read_any', {}, { nowMs: t0 })
  assert.equal(lockedEval.allowed, false)
  assert.equal(lockedEval.code, 'tool_not_in_allowlist')

  // 4. Sliding-window call budget guard (2 allowed, 3rd gets 429, resets after windowMs).
  const ok1 = await reloaded.evaluateCall('srv-gh', 'read_issues', { query: 'a' }, { nowMs: t0 })
  const ok2 = await reloaded.evaluateCall('srv-gh', 'list_prs', { query: 'b' }, { nowMs: t0 + 1000 })
  const over = await reloaded.evaluateCall('srv-gh', 'read_issues', { query: 'c' }, { nowMs: t0 + 2000 })
  assert.equal(ok1.allowed, true)
  assert.equal(ok2.allowed, true)
  assert.equal(over.allowed, false)
  assert.equal(over.code, 'call_budget_exceeded')
  assert.equal(over.statusCode, 429)

  // Dry-run never consumes budget.
  const afterWindowDry = await reloaded.evaluateCall('srv-gh', 'read_issues', { query: 'd' }, { nowMs: t0 + 11_000, dryRun: true })
  assert.equal(afterWindowDry.allowed, true)
  assert.equal(afterWindowDry.callsInWindow, 0)

  // 5. Circuit breaker: 3 failures open circuit -> 503 degraded -> half_open after cooldown -> closes on ok.
  await reloaded.recordOutcome('srv-gh', false, 'timeout 1', t0 + 12_000)
  await reloaded.recordOutcome('srv-gh', false, 'timeout 2', t0 + 12_500)
  const opened = await reloaded.recordOutcome('srv-gh', false, 'timeout 3', t0 + 13_000)
  assert.equal(opened.state, 'open')

  const fastFail = await reloaded.evaluateCall('srv-gh', 'read_issues', { query: 'e' }, { nowMs: t0 + 14_000 })
  assert.equal(fastFail.allowed, false)
  assert.equal(fastFail.code, 'circuit_open')
  assert.equal(fastFail.statusCode, 503)
  assert.equal(fastFail.degraded, true)

  const probeHalfOpen = await reloaded.evaluateCall('srv-gh', 'read_issues', { query: 'f' }, { nowMs: t0 + 19_000 })
  assert.equal(probeHalfOpen.allowed, true)
  assert.equal(probeHalfOpen.circuitState, 'half_open')
  assert.equal(probeHalfOpen.degraded, true)

  const closedAgain = await reloaded.recordOutcome('srv-gh', true, null, t0 + 19_100)
  assert.equal(closedAgain.state, 'closed')
  assert.equal(closedAgain.consecutiveFailures, 0)

  // Open again for health report check.
  await reloaded.recordOutcome('srv-gh', false, 'err', t0 + 20_000)
  await reloaded.recordOutcome('srv-gh', false, 'err', t0 + 20_100)
  await reloaded.recordOutcome('srv-gh', false, 'err', t0 + 20_200)

  const fakeServers = [
    { id: 'srv-gh', name: 'GitHub', enabled: true, pinStatus: 'pinned', lastError: null },
    { id: 'srv-off', name: 'Offline', enabled: false, pinStatus: 'unpinned', lastError: null },
    { id: 'srv-ok', name: 'Healthy', enabled: true, pinStatus: 'pinned', lastError: null },
  ] as BridgedServerRecord[]
  const health = await reloaded.buildHealthReport(fakeServers, t0 + 20_500)
  assert.deepEqual(health.summary, {
    total: 3,
    healthy: 1,
    degraded: 0,
    openCircuit: 1,
    disabled: 1,
  })

  const reset = reloaded.resetCircuit('srv-gh')
  assert.equal(reset.state, 'closed')

  // 6. MCP bridge call enforcement: deny skips the call, strip sanitizes args, failures reach the circuit.
  const enforced = new BridgePolicyStore(tempDir)
  await enforced.setPolicy('srv-mcp', {
    allowedTools: ['read_*'],
    allowedEgressFields: ['query'],
    egressMode: 'strip',
    timeoutMs: 1000,
    circuitBreaker: { failureThreshold: 2, cooldownMs: 5000 },
  })
  let calls = 0
  await assert.rejects(
    runWithBridgePolicy(enforced, { serverId: 'srv-mcp', toolName: 'delete_repo', args: { query: 'x' } }, async () => {
      calls += 1
      return { isError: false }
    }),
    /BRIDGE_POLICY_TOOL_NOT_IN_ALLOWLIST/,
  )
  assert.equal(calls, 0, 'denied call must not reach the bridge')
  let received: Record<string, unknown> | null = null
  const strippedResult = await runWithBridgePolicy(
    enforced,
    { serverId: 'srv-mcp', toolName: 'read_issues', args: { query: 'bugs', internal: canary } },
    async (sanitized) => {
      calls += 1
      received = sanitized
      return { isError: false, text: 'ok' }
    },
  )
  assert.equal(strippedResult.text, 'ok')
  assert.deepEqual(received, { query: 'bugs' })
  assert.equal(JSON.stringify(received).includes(canary), false)
  await assert.rejects(
    runWithBridgePolicy(enforced, { serverId: 'srv-mcp', toolName: 'read_issues', args: { query: 'x' } }, async () => {
      throw new Error('upstream down')
    }),
    /upstream down/,
  )
  await assert.rejects(
    runWithBridgePolicy(enforced, { serverId: 'srv-mcp', toolName: 'read_issues', args: { query: 'y' } }, async () => {
      throw new Error('upstream down again')
    }),
    /upstream down again/,
  )
  await assert.rejects(
    runWithBridgePolicy(enforced, { serverId: 'srv-mcp', toolName: 'read_issues', args: { query: 'z' } }, async () => ({ isError: false })),
    /BRIDGE_POLICY_CIRCUIT_OPEN/,
  )

  // 7. Console API and live MCP bridge calls must share one policy store instance
  // (policies persist on disk, but call budgets and circuit state are in memory).
  const serverSource = readServerSource(fileURLToPath(new URL('../server.ts', import.meta.url)))
  const runtimeSource = await readFile(new URL('../agent-env-mcp-server/src/runtime.ts', import.meta.url), 'utf8')
  assert.equal(/new BridgePolicyStore\(/.test(serverSource), false, 'console routes must reuse stores.bridgePolicyStore')
  assert.equal((runtimeSource.match(/new BridgePolicyStore\(/g) ?? []).length, 1, 'runtime must construct exactly one shared BridgePolicyStore')
  console.log('PASS bridge-policy tests (wildcards, egress canary reject/strip, allowlist/deny precedence, budget 429, circuit breaker, persistence, health, shared store wiring)')
} finally {
  await rm(tempDir, { recursive: true, force: true })
}
