/**
 * Shadow rules: the `observe` action (POLICY-OBSERVE-1, domknięcie fazy 2 planu
 * `docs/ecc-parity-plan.md`).
 *
 * A gate has two bad states: too loose to stop the incident, or so tight that people approve
 * everything to keep working. Neither shows up until it matters. `observe` is the third option —
 * the rule records what it *would* have blocked on real traffic while the call still runs, so a
 * rule can be tuned against reality before it starts refusing work.
 *
 * Checks below pin the properties that make the mode trustworthy:
 *   - evaluation reports `observe` and never blocks, but keeps the rule that matched so the record
 *     names it;
 *   - strictness ordering puts `observe` above `allow` and below `require_approval`, so the write
 *     guard cannot silently turn a blocking rule into a shadow one;
 *   - the what-if simulator shows the same verdict before anything is saved.
 *
 * Run from console/:
 *   npx tsx tests/policy-observe.test.ts
 */
import assert from 'node:assert/strict'
import { mkdtemp } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { PolicyStore, isWeakening, type ToolPolicyRule } from '../agent-env-mcp-server/src/store/policies.js'

function rule(overrides: Partial<ToolPolicyRule> & { id: string }): ToolPolicyRule {
  return {
    toolPattern: 'fs_write',
    riskLevel: 'medium',
    action: 'observe',
    description: 'watch writes to secrets before blocking them',
    matchCondition: 'always',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  }
}

async function main(): Promise<void> {
  const home = await mkdtemp(join(tmpdir(), 'policy-observe-'))
  const store = new PolicyStore(join(home, 'policies.json'), join(home, 'approvals.json'))
  await store.init()

  // 1. An observe rule matches, reports its own action, and names itself so the record is useful.
  const rules: ToolPolicyRule[] = [
    rule({ id: 'watch-env', argPattern: '\\.env' }),
    rule({ id: 'catch-all', toolPattern: '*', riskLevel: 'low', action: 'allow' }),
  ]
  const verdict = store.evaluateRulesPure(rules, 'fs_write', { path: 'config/.env.production' })
  assert.equal(verdict.action, 'observe')
  assert.equal(verdict.rule.id, 'watch-env')
  assert.notEqual(verdict.paramsHash.length, 0, 'the record needs a parameter digest')

  // 2. It does not swallow later rules: a non-matching call still falls through to allow.
  assert.equal(store.evaluateRulesPure(rules, 'fs_write', { path: 'src/app.ts' }).action, 'allow')

  // 3. A deny rule earlier in the list still denies — observe is a shadow, not an override.
  const withDeny: ToolPolicyRule[] = [
    rule({ id: 'hard-deny', action: 'deny' }),
    rule({ id: 'watch-env', argPattern: '\\.env' }),
  ]
  assert.equal(store.evaluateRulesPure(withDeny, 'fs_write', { path: '.env' }).action, 'deny')

  // 4. Strictness: observe sits between allow and require_approval, so a blocking rule cannot be
  //    quietly downgraded to a shadow one, and an observe rule may still be hardened.
  const current = rule({ id: 'watch-env' })
  assert.equal(isWeakening(current, { action: 'allow', toolPattern: 'fs_write' }), true)
  assert.equal(isWeakening(current, { action: 'require_approval', toolPattern: 'fs_write' }), false)
  assert.equal(isWeakening(current, { action: 'deny', toolPattern: 'fs_write' }), false)
  const blocking = rule({ id: 'hard-deny', action: 'deny' })
  assert.equal(isWeakening(blocking, { action: 'observe', toolPattern: 'fs_write' }), true)
  assert.equal(
    isWeakening(current, { action: 'observe', toolPattern: 'fs_*' }),
    true,
    'changing the tool pattern is a different rule, not a hardening',
  )

  // 5. A shadow rule can be saved through the agent path and survives a restart.
  const saved = await store.upsertAgentRule({
    id: 'watch-env',
    toolPattern: 'fs_write',
    riskLevel: 'medium',
    action: 'observe',
    description: 'watch writes to secrets before blocking them',
    matchCondition: 'always',
    argPattern: '\\.env',
  })
  assert.equal(saved.action, 'observe')
  const reopened = new PolicyStore(join(home, 'policies.json'), join(home, 'approvals.json'))
  await reopened.init()
  const fromDisk = (await reopened.listRules()).find((item) => item.id === 'watch-env')
  assert.equal(fromDisk?.action, 'observe')
  assert.equal(fromDisk?.argPattern, '\\.env')

  // 6. The write guard stops the dangerous direction: a built-in deny cannot become a shadow rule.
  await assert.rejects(
    () =>
      reopened.upsertAgentRule({
        id: 'pol_destructive_delete',
        toolPattern: 'fs_delete,skill_delete,memory_delete,sandbox_reset,app_remove,secret_remove,snapshot_restore',
        riskLevel: 'high',
        action: 'observe',
        description: 'try to turn the floor into a shadow rule',
        matchCondition: 'always',
      }),
    /may harden it, not relax it/,
  )

  // 7. The simulator previews the shadow verdict before the rule is saved anywhere.
  const simulated = await store.simulateWhatIf({
    draftRules: [
      {
        id: 'draft-watch',
        // A different tool than the saved rule, so the preview shows the draft and not the rule
        // that is already live.
        toolPattern: 'fs_edit',
        riskLevel: 'medium',
        action: 'observe',
        description: 'preview of a shadow rule',
        matchCondition: 'always',
        argPattern: '\\.env',
      },
    ],
    scenarios: [{ label: 'env', tool: 'fs_edit', args: { path: 'config/.env.local' } }],
  })
  const outcome = simulated.scenarioOutcomes[0]
  assert.equal(outcome?.hypothetical.action, 'observe')
  assert.equal(outcome?.hypothetical.ruleId, 'draft-watch')
  assert.notEqual(outcome?.live.ruleId, 'draft-watch', 'the draft is hypothetical until it is saved')

  process.stdout.write('policy-observe: 7 checks passed\n')
}

main().catch((error) => {
  process.stderr.write(`TEST FAILURE: ${error instanceof Error ? (error.stack ?? error.message) : String(error)}\n`)
  process.exit(1)
})
