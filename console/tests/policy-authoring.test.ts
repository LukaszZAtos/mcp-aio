/**
 * Rule authoring through the store API (POLICY-AUTHORING-1, domknięcie fazy 2 planu
 * `docs/ecc-parity-plan.md`).
 *
 * The policy gate could only be configured by hand-editing `.agent-env/policies.json`, so in
 * practice it stayed at the built-in defaults: an agent that noticed it was about to do
 * something risky had no way to write the rule that would have stopped it next time.
 *
 * Checks below pin the two failure modes that matter:
 *   - writing a rule cannot impersonate or delete the built-in `pol_*` safety floor (an agent
 *     could otherwise "fix" a blocking rule by deleting it or by reusing its id);
 *   - a rule written through the API behaves exactly like one in the file, and a rejected
 *     write leaves the store unchanged.
 *
 * Run from console/:
 *   npx tsx tests/policy-authoring.test.ts
 */
import assert from 'node:assert/strict'
import { mkdtemp, readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { PolicyStore, isSystemRuleId, isWeakening, validateArgPattern } from '../agent-env-mcp-server/src/store/policies.js'

async function main(): Promise<void> {
  const home = await mkdtemp(join(tmpdir(), 'policy-authoring-'))
  const policiesFile = join(home, 'policies.json')
  const store = new PolicyStore(policiesFile, join(home, 'approvals.json'))
  await store.init()

  // 1. The built-in floor is recognisable, so a guard can be expressed in one place.
  assert.equal(isSystemRuleId('pol_destructive_delete'), true)
  assert.equal(isSystemRuleId('my_env_rule'), false)

  // 2. A rule written through the API is stored, listed and enforced.
  const saved = await store.upsertRule({
    id: 'no_env_write',
    toolPattern: 'fs_write',
    riskLevel: 'high',
    action: 'deny',
    description: 'secrets must not be written by an agent',
    matchCondition: 'always',
    argPattern: '\\.env',
  })
  assert.equal(saved.id, 'no_env_write')
  assert.equal(saved.argPattern, '\\.env')
  const listed = await store.listRules()
  assert.equal(listed.filter((r) => r.id === 'no_env_write').length, 1)
  assert.equal(listed.at(-1)?.toolPattern, '*', 'the catch-all allow stays last')
  assert.equal(store.evaluateRulesPure(listed, 'fs_write', { path: 'app/.env.local' }).rule.id, 'no_env_write')
  assert.notEqual(store.evaluateRulesPure(listed, 'fs_write', { path: 'src/app.ts' }).rule.id, 'no_env_write')

  // 2b. The weakening predicate is exported, so a caller can explain the refusal.
  assert.equal(
    isWeakening(
      { id: 'r', toolPattern: 'fs_write', riskLevel: 'high', action: 'deny', description: 'd', matchCondition: 'always', updatedAt: '' },
      { action: 'allow', toolPattern: 'fs_write' },
    ),
    true,
  )
  assert.equal(
    isWeakening(
      { id: 'r', toolPattern: 'fs_write', riskLevel: 'low', action: 'allow', description: 'd', matchCondition: 'always', updatedAt: '' },
      { action: 'deny', toolPattern: 'fs_write' },
    ),
    false,
  )

  // 3. Upsert is idempotent per id: a second write updates in place instead of duplicating.
  await store.upsertRule({
    id: 'no_env_write',
    toolPattern: 'fs_write',
    riskLevel: 'high',
    action: 'require_approval',
    description: 'secrets need an operator',
    matchCondition: 'always',
  })
  const afterUpdate = await store.listRules()
  assert.equal(afterUpdate.filter((r) => r.id === 'no_env_write').length, 1)
  assert.equal(afterUpdate.find((r) => r.id === 'no_env_write')?.action, 'require_approval')
  assert.equal(
    afterUpdate.find((r) => r.id === 'no_env_write')?.argPattern,
    undefined,
    'dropping argPattern must actually drop it, not keep a stale pattern',
  )

  // 4. A built-in rule cannot be relaxed through the same API, only hardened.
  await assert.rejects(
    () =>
      store.upsertAgentRule({
        id: 'pol_destructive_delete',
        toolPattern: 'fs_delete,skill_delete,memory_delete,sandbox_reset,app_remove,secret_remove,snapshot_restore',
        riskLevel: 'low',
        action: 'allow',
        description: 'pretend deleting is safe',
        matchCondition: 'always',
      }),
    /may harden it, not relax it/,
  )
  assert.equal((await store.listRules()).find((r) => r.id === 'pol_destructive_delete')?.action, 'require_approval')
  // The admin path keeps the operator's freedom: an operator relaxing a rule on purpose is a
  // decision, and the compliance auditor is there to catch it afterwards.
  const relaxed = await store.upsertRule({
    id: 'pol_sandbox_exec',
    toolPattern: 'sandbox_exec',
    riskLevel: 'high',
    action: 'deny',
    description: 'operator hardens sandbox exec further',
    matchCondition: 'always',
  })
  assert.equal(relaxed.action, 'deny')
  // A custom id that merely looks built-in is the caller's business; the safety floor above
  // still runs first because built-in rules are ordered before operator rules.
  const custom = await store.upsertRule({
    id: 'pol_lookalike',
    toolPattern: 'fs_write',
    riskLevel: 'low',
    action: 'allow',
    description: 'custom rule with a built-in-looking id',
    matchCondition: 'always',
  })
  assert.equal(custom.id, 'pol_lookalike')
  assert.equal(
    store.evaluateRulesPure(await store.listRules(), 'fs_delete', { path: 'x' }).rule.id,
    'pol_destructive_delete',
    'a custom rule must never outrank the safety floor for the same call',
  )
  await store.deleteRule('pol_lookalike')

  // 5. Hardening an existing built-in rule is allowed (the id already belongs to the floor).
  const hardened = await store.upsertRule({
    id: 'pol_git_mutations',
    toolPattern: 'git_commit,git_branch',
    riskLevel: 'high',
    action: 'deny',
    description: 'hardened by the operator',
    matchCondition: 'always',
  })
  assert.equal(hardened.id, 'pol_git_mutations')
  assert.equal((await store.listRules()).find((r) => r.id === 'pol_git_mutations')?.action, 'deny')

  // 6. A broken expression is refused before it can sit in the list looking armed.
  assert.match(String(validateArgPattern('([oops')), /not a valid regular expression/)
  await assert.rejects(
    () =>
      store.upsertRule({
        id: 'broken_pattern',
        toolPattern: 'fs_write',
        riskLevel: 'medium',
        action: 'deny',
        description: 'broken on purpose',
        matchCondition: 'always',
        argPattern: '([oops',
      }),
    /not a valid regular expression/,
  )
  assert.equal((await store.listRules()).some((r) => r.id === 'broken_pattern'), false)

  // 7. Deleting an operator rule works and is reported honestly.
  const removed = await store.deleteRule('no_env_write')
  assert.equal(removed.deleted, true)
  assert.equal(removed.rule?.id, 'no_env_write')
  assert.equal((await store.listRules()).some((r) => r.id === 'no_env_write'), false)

  // 8. Deleting a built-in rule is refused; deleting an unknown id says "nothing happened".
  await assert.rejects(() => store.deleteRule('pol_destructive_delete'), /built in/)
  assert.equal((await store.listRules()).some((r) => r.id === 'pol_destructive_delete'), true)
  const missing = await store.deleteRule('never_existed')
  assert.deepEqual(missing, { deleted: false, rule: null })

  // 9. Writes go through the file, so a restart sees the same rules.
  const onDisk = JSON.parse(await readFile(policiesFile, 'utf8')) as { rules: Array<{ id: string }> }
  assert.equal(onDisk.rules.some((r) => r.id === 'no_env_write'), false)
  assert.equal(onDisk.rules.find((r) => r.id === 'pol_git_mutations') !== undefined, true)
  const reopened = new PolicyStore(policiesFile, join(home, 'approvals.json'))
  await reopened.init()
  assert.equal((await reopened.listRules()).find((r) => r.id === 'pol_git_mutations')?.action, 'deny')

  process.stdout.write('policy-authoring: 10 checks passed\n')
}

main().catch((error) => {
  process.stderr.write(`TEST FAILURE: ${error instanceof Error ? (error.stack ?? error.message) : String(error)}\n`)
  process.exit(1)
})
