/**
 * Audit trail for policy rule changes (POLICY-AUDIT-1, domknięcie fazy 2 planu
 * `docs/ecc-parity-plan.md`).
 *
 * Rule authoring through MCP closed a real gap, but it also created a new question: a rule list
 * shows an `allow` nobody remembers writing. The trace records the tool call; the outcome ledger
 * now records *what changed* — which rule, to what action, with which pattern, in which session.
 *
 * Checks below pin the three things that make such a trail trustworthy:
 *   - the entry carries enough to reconstruct the change after a restart;
 *   - a missing or broken ledger never fails the rule change itself (fail-open, and the caller
 *     gets a plain `false` instead of an exception);
 *   - a refusal is recorded too, because "somebody tried and was stopped" is exactly what an
 *     audit wants to see.
 *
 * Run from console/:
 *   npx tsx tests/policy-audit.test.ts
 */
import assert from 'node:assert/strict'
import { mkdtemp } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { recordPolicyChange } from '../agent-env-mcp-server/src/lib/policy-audit.js'
import { OutcomeStore } from '../agent-env-mcp-server/src/store/outcomes.js'
import { PolicyStore } from '../agent-env-mcp-server/src/store/policies.js'

const CONTEXT = { sessionId: 'sess-audit-1', agent: 'vibe' } as { sessionId: string; agent: string }

async function main(): Promise<void> {
  const home = await mkdtemp(join(tmpdir(), 'policy-audit-'))
  const outcomes = new OutcomeStore(join(home, 'outcomes.jsonl'))
  const policies = new PolicyStore(join(home, 'policies.json'), join(home, 'approvals.json'))
  await policies.init()

  // 1. A successful write is recorded with everything needed to reconstruct it later.
  const saved = await policies.upsertAgentRule({
    id: 'no_env_write',
    toolPattern: 'fs_write',
    riskLevel: 'high',
    action: 'deny',
    description: 'agent must not write secrets',
    matchCondition: 'always',
    argPattern: '\\.env',
  })
  const written = await recordPolicyChange(outcomes, CONTEXT, 'policy_rule_write', 'success', {
    ruleId: saved.id,
    action: saved.action,
    riskLevel: saved.riskLevel,
    toolPattern: saved.toolPattern,
    matchCondition: saved.matchCondition,
    argPattern: saved.argPattern ?? null,
    updatedAt: saved.updatedAt,
  })
  assert.equal(written, true, 'a healthy ledger accepts the entry')

  // 2. The stored entry keeps the who, the what and the why.
  const readBack = await outcomes.query({ kind: 'policy_rule_write' })
  assert.equal(readBack.records.length, 1)
  const entry = readBack.records[0]!
  assert.equal(entry.source, 'mcp')
  assert.equal(entry.outcome, 'success')
  assert.equal(entry.sessionId, 'sess-audit-1')
  assert.equal(entry.agent, 'vibe')
  assert.equal(entry.evidence.ruleId, 'no_env_write')
  assert.equal(entry.evidence.action, 'deny')
  assert.equal(entry.evidence.argPattern, '\\.env')
  assert.equal(typeof entry.at, 'string')

  // 3. A refusal is recorded as a failed change, not silently dropped.
  const rejected = await policies
    .upsertAgentRule({
      id: 'pol_destructive_delete',
      toolPattern: 'fs_delete,skill_delete,memory_delete,sandbox_reset,app_remove,secret_remove,snapshot_restore',
      riskLevel: 'low',
      action: 'allow',
      description: 'try to relax the floor',
      matchCondition: 'always',
    })
    .then(() => null)
    .catch((error: unknown) => (error instanceof Error ? error.message : String(error)))
  assert.match(String(rejected), /may harden it, not relax it/)
  await recordPolicyChange(outcomes, CONTEXT, 'policy_rule_write', 'failed', {
    ruleId: 'pol_destructive_delete',
    reason: rejected,
  })
  const failures = await outcomes.query({ kind: 'policy_rule_write', outcome: 'failed' })
  assert.equal(failures.records.length, 1)
  assert.match(String(failures.records[0]?.evidence.reason), /may harden it, not relax it/)

  // 4. A delete leaves its own kind and the removed shape behind.
  const removed = await policies.deleteRule('no_env_write')
  assert.equal(removed.deleted, true)
  const recordedDelete = await recordPolicyChange(outcomes, CONTEXT, 'policy_rule_delete', 'success', {
    ruleId: 'no_env_write',
    removed: removed.rule ? { action: removed.rule.action, toolPattern: removed.rule.toolPattern } : null,
  })
  assert.equal(recordedDelete, true)
  const deletes = await outcomes.query({ kind: 'policy_rule_delete' })
  assert.equal(deletes.records.length, 1)
  assert.deepEqual(deletes.records[0]?.evidence.removed, { action: 'deny', toolPattern: 'fs_write' })

  // 5. No ledger configured is not an error: the tool keeps working without one.
  assert.equal(await recordPolicyChange(undefined, CONTEXT, 'policy_rule_write', 'success', { ruleId: 'x' }), false)

  // 6. A ledger that cannot be written returns false instead of throwing.
  const brokenStore = new OutcomeStore(join(home, 'missing-dir', '\u0000bad', 'outcomes.jsonl'))
  const broken = await recordPolicyChange(brokenStore, CONTEXT, 'policy_rule_write', 'success', { ruleId: 'y' })
  assert.equal(broken, false, 'a broken ledger must not fail the rule change')

  // 7. Entries survive a restart, because the ledger is the file the audit bundle collects.
  const reopened = new OutcomeStore(join(home, 'outcomes.jsonl'))
  const afterRestart = await reopened.query({})
  assert.equal(afterRestart.records.length, 3, 'write, failed write and delete are all on disk')
  assert.deepEqual(
    afterRestart.records.map((record) => `${record.kind}:${record.outcome}`).sort(),
    ['policy_rule_delete:success', 'policy_rule_write:failed', 'policy_rule_write:success'],
  )

  process.stdout.write('policy-audit: 7 checks passed\n')
}

main().catch((error) => {
  process.stderr.write(`TEST FAILURE: ${error instanceof Error ? (error.stack ?? error.message) : String(error)}\n`)
  process.exit(1)
})
