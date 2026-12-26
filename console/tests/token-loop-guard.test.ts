import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { Client } from '@modelcontextprotocol/client'
import { InMemoryTransport } from '@modelcontextprotocol/server'

import { config as baseConfig } from '../agent-env-mcp-server/src/config.js'
import { resolveTokenLoopRef, TokenLoopGuard } from '../agent-env-mcp-server/src/lib/token-loop-guard.js'
import { buildMcpServerInstance, createUnifiedStores } from '../agent-env-mcp-server/src/runtime.js'

const tempDir = await mkdtemp(join(tmpdir(), 'token-loop-guard-'))
try {
  const guard = new TokenLoopGuard(tempDir)
  const rawTokenId = 'secret-raw-token-id-xyz-999'
  const rawArgPayload = 'PRIVATE_ARGUMENT_CANARY_12345'
  const t0 = 1_700_000_000_000

  // 1. Configure custom policy & verify disk persistence across fresh instances.
  await guard.setPolicy(rawTokenId, {
    windowMs: 10_000,
    maxIdenticalCallsInWindow: 3,
    maxConsecutiveErrors: 3,
    cooldownMs: 5_000,
  })
  const reloaded = new TokenLoopGuard(tempDir)
  const loadedPolicy = await reloaded.getPolicy(rawTokenId)
  assert.equal(loadedPolicy.maxIdenticalCallsInWindow, 3)
  assert.equal(loadedPolicy.maxConsecutiveErrors, 3)
  assert.equal(loadedPolicy.cooldownMs, 5_000)

  // 2. Identical (tool, args) loop detection: 3 pass, 4th trips identical_call_loop.
  for (let i = 0; i < 3; i++) {
    const pre = await reloaded.checkBeforeCall({
      tokenId: rawTokenId,
      tool: 'memory_search',
      args: { query: rawArgPayload },
      nowMs: t0 + i * 500,
    })
    assert.equal(pre.allowed, true)
    await reloaded.recordCallResult({
      tokenId: rawTokenId,
      tool: 'memory_search',
      args: { query: rawArgPayload },
      ok: true,
      nowMs: t0 + i * 500,
    })
  }
  const tripped = await reloaded.checkBeforeCall({
    tokenId: rawTokenId,
    tool: 'memory_search',
    args: { query: rawArgPayload },
    nowMs: t0 + 2_000,
  })
  assert.equal(tripped.allowed, false)
  assert.equal(tripped.code, 'identical_call_loop')
  assert.ok(tripped.retryAfterMs > 0)

  // Cooldown blocks even distinct args while active.
  const cooldownBlocked = await reloaded.checkBeforeCall({
    tokenId: rawTokenId,
    tool: 'task_list',
    args: { filter: 'different' },
    nowMs: t0 + 3_000,
  })
  assert.equal(cooldownBlocked.allowed, false)
  assert.equal(cooldownBlocked.code, 'loop_cooldown_active')

  // Snapshot redacts token IDs and never stores raw args.
  const snap = await reloaded.snapshot(t0 + 3_000)
  assert.equal(snap.trippedTokens, 1)
  const snapJson = JSON.stringify(snap)
  assert.equal(snapJson.includes(rawTokenId), false)
  assert.equal(snapJson.includes(rawArgPayload), false)
  assert.ok(snap.entries[0]?.tokenRef.startsWith('tok_'))

  // After cooldown elapses, distinct args are allowed again.
  const recovered = await reloaded.checkBeforeCall({
    tokenId: rawTokenId,
    tool: 'task_list',
    args: { filter: 'fresh' },
    nowMs: t0 + 8_000,
  })
  assert.equal(recovered.allowed, true)

  // 2b. Operator routes and panels address tokens by the redacted tokenRef from
  // snapshot(). Using that ref must reach the same bucket as the raw token id,
  // not a second bucket keyed by hashing the ref again.
  const refTokenId = 'ref-route-token-id'
  await reloaded.setPolicy(refTokenId, {
    windowMs: 60_000,
    maxIdenticalCallsInWindow: 2,
    maxConsecutiveErrors: 5,
    cooldownMs: 10_000,
  })
  await reloaded.recordCallResult({ tokenId: refTokenId, tool: 'task_list', args: {}, ok: true, nowMs: t0 + 9_000 })
  await reloaded.recordCallResult({ tokenId: refTokenId, tool: 'task_list', args: {}, ok: true, nowMs: t0 + 9_100 })
  const refList = await reloaded.snapshot(t0 + 9_200)
  const refEntry = refList.entries.find((entry) => resolveTokenLoopRef(refTokenId) === entry.tokenRef)
  assert.ok(refEntry, 'snapshot lists the ref hashed from the raw token id')
  assert.equal(resolveTokenLoopRef(refEntry.tokenRef), refEntry.tokenRef, 'a tokenRef is used as-is')
  assert.equal(refEntry.recentCallCount, 2)
  const refStatus = await reloaded.getStatus(refEntry.tokenRef, t0 + 9_200)
  assert.equal(refStatus.recentCallCount, 2, 'getStatus by tokenRef reads the live bucket')
  await reloaded.resetToken(refEntry.tokenRef)
  const refAfterReset = await reloaded.getStatus(refTokenId, t0 + 9_300)
  assert.equal(refAfterReset.recentCallCount, 0, 'resetToken by tokenRef clears the live bucket')
  await reloaded.setPolicy(refEntry.tokenRef, { enabled: false })
  const policyByRef = await reloaded.getPolicy(refTokenId)
  assert.equal(policyByRef.enabled, false, 'setPolicy by tokenRef updates the policy seen by the raw id')
  const refSnap = await reloaded.snapshot(t0 + 9_300)
  assert.equal(refSnap.entries.filter((entry) => entry.recentCallCount === 2).length, 0)
  assert.equal(refSnap.entries.filter((entry) => entry.tokenRef === refEntry.tokenRef).length, 1, 'tokenRef operations do not add a second entry')

  // 3. Consecutive error loop detection & ok:true reset.
  const errToken = 'err-token-id-abc'
  await reloaded.setPolicy(errToken, { maxConsecutiveErrors: 3, maxIdenticalCallsInWindow: 10, cooldownMs: 4_000 })
  await reloaded.recordCallResult({ tokenId: errToken, tool: 't1', args: { i: 1 }, ok: false, nowMs: t0 })
  await reloaded.recordCallResult({ tokenId: errToken, tool: 't2', args: { i: 2 }, ok: false, nowMs: t0 + 100 })
  // One success resets consecutiveErrors to 0.
  const resetByOk = await reloaded.recordCallResult({ tokenId: errToken, tool: 't3', args: { i: 3 }, ok: true, nowMs: t0 + 200 })
  assert.equal(resetByOk.consecutiveErrors, 0)

  await reloaded.recordCallResult({ tokenId: errToken, tool: 't4', args: { i: 4 }, ok: false, nowMs: t0 + 300 })
  await reloaded.recordCallResult({ tokenId: errToken, tool: 't5', args: { i: 5 }, ok: false, nowMs: t0 + 400 })
  const errTrip = await reloaded.recordCallResult({ tokenId: errToken, tool: 't6', args: { i: 6 }, ok: false, nowMs: t0 + 500 })
  assert.equal(errTrip.allowed, false)
  assert.equal(errTrip.code, 'consecutive_error_loop')

  // Operator reset clears trip immediately and reports the persisted policy.
  const cleared = await reloaded.resetToken(errToken)
  assert.equal(cleared.tripped, false)
  assert.equal(cleared.policy.maxConsecutiveErrors, 3)
  assert.equal(cleared.policy.maxIdenticalCallsInWindow, 10)
  assert.equal(cleared.policy.cooldownMs, 4_000)
  const afterReset = await reloaded.checkBeforeCall({ tokenId: errToken, tool: 't7', args: {}, nowMs: t0 + 600 })
  assert.equal(afterReset.allowed, true)

  // 4. Disabled policy bypasses checks.
  await reloaded.setPolicy(errToken, { enabled: false })
  await reloaded.recordCallResult({ tokenId: errToken, tool: 't8', args: {}, ok: false, nowMs: t0 + 700 })
  await reloaded.recordCallResult({ tokenId: errToken, tool: 't8', args: {}, ok: false, nowMs: t0 + 710 })
  await reloaded.recordCallResult({ tokenId: errToken, tool: 't8', args: {}, ok: false, nowMs: t0 + 720 })
  const bypassed = await reloaded.checkBeforeCall({ tokenId: errToken, tool: 't8', args: {}, nowMs: t0 + 730 })
  assert.equal(bypassed.allowed, true)

  // Errors and identical calls recorded while disabled do not survive re-enabling.
  await reloaded.recordCallResult({ tokenId: errToken, tool: 't8', args: {}, ok: false, nowMs: t0 + 740 })
  await reloaded.recordCallResult({ tokenId: errToken, tool: 't8', args: {}, ok: false, nowMs: t0 + 750 })
  await reloaded.recordCallResult({ tokenId: errToken, tool: 't8', args: {}, ok: false, nowMs: t0 + 760 })
  await reloaded.setPolicy(errToken, { enabled: true })
  const reenabled = await reloaded.checkBeforeCall({ tokenId: errToken, tool: 't8', args: {}, nowMs: t0 + 770 })
  assert.equal(reenabled.allowed, true, 'disabling clears counts instead of tripping after re-enable')
  assert.equal(reenabled.consecutiveErrors, 0)
  assert.equal(reenabled.identicalCallsInWindow, 0)

  console.log('PASS token-loop-guard tests (identical loop, error loop, ok reset, cooldown, resetToken, disabled bypass, persistence, redaction, tokenRef addressing)')

  // 5. End-to-end live MCP tools/call enforcement through buildMcpServerInstance.
  const mcpHome = join(tempDir, 'mcp-home')
  const stores = await createUnifiedStores({
    ...baseConfig,
    home: mcpHome,
    workspaceDir: mcpHome,
    sandboxDir: join(mcpHome, 'sandbox'),
    tokensFile: join(mcpHome, 'tokens.json'),
    secretsFile: join(mcpHome, 'secrets.json'),
    mcpBridgeFile: join(mcpHome, 'mcp-bridge.json'),
    policiesFile: join(mcpHome, 'policies.json'),
    approvalsFile: join(mcpHome, 'approvals.json'),
    tasksFile: join(mcpHome, 'tasks.json'),
    sourcesFile: join(mcpHome, 'sources.json'),
    appsFile: join(mcpHome, 'apps.json'),
    graphFile: join(mcpHome, 'graph.json'),
    embeddingsFile: join(mcpHome, 'embeddings.json'),
    reflectionsFile: join(mcpHome, 'reflections.json'),
    outcomesFile: join(mcpHome, 'outcomes.jsonl'),
  })
  const liveTokenId = 'mcp-loop-test-token'
  await stores.tokenLoopGuard.setPolicy(liveTokenId, {
    enabled: true,
    windowMs: 60_000,
    maxIdenticalCallsInWindow: 2,
    maxConsecutiveErrors: 5,
    cooldownMs: 30_000,
  })
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair()
  const { server } = buildMcpServerInstance(stores, {
    enforcePolicyGates: false,
    mrtr: { profileId: 'minimal', tokenId: liveTokenId },
  })
  const client = new Client({ name: 'loop-guard-test', version: baseConfig.version })
  try {
    await server.connect(serverTransport)
    await client.connect(clientTransport)

    const call1 = await client.callTool({ name: 'task_list', arguments: {} })
    assert.equal(Boolean(call1.isError), false, '1st call should pass')
    const call2 = await client.callTool({ name: 'task_list', arguments: {} })
    assert.equal(Boolean(call2.isError), false, '2nd call should pass')
    const call3 = await client.callTool({ name: 'task_list', arguments: {} })
    assert.equal(call3.isError, true, '3rd identical call should be hard-stopped by loop guard')
    const text3 = JSON.stringify(call3)
    assert.match(text3, /identical_call_loop|Loop guard/i)
    assert.match(text3, /RATE_LIMITED/)

    const status = await stores.tokenLoopGuard.getStatus(liveTokenId)
    assert.equal(status.tripped, true)

    stores.tokenLoopGuard.resetToken(liveTokenId)
    const afterResetCall = await client.callTool({ name: 'task_list', arguments: {} })
    assert.equal(Boolean(afterResetCall.isError), false, 'call after operator reset should succeed')
  } finally {
    await client.close().catch(() => {})
    await server.close().catch(() => {})
    await stores.traces.waitForPending().catch(() => {})
  }
  console.log('PASS token-loop-guard live MCP tools/call enforcement test')
} finally {
  await rm(tempDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
}
