/**
 * Concurrency groups are what decide whether a run is allowed to finish.
 *
 * GitHub keeps at most one running and one pending run per group. Two workflows
 * that end up in the same group cancel each other; a group keyed by commit gives
 * every push a run of its own, which is right for a workflow that writes a file
 * and wrong for one that only reports on the tree.
 *
 * On 26-27 December 2026 `main` took 306 commits in 37 hours. 112 of them started
 * a `CI` run, the median gap between them was 5.9 minutes and a run takes about
 * 9.5, so most of those runs were work nobody was waiting for while pull
 * requests sat queued. `ci.yml` now replaces a superseded main push. This test is
 * the guard around that decision: a workflow may keep one run per commit only
 * when it says in the block why, and no two workflows may share a group unless
 * it is a shared resource they say out loud.
 *
 * Run from console/:
 *   npx tsx tests/ci-concurrency-groups.test.ts
 */
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import test from 'node:test'

const consoleRoot = join(dirname(fileURLToPath(import.meta.url)), '..')
const workflowsDir = join(consoleRoot, '..', '.github', 'workflows')

/** A `concurrency:` block: the group and the flag, plus the comment lines above them. */
function readBlock(text: string) {
  const lines = text.split('\n')
  const start = lines.findIndex((line) => line === 'concurrency:')
  if (start === -1) return null
  const group: string[] = []
  const comments: string[] = []
  let cancel: string | null = null
  for (const line of lines.slice(start + 1)) {
    if (line.trim().length === 0) break
    if (line.startsWith('  #')) comments.push(line.slice(4).trim())
    else if (line.startsWith('  group:')) group.push(line.slice('  group:'.length).trim())
    else if (line.startsWith('  cancel-in-progress:')) cancel = line.slice('  cancel-in-progress:'.length).trim()
    else if (!line.startsWith('  ')) break
  }
  return { group: group.join(' '), cancel, comments, text: lines.slice(start, start + 40).join('\n') }
}

const workflows = readdirSync(workflowsDir)
  .filter((name) => name.endsWith('.yml') || name.endsWith('.yaml'))
  .sort()
  .map((name) => ({ name, source: readFileSync(join(workflowsDir, name), 'utf8') }))

test('every concurrency block names a group and a flag', () => {
  const broken: string[] = []
  for (const { name, source } of workflows) {
    const block = readBlock(source)
    if (!block) continue
    if (!block.group) broken.push(`${name}: no group`)
    if (!block.cancel) broken.push(`${name}: no cancel-in-progress`)
  }
  assert.deepEqual(broken, [], 'a concurrency block must name a group and cancel-in-progress')
})

test('no two workflows can land in one group unless the block says which shared resource it is', () => {
  const offenders: string[] = []
  for (const { name, source } of workflows) {
    const block = readBlock(source)
    if (!block) continue
    if (block.group.includes('github.workflow')) continue
    if (block.comments.some((line) => line.toLowerCase().startsWith('shared resource:'))) continue
    offenders.push(`${name}: ${block.group}`)
  }
  assert.deepEqual(
    offenders,
    [],
    'a group without github.workflow lets another workflow cancel this one; say `# shared resource: <name>` if that is deliberate',
  )
})

test('a group keyed by commit says why it may not be superseded', () => {
  const offenders: string[] = []
  for (const { name, source } of workflows) {
    const block = readBlock(source)
    if (!block) continue
    if (!block.group.includes('github.sha')) continue
    if (block.comments.some((line) => line.toLowerCase().startsWith('per-commit:'))) continue
    offenders.push(`${name}: ${block.group}`)
  }
  assert.deepEqual(
    offenders,
    [],
    'one run per commit spends the runner pool on commits nobody waits for; say `# per-commit: <why this one must not be replaced>`',
  )
})

test('the code CI lets a newer main push replace the run it superseded', () => {
  const ci = workflows.find((workflow) => workflow.name === 'ci.yml')
  assert.ok(ci, 'ci.yml is gone')
  const block = readBlock(ci.source)
  assert.ok(block, 'ci.yml has no concurrency block')
  assert.ok(!block.group.includes('github.sha'), 'ci.yml is back to one group per commit on main')
  assert.ok(
    block.group.includes("github.event_name == 'push'") && block.group.includes("'main'"),
    'ci.yml does not pin a push to one group, so a superseded push keeps its own run',
  )
  assert.equal(block.cancel!, 'true', 'ci.yml does not cancel the run a newer main push supersedes')
})

test('a pull request still gets its own group on every workflow that runs one', () => {
  const offenders: string[] = []
  for (const { name, source } of workflows) {
    if (!/^\s{2}pull_request:/m.test(source)) continue
    const block = readBlock(source)
    if (!block) continue
    if (!block.group.includes('github.ref')) offenders.push(`${name}: ${block.group}`)
  }
  assert.deepEqual(offenders, [], 'two pull requests sharing a group would cancel each other')
})

test('CI covers stacked pull requests without building every branch push', () => {
  const source = workflows.find(({ name }) => name === 'ci.yml')!.source
  const push = source.match(/^  push:\n((?:    .*\n)+)/m)?.[1]
  const pr = source.match(/^  pull_request:\n((?:    .*\n)+)/m)?.[1]
  assert.ok(push && pr, 'expected explicit push and pull_request triggers')
  assert.match(push, /^    branches: \[main\]$/m)
  assert.doesNotMatch(pr, /^    branches(?:-ignore)?:/m)
  assert.match(pr, /^      - 'console\/\*\*'$/m)
  assert.equal(pr.trim(), push.slice(push.indexOf('paths:')).trim(), 'PR and push path filters diverged')
})

test('obsolete one-off push helper workflows stay removed', () => {
  assert.equal(workflows.some(({ name }) => name === 'fix-r487-push.yml'), false, 'fix-r487-push.yml is obsolete and must not return')
  const embeddedPatches = workflows.filter(({ source }) => source.includes('H4sIAAAA'))
  assert.deepEqual(embeddedPatches.map(({ name }) => name), [], 'workflows must not embed compressed patch payloads')
})
