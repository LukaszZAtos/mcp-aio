/**
 * Argument-aware policy rules (HOOKS-ON-ARGS-1, faza 2 planu `docs/ecc-parity-plan.md`).
 *
 * The policy gate could already match a tool name and a coarse condition (mutating HTTP,
 * workspace writes, git mutations). That is not enough for the rules an operator actually
 * wants: "deny fs_write" also blocks the legitimate write to a test fixture, so the rule
 * either stops being used or the operator starts approving everything by hand.
 *
 * `argPattern` closes that gap: a rule is tested against the canonical JSON of the call
 * arguments. The checks below pin the failure modes that matter:
 *   - a pattern matches only the arguments it names, and the same call always produces the
 *     same signature (key order must not change the verdict);
 *   - an invalid expression never matches and is rejected at write time, so a broken rule
 *     can neither start denying unrelated calls nor sit in the list looking armed;
 *   - a non-matching rule falls through to the next rule instead of short-circuiting.
 *
 * Run from console/:
 *   npx tsx tests/policy-hooks-arg-pattern.test.ts
 */
import assert from 'node:assert/strict'
import { mkdtemp } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { PolicyStore, argsSignature, validateArgPattern, type ToolPolicyRule } from '../agent-env-mcp-server/src/store/policies.js'

function rule(overrides: Partial<ToolPolicyRule> & { id: string }): Omit<ToolPolicyRule, 'updatedAt'> {
  return {
    toolPattern: 'fs_write',
    riskLevel: 'high',
    action: 'deny',
    description: 'test rule',
    ...overrides,
  } as Omit<ToolPolicyRule, 'updatedAt'>
}

