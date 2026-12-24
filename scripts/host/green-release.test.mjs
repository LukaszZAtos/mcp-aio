import assert from 'node:assert/strict'
import test from 'node:test'
import { findGreenRelease, pickGreen } from './green-release.mjs'

const [a, b, c, d] = ['a', 'b', 'c', 'd'].map(x => x.repeat(40))
let id = 0
const run = (head_sha, conclusion, extra = {}) => ({ id: ++id, head_sha, event: 'push', status: conclusion ? 'completed' : 'in_progress', conclusion, ...extra })

test('skips failed, running, cancelled and untested commits', () => {
  assert.equal(pickGreen([a, b, c, d], [run(a, null), run(b, 'failure'), run(d, 'success')], null), d)
  assert.equal(pickGreen([a, b], [run(a, 'cancelled'), run(b, 'success')], null), b)
  assert.equal(pickGreen([a, b], [run(a, 'success'), run(b, 'success')], b), a)
})
test('never goes back past the running release', () => {
  assert.equal(pickGreen([a, b, c], [run(a, 'failure'), run(c, 'success')], b), b)
})
test('the latest run of a commit decides, in any order', () => {
  const old = run(a, 'success'), rerun = run(a, 'failure')
  for (const runs of [[old, rerun], [rerun, old]]) assert.equal(pickGreen([a], runs, null), null)
})
test('ignores pull request runs', () => {
  assert.equal(pickGreen([a], [run(a, 'success', { event: 'pull_request' })], null), null)
})

const api = (commits, runs, status = 200) => async url => ({
  ok: status === 200, status,
  json: async () => String(url).includes('/actions/') ? { workflow_runs: runs } : commits.map(sha => ({ sha })),
})
const options = { owner: 'o', repo: 'r', branch: 'main' }
test('keeps the running release and reports what it waits for', async () => {
  const lines = []
  assert.equal(await findGreenRelease({ ...options, current: b, fetch: api([a, b], [run(a, null)]), log: line => lines.push(line) }), b)
  assert.match(lines[0], /main is at a{40}/)
  assert.equal(await findGreenRelease({ ...options, current: d, fetch: api([a, b], [run(a, 'failure')]) }), d)
})
test('fails closed', async () => {
  await assert.rejects(findGreenRelease({ ...options, current: b, fetch: api([a], [], 403) }), /answered 403/)
  await assert.rejects(findGreenRelease({ ...options, fetch: api([a], []) }), /has passed CI/)
  await assert.rejects(findGreenRelease({ ...options, current: b, fetch: api([a], null) }), /unexpected answer/)
})
