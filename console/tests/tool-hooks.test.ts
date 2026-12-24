import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { evaluateToolHooks, ToolHookStore } from '../agent-env-mcp-server/src/lib/tool-hooks.js'

const tempDir = await mkdtemp(join(tmpdir(), 'tool-hooks-'))
try {
  const store = new ToolHookStore(tempDir)

  // 1. Pre-tool-call block rule with wildcard tool + argPattern.
  const rule = await store.upsert({
    id: 'block-rm-rf',
    name: 'Block destructive delete',
    phase: 'pre_tool_call',
    when: { tool: 'sandbox_*', argPattern: 'rm\\s+-rf' },
    action: 'block',
    reason: 'Destructive command blocked by hook',
  })
  assert.equal(rule.id, 'block-rm-rf')

  const blocked = await store.evaluate({
    phase: 'pre_tool_call',
    tool: 'sandbox_exec',
    args: { command: 'rm -rf /tmp/foo' },
  })
  assert.equal(blocked.decision, 'block')
  assert.equal(blocked.blockedBy?.id, 'block-rm-rf')
  assert.match(blocked.receiptSha256, /^[a-f0-9]{64}$/)

  const allowed = await store.evaluate({
    phase: 'pre_tool_call',
    tool: 'sandbox_exec',
    args: { command: 'ls -la' },
  })
  assert.equal(allowed.decision, 'allow')
  assert.equal(allowed.blockedBy, null)

  // 2. Post-tool-call never blocks retroactively even with action='block'.
  await store.upsert({
    id: 'post-obs',
    name: 'Observe post',
    phase: 'post_tool_call',
    when: { tool: 'fs_*' },
    action: 'block',
    reason: 'Audit only',
  })
  const postRes = await store.evaluate({
    phase: 'post_tool_call',
    tool: 'fs_write',
    resultStatus: 'ok',
  })
  assert.equal(postRes.decision, 'allow')
  assert.equal(postRes.matchedRules.length, 1)
  assert.match(postRes.receiptSha256, /^[a-f0-9]{64}$/)

  // 3. Invalid regex fails open (recorded in ruleErrors, never blocks).
  const failOpen = evaluateToolHooks(
    [
      {
        id: 'bad-regex',
        name: 'Broken rule',
        phase: 'pre_tool_call',
        enabled: true,
        when: { tool: '*', argPattern: '[unclosed' },
        action: 'block',
        reason: 'Should never block',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      },
    ],
    { phase: 'pre_tool_call', tool: 'fs_read', args: { path: 'a.txt' } },
  )
  assert.equal(failOpen.decision, 'allow')
  assert.equal(failOpen.ruleErrors.length, 1)
  assert.equal(failOpen.ruleErrors[0]!.id, 'bad-regex')

  // 3b. A catastrophic pattern fails open with an explicit ReDoS error.
  const unsafe = evaluateToolHooks(
    [
      {
        id: 'unsafe-regex',
        name: 'Unsafe rule',
        phase: 'pre_tool_call',
        enabled: true,
        when: { tool: '*', argPattern: '^(a+)+$' },
        action: 'block',
        reason: 'Should never block',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      },
    ],
    { phase: 'pre_tool_call', tool: 'fs_read', args: { path: 'a.txt' } },
  )
  assert.equal(unsafe.decision, 'allow')
  assert.equal(unsafe.ruleErrors.length, 1)
  assert.match(unsafe.ruleErrors[0]!.error, /Unsafe argPattern/)

  // 4. Reload persistence & delete.
  const reloaded = new ToolHookStore(tempDir)
  assert.equal((await reloaded.list()).length, 2)
  assert.equal(await reloaded.remove('block-rm-rf'), true)
  assert.equal(await reloaded.remove('block-rm-rf'), false)
  assert.equal((await reloaded.list()).length, 1)

  console.log('PASS tool-hooks tests (pre block, post observe receipt, fail-open regex, persistence, delete)')
} finally {
  await rm(tempDir, { recursive: true, force: true })
}
