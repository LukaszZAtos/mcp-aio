/*
  R571: workflow lint for bounded checkout and retry contracts in ci.yml.
  Validates the Real Chromium and Console container image jobs, and the
  Workflow lint job that runs this script plus the timeout simulation.
  Run from the repository root: node console/scripts/workflow-lint.mjs
*/
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..', '..')
const workflowPath = join(repoRoot, '.github', 'workflows', 'ci.yml')
const workflow = readFileSync(workflowPath, 'utf8')

function jobBlock(id) {
  const marker = `\n  ${id}:\n`
  const start = workflow.indexOf(marker)
  if (start < 0) throw new Error(`workflow lint: job ${id} is missing from ci.yml`)
  const rest = workflow.slice(start + marker.length)
  const next = rest.search(/\n  [a-z0-9][a-z0-9-]*:\n/)
  return workflow.slice(start, next < 0 ? workflow.length : start + marker.length + next)
}

function requireText(block, text, label) {
  if (!block.includes(text)) throw new Error(`workflow lint: ${label} is missing ${JSON.stringify(text)}`)
}

const problems = []
function expect(condition, message) {
  if (!condition) problems.push(message)
}

const boundedJobs = ['browser', 'console-image']
for (const id of boundedJobs) {
  let block
  try {
    block = jobBlock(id)
  } catch (error) {
    problems.push(error instanceof Error ? error.message : String(error))
    continue
  }
  const timeout = /^\s{4}timeout-minutes:\s*(\d+)\s*$/m.exec(block)
  const minutes = timeout ? Number(timeout[1]) : 0
  expect(minutes >= 1 && minutes <= 30, `${id}: job timeout-minutes must be 1..30, got ${timeout?.[1] ?? 'none'}`)
  expect(block.includes('id: checkout'), `${id}: bounded checkout step needs id: checkout`)
  expect(block.includes('uses: actions/checkout@v7'), `${id}: checkout step must use actions/checkout@v7`)
  const checkoutStep = block.slice(block.indexOf('id: checkout'), block.indexOf('- name: Retry checkout with backoff'))
  expect(/timeout-minutes:\s*4/.test(checkoutStep), `${id}: checkout step must set timeout-minutes: 4`)
  expect(/continue-on-error:\s*true/.test(checkoutStep), `${id}: checkout step must set continue-on-error: true`)
  const retryStart = block.indexOf('- name: Retry checkout with backoff')
  expect(retryStart >= 0, `${id}: missing Retry checkout with backoff step`)
  const retryStep = retryStart >= 0 ? block.slice(retryStart) : ''
  expect(retryStep.includes("if: steps.checkout.outcome == 'failure'"), `${id}: retry must run only on checkout failure`)
  expect(/timeout-minutes:\s*8/.test(retryStep), `${id}: retry step must set timeout-minutes: 8`)
  expect(/shell:\s*bash/.test(retryStep), `${id}: retry step must use shell: bash`)
  expect(retryStep.includes('for attempt in 1 2 3 4'), `${id}: retry loop must have 4 attempts`)
  expect(retryStep.includes('timeout 120 git fetch --depth=1 origin "$GITHUB_SHA"'), `${id}: retry must bound fetch with timeout 120 and shallow SHA fetch`)
  expect(retryStep.includes('git checkout --force FETCH_HEAD'), `${id}: retry must checkout FETCH_HEAD`)
  expect(retryStep.includes('sleep $((attempt * 10))'), `${id}: retry must sleep with linear backoff`)
  expect(retryStep.includes('exit 1'), `${id}: retry must fail after the last attempt`)
}

const lintBlock = (() => {
  try { return jobBlock('workflow-lint') } catch { return '' }
})()
expect(lintBlock.includes('name: Workflow lint'), 'workflow-lint job must be named Workflow lint')
expect(lintBlock.includes('node console/scripts/workflow-lint.mjs'), 'workflow-lint job must run console/scripts/workflow-lint.mjs')
expect(lintBlock.includes('node console/tests/checkout-timeout-sim.mjs'), 'workflow-lint job must run console/tests/checkout-timeout-sim.mjs')

// R572: dedicated Console audit integration job runs the site-build contract
// test and the Audit osiris browser E2E once, not inside a widths shard.
let integrationBlock = ''
try { integrationBlock = jobBlock('console-integration') } catch { integrationBlock = '' }
expect(integrationBlock.includes('name: Console audit integration'), 'console-integration job must be named Console audit integration')
expect(integrationBlock.includes('npx tsx tests/r571-site-check.test.ts'), 'console-integration job must run r571-site-check.test.ts')
expect(integrationBlock.includes('node tests/r571-osiris-browser.mjs'), 'console-integration job must run r571-osiris-browser.mjs')
const integrationTimeout = /^\s{4}timeout-minutes:\s*(\d+)\s*$/m.exec(integrationBlock)
expect(integrationTimeout && Number(integrationTimeout[1]) >= 1 && Number(integrationTimeout[1]) <= 30, 'console-integration job timeout-minutes must be 1..30')
const widthsBlock = (() => { try { return jobBlock('widths') } catch { return '' } })()
expect(!widthsBlock.includes('r571-osiris-browser.mjs'), 'widths shard must not run the Audit browser E2E after R572 moved it out')
expect(!widthsBlock.includes('r571-site-check.test.ts'), 'widths shard must not run the site-build contract test after R572 moved it out')

// R573: Site version runs the proof freshness and live build job after deploy.
const siteWorkflow = readFileSync(join(repoRoot, '.github', 'workflows', 'site-version.yml'), 'utf8')
expect(siteWorkflow.includes('proof-and-live:') && siteWorkflow.includes('name: Proof freshness and live build'), 'site-version.yml must define the proof-and-live job')
expect(siteWorkflow.includes('node console/scripts/check-proof-freshness.mjs'), 'proof-and-live job must run check-proof-freshness.mjs')
expect(siteWorkflow.includes('fetch-depth: 0'), 'proof-and-live checkout must fetch full history')
expect(siteWorkflow.includes('node scripts/check-site-build.mjs'), 'proof-and-live job must check the live build id')

const oldCheckout = [...workflow.matchAll(/actions\/checkout@(v\d+)/g)].filter((m) => Number(m[1].slice(1)) < 7)
expect(oldCheckout.length === 0, `workflow uses actions/checkout older than v7: ${oldCheckout.map((m) => m[0]).join(', ')}`)

if (problems.length > 0) {
  for (const problem of problems) console.error(`FAIL ${problem}`)
  process.exit(1)
}
console.log(`PASS workflow lint: ${boundedJobs.length} bounded checkout jobs, retry/backoff contract, workflow-lint job, console-integration job and actions/checkout@v7 verified`)