async function main(): Promise<void> {
  const home = await mkdtemp(join(tmpdir(), 'policy-hooks-'))
  const store = new PolicyStore(join(home, 'policies.json'), join(home, 'approvals.json'))
  await store.init()

  // 1. Canonical signature: key order does not change the verdict, nested objects included.
  assert.equal(
    argsSignature({ path: 'a.txt', nested: { b: 1, a: 2 } }),
    argsSignature({ nested: { a: 2, b: 1 }, path: 'a.txt' }),
    'the same call must produce the same signature regardless of key order',
  )
  assert.notEqual(argsSignature({ path: 'a.txt' }), argsSignature({ path: 'b.txt' }))
  assert.equal(argsSignature(undefined), '{}')

  // 2. Pattern validation: compile errors are reported, empty and over-long rejected.
  assert.equal(validateArgPattern('"\\.env"'), null)
  assert.match(String(validateArgPattern('([unclosed')), /not a valid regular expression/)
  assert.match(String(validateArgPattern('   ')), /cannot be empty/)
  assert.match(String(validateArgPattern('a'.repeat(401))), /longer than 400/)

  // 3. The rule matches only the arguments it names.
  const rules: ToolPolicyRule[] = [
    { ...rule({ id: 'env-write', argPattern: '"\\.env"' }), updatedAt: '2026-01-01T00:00:00.000Z' },
    { ...rule({ id: 'catch-all', toolPattern: '*', riskLevel: 'low', action: 'allow', description: 'rest' }), updatedAt: '2026-01-01T00:00:00.000Z' },
  ]
  const denied = store.evaluateRulesPure(rules, 'fs_write', { path: '.env', content: 'SECRET=1' })
  assert.equal(denied.action, 'deny')
  assert.equal(denied.rule.id, 'env-write')

  const allowed = store.evaluateRulesPure(rules, 'fs_write', { path: 'src/app.ts', content: 'x' })
  assert.equal(allowed.action, 'allow', 'a rule with a pattern must not deny calls that do not match it')
  assert.equal(allowed.rule.id, 'catch-all')

  // 4. Matching is on the whole canonical JSON, so a value anywhere in the args counts —
  //    including a nested one, which is where paths usually hide.
  const nestedRules: ToolPolicyRule[] = [
    { ...rule({ id: 'nested-env', argPattern: '\\.env' }), updatedAt: '2026-01-01T00:00:00.000Z' },
    { ...rule({ id: 'catch-all', toolPattern: '*', riskLevel: 'low', action: 'allow', description: 'rest' }), updatedAt: '2026-01-01T00:00:00.000Z' },
  ]
  assert.equal(store.evaluateRulesPure(nestedRules, 'fs_write', { plan: { target: '.env.local' } }).rule.id, 'nested-env')

  // 5. A broken expression read from a hand-edited file never matches: the call falls through
  //    instead of being denied (or worse, allowed by a rule that looks like a deny).
  const brokenRules: ToolPolicyRule[] = [
    { ...rule({ id: 'broken', argPattern: '([unclosed' }), updatedAt: '2026-01-01T00:00:00.000Z' },
    { ...rule({ id: 'catch-all', toolPattern: '*', riskLevel: 'low', action: 'allow', description: 'rest' }), updatedAt: '2026-01-01T00:00:00.000Z' },
  ]
  assert.equal(store.evaluateRulesPure(brokenRules, 'fs_write', { path: '.env' }).rule.id, 'catch-all')

  // 6. Write-time validation: upsert refuses a rule that could never work, so it cannot be
  //    stored looking armed.
  await assert.rejects(
    () => store.upsertRule(rule({ id: 'bad-pattern', argPattern: '([unclosed' })),
    /not a valid regular expression/,
  )

  // 7. Round trip through the file: the pattern survives, and evaluation agrees with it.
  await store.upsertRule(rule({ id: 'env-write', argPattern: '"\\.env"' }))
  const listed = await store.listRules()
  const saved = listed.find((item) => item.id === 'env-write')
  assert.equal(saved?.argPattern, '"\\.env"')
  const evaluated = await store.evaluateToolCall('fs_write', { path: '.env' })
  assert.equal(evaluated.action, 'deny')
  assert.equal(evaluated.rule.id, 'env-write')
  const other = await store.evaluateToolCall('fs_write', { path: 'README.md' })
  assert.notEqual(other.rule.id, 'env-write', 'the saved rule must keep matching only its own arguments')

  // 8. argPattern composes with matchCondition instead of replacing it.
  const composed: ToolPolicyRule[] = [
    {
      ...rule({ id: 'http-env', toolPattern: 'http_request', argPattern: '"/admin"' }),
      matchCondition: 'http_mutating',
      updatedAt: '2026-01-01T00:00:00.000Z',
    },
    { ...rule({ id: 'catch-all', toolPattern: '*', riskLevel: 'low', action: 'allow', description: 'rest' }), updatedAt: '2026-01-01T00:00:00.000Z' },
  ]
  assert.equal(store.evaluateRulesPure(composed, 'http_request', { method: 'GET', url: '/admin' }).rule.id, 'catch-all')
  assert.equal(store.evaluateRulesPure(composed, 'http_request', { method: 'POST', url: '/admin' }).rule.id, 'http-env')
  assert.equal(
    store.evaluateRulesPure(composed, 'http_request', { method: 'POST', url: '/public' }).rule.id,
    'catch-all',
  )

  // 9. The what-if simulator sees the same semantics, so a rule can be tested before saving.
  const simulated = await store.simulateWhatIf({
    draftRules: [rule({ id: 'draft-env', toolPattern: '*', argPattern: '\\.env' })],
    scenarios: [
      // A nested path keeps this scenario clear of both the rule saved in check 7 (it pins the
      // quoted bare `.env`) and the built-in destructive-delete rule (fs_delete).
      { label: 'env', tool: 'fs_write', args: { path: 'config/.env.production' } },
      { label: 'code', tool: 'fs_write', args: { path: 'src/app.ts' } },
    ],
  })
  assert.equal(simulated.scenarioOutcomes[0]?.hypothetical.action, 'deny')
  assert.equal(simulated.scenarioOutcomes[0]?.hypothetical.ruleId, 'draft-env')
  assert.equal(simulated.scenarioOutcomes[1]?.hypothetical.ruleId === 'draft-env', false)

  process.stdout.write('policy-hooks-arg-pattern: 9 checks passed\n')
}

main().catch((error) => {
  process.stderr.write(`TEST FAILURE: ${error instanceof Error ? (error.stack ?? error.message) : String(error)}\n`)
  process.exit(1)
})
