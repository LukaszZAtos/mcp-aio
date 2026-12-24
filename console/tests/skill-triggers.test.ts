/**
 * Skill triggers and deterministic resolution (SKILL-TRIGGERS-1, faza 4 planu
 * `docs/ecc-parity-plan.md`).
 *
 * An agent starting a task must choose which SKILL.md to load. Listing everything costs the
 * whole context; embedding search answers differently on every model change and cannot explain
 * itself. Trigger phrases plus a plain string matcher are cheap, inspectable and reproducible.
 *
 * Checks below pin what actually breaks in practice:
 *   - `triggers:` survives a save/read round trip and is merged with the ECC-compatible
 *     `when:` alias, lowercase and deduplicated;
 *   - resolution is deterministic and explainable (same input ⇒ same order, every point has a
 *     reason), and a trigger outranks a description word;
 *   - `git` does not match `digital`, stopwords do not match everything, and no match at all
 *     returns an empty list with a hint instead of a plausible-looking wrong skill.
 *
 * Run from console/:
 *   npx tsx tests/skill-triggers.test.ts
 */
import assert from 'node:assert/strict'
import { mkdtemp } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { resolveSkills, scoreSkill } from '../agent-env-mcp-server/src/lib/skill-resolve.js'
import { SkillStore, normalizeTriggers } from '../agent-env-mcp-server/src/store/skills.js'

type ResolvableSkill = { name: string; slug: string; description: string; triggers: string[] }

function skill(name: string, triggers: string[], description = ''): ResolvableSkill {
  return { name, slug: name.toLowerCase().replace(/\s+/g, '-'), description, triggers }
}

async function main(): Promise<void> {
  // 1. Trigger normalization: lowercase, trimmed, deduplicated, bounded.
  assert.deepEqual(normalizeTriggers(['Deploy', ' deploy ', 'CI/CD']), ['deploy', 'ci/cd'])
  assert.deepEqual(normalizeTriggers('alpha, beta,,alpha'), ['alpha', 'beta'])
  assert.deepEqual(normalizeTriggers(undefined), [])
  assert.equal(normalizeTriggers(Array.from({ length: 30 }, (_, i) => `t${i}`)).length, 20)
  assert.equal(normalizeTriggers(['x'.repeat(200)])[0]?.length, 80)

  // 2. Round trip through the store: `triggers:` is written, read back and merged with `when:`.
  const home = await mkdtemp(join(tmpdir(), 'skill-triggers-'))
  const store = new SkillStore(join(home, 'skills'))
  await store.init()
  const saved = await store.save({
    name: 'Deploy Runbook',
    description: 'Procedure for shipping a release safely',
    instructions: 'step one',
    overwrite: true,
    triggers: ['Deploy', 'release', 'deploy'],
  })
  assert.deepEqual(saved.record.triggers, ['deploy', 'release'])
  assert.deepEqual((await store.list())[0]?.triggers, ['deploy', 'release'])
  assert.deepEqual((await store.read('Deploy Runbook'))?.triggers, ['deploy', 'release'])

  // 3. Clearing triggers is possible, and an update that omits them keeps them.
  const kept = await store.save({
    name: 'Deploy Runbook',
    description: 'Procedure for shipping a release safely',
    instructions: 'step one, revised',
    overwrite: true,
  })
  assert.deepEqual(kept.record.triggers, ['deploy', 'release'], 'omitted triggers must not be silently cleared')
  const cleared = await store.save({
    name: 'Deploy Runbook',
    description: 'Procedure for shipping a release safely',
    instructions: 'step one, revised again',
    overwrite: true,
    triggers: [],
  })
  assert.deepEqual(cleared.record.triggers, [])

  // 4. A trigger outranks a description word for the same task.
  const registry: ResolvableSkill[] = [
    skill('Incident Triage', ['incident', 'outage'], 'runbook for on-call engineers'),
    skill('Release Notes', [], 'write release notes for a changelog'),
  ]
  const resolved = resolveSkills(registry, 'write release notes for the outage incident')
  assert.equal(resolved.matches[0]?.slug, 'incident-triage', 'trigger hits must outrank description hits')
  assert.ok(resolved.matches[0]?.matched.some((reason) => reason.startsWith('trigger:')))
  assert.equal(resolved.matches[1]?.slug, 'release-notes')
  assert.equal(resolved.matches[0]?.score > (resolved.matches[1]?.score ?? 0), true)

  // 5. Determinism: same input, same order; ties break on name, not on input order.
  const a = resolveSkills(registry, 'release notes outage incident')
  const b = resolveSkills([...registry].reverse(), 'release notes outage incident')
  assert.deepEqual(
    a.matches.map((m) => m.slug),
    b.matches.map((m) => m.slug),
  )

  // 6. Boundary and stopword handling: `git` is not inside `digital`, stopwords match nothing.
  const boundaries: ResolvableSkill[] = [skill('Git Hygiene', ['git'])]
  assert.equal(scoreSkill(boundaries[0]!, 'make the digital dashboard faster').score, 0)
  assert.equal(scoreSkill(boundaries[0]!, 'clean up git history').score > 0, true)
  assert.deepEqual(resolveSkills(boundaries, 'the and for with').matches, [])

  // 7. No match is reported as no match, with a hint, not as a plausible wrong skill.
  const none = resolveSkills(registry, 'translate the invoice into German')
  assert.deepEqual(none.matches, [])
  assert.match(String(none.hint), /skill_semantic_search/)

  // 8. Limit is honoured and the threshold is reported, so a caller can reason about it.
  const many = Array.from({ length: 8 }, (_, i) => skill(`Runner ${i}`, ['deploy']))
  const limited = resolveSkills(many, 'deploy the release candidate', { limit: 3 })
  assert.equal(limited.matches.length, 3)
  assert.equal(limited.threshold, 5)
  const lowered = resolveSkills([skill('Notes', [], 'changelog writing')], 'write a changelog', { minScore: 1 })
  assert.equal(lowered.matches.length, 1, 'a lower threshold lets description-only matches through')

  // 9. Empty task does not pretend to resolve anything.
  const empty = resolveSkills(registry, '   ')
  assert.deepEqual(empty.matches, [])
  assert.match(String(empty.hint), /Empty task/)

  process.stdout.write('skill-triggers: 9 checks passed\n')
}

main().catch((error) => {
  process.stderr.write(`TEST FAILURE: ${error instanceof Error ? (error.stack ?? error.message) : String(error)}\n`)
  process.exit(1)
})
