/**
 * The console suites are one ordered plan of 87 commands
 * (`scripts/test-plan.mjs`), run whole by `npm test` and in four parts by CI.
 * That split is only safe while the plan is one list: a command that is listed
 * twice runs twice, a command that falls out of every part is never run again,
 * and a part that points past the end of the list runs nothing while CI says
 * green. This test is the guard around all three, plus the check that the parts
 * CI actually asks for are the parts this plan has.
 *
 * Run from console/:
 *   npx tsx tests/test-plan.test.ts
 */
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import test from 'node:test'

import { PLAN, SHARDS, shardCommands } from '../scripts/test-plan.mjs'

const consoleRoot = join(dirname(fileURLToPath(import.meta.url)), '..')
const repoRoot = join(consoleRoot, '..')

const packageJson = JSON.parse(readFileSync(join(consoleRoot, 'package.json'), 'utf8')) as {
  scripts: Record<string, string>
}
const workflow = readFileSync(join(repoRoot, '.github/workflows/ci.yml'), 'utf8')

test('every planned command is listed once, with no shell chaining', () => {
  assert.ok(PLAN.length > 60, `the plan holds ${PLAN.length} commands, which is fewer than the chain it replaced`)
  const seen = new Map<string, number>()
  PLAN.forEach((command, index) => {
    assert.equal(typeof command, 'string', `command ${index} is not a string`)
    assert.ok(command.trim().length > 0, `command ${index} is empty`)
    assert.ok(!command.includes('&&'), `command ${index} chains commands with &&: ${command}`)
    assert.ok(!command.includes('||'), `command ${index} chains commands with ||: ${command}`)
    assert.equal(seen.get(command), undefined, `command ${index} repeats an earlier one: ${command}`)
    seen.set(command, index)
  })
})

test('every file a planned command names exists', () => {
  const missing: string[] = []
  for (const command of PLAN) {
    for (const token of command.split(/\s+/)) {
      if (!/^(tests|scripts)\/[^\s]+\.(ts|mts|mjs|json)$/.test(token)) continue
      if (!existsSync(join(consoleRoot, token))) missing.push(`${token} (from: ${command})`)
    }
  }
  assert.deepEqual(missing, [], 'a planned command names a file that is not there')
})

test('the parts cover the plan exactly once, in range', () => {
  assert.ok(SHARDS.length > 1, 'a single part would not be a split')
  const seen = new Map<number, number>()
  SHARDS.forEach((indexes, position) => {
    assert.ok(indexes.length > 0, `part ${position + 1} runs nothing`)
    for (const index of indexes) {
      assert.ok(Number.isInteger(index), `part ${position + 1} holds a non-integer index: ${index}`)
      assert.ok(index >= 0 && index < PLAN.length, `part ${position + 1} points at ${index}, outside the plan`)
      const previous = seen.get(index)
      assert.equal(previous, undefined, `PLAN[${index}] is in part ${previous} and part ${position + 1}`)
      seen.set(index, position + 1)
    }
  })
  const unassigned = PLAN.map((_, index) => index).filter((index) => !seen.has(index))
  assert.deepEqual(unassigned, [], 'a planned command is in no part, so no job would run it')
})

test('each part keeps the plan order, so a failure reads the same as in one chain', () => {
  for (const [position, indexes] of SHARDS.entries()) {
    const sorted = [...indexes].sort((a, b) => a - b)
    assert.deepEqual(indexes, sorted, `part ${position + 1} lists its commands out of plan order`)
  }
})

test('npm test still runs the whole plan and test:shard runs one part', () => {
  assert.equal(
    packageJson.scripts.test,
    'node scripts/test-plan.mjs --shard all',
    'npm test must run the whole plan, not one part of it',
  )
  assert.equal(
    packageJson.scripts['test:shard'],
    'node scripts/test-plan.mjs --shard',
    'test:shard must forward the part number to the plan runner',
  )
})

test('the runner resolves every part to the commands it names', () => {
  // This is the failure a real run caught: the parts had become names while the
  // runner still read them as positions, so every shard threw before running a
  // single suite and CI went red in all four parts at once.
  SHARDS.forEach((commands, position) => {
    assert.deepEqual(shardCommands(position + 1), commands, `part ${position + 1} does not resolve to its own commands`)
  })
})

test('CI asks for exactly the parts this plan has', () => {
  const suites = workflow.slice(workflow.indexOf('\n  console-suites:\n'), workflow.indexOf('\n  memory-recall:\n'))
  assert.ok(suites.length > 0, 'the console-suites job is gone from the workflow')
  const matrix = /matrix:\n\s+shard: \[([^\]]+)\]/.exec(suites)
  assert.ok(matrix, 'the console-suites job has no shard matrix')
  const parts = matrix[1].split(',').map((value) => value.trim().replace(/^'|'$/g, ''))
  assert.deepEqual(
    parts,
    SHARDS.map((_, position) => String(position + 1)),
    'the workflow runs different parts than the plan defines',
  )
  assert.ok(
    suites.includes('npm run test:shard -- ${{ matrix.shard }}'),
    'the console-suites job does not run the part it was given',
  )
  // `scripts/resume-outcomes.mts` and `scripts/task-handoff.mts` drive the built
  // stdio server. In the single chain they found it because `tests/lazy-tools.test.ts`
  // had built it earlier; a part that holds them has no earlier command, so the
  // job builds it before the part runs.
  assert.ok(
    suites.includes('npm run build:server'),
    'the console-suites job does not build the server the handoff commands drive',
  )
})

test('the width proof is split over the same number of parts, one shard flag each', () => {
  const widths = workflow.slice(workflow.indexOf('\n  widths:\n'), workflow.indexOf('\n  pack:\n'))
  assert.ok(widths.length > 0, 'the widths job is gone from the workflow')
  const matrix = /matrix:\n\s+shard: \[([^\]]+)\]/.exec(widths)
  assert.ok(matrix, 'the widths job has no shard matrix')
  assert.ok(
    widths.includes('scripts/i18n-widths.mts --shard=${{ matrix.shard }}/'),
    'the widths job does not pass its part to the width script',
  )
  // Each part keeps its own screenshots: two parts writing one artifact name
  // would overwrite each other and lose half of the evidence.
  assert.ok(
    widths.includes('name: console-widths-shots-${{ matrix.shard }}'),
    'the width screenshot artifact name is shared, so parts would overwrite each other',
  )
  // The aggregate proof file is the one a full run writes; a part must not
  // pretend to be it.
  assert.ok(
    !widths.includes('git commit'),
    'the widths job must not commit the partial table as the aggregate proof',
  )
})
