#!/usr/bin/env node
/**
 * The SMOKE_REQUIRE_REAL_BROWSER gate has two red cases. The first — the
 * variable is set but AGENT_ENV_BROWSER is empty — fires before the suite
 * starts. The second fires at the end of a run that did name a browser but
 * never reached the live checks, and no ordinary run reaches it: when
 * AGENT_ENV_BROWSER is set the browser group always runs. So the tests below
 * start the suite as a child process with a server that cannot come up
 * (`AGENT_ENV_MCP_BIN` points nowhere): `client.connect` throws, the browser
 * group is never entered, and the tail gate must still turn the run red with
 * its own line. The control run is the same broken suite without the gate; it
 * must print no gate line, which pins the message to the gate and not to the
 * failed start.
 */
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

const smoke = fileURLToPath(new URL('./smoke.mjs', import.meta.url))
const NO_BROWSER_NAMED = 'FAIL SMOKE_REQUIRE_REAL_BROWSER is set but AGENT_ENV_BROWSER is empty'
const LIVE_CHECKS_NEVER_RAN = 'FAIL SMOKE_REQUIRE_REAL_BROWSER is set but the live checks never ran'

/** Runs the suite in a child process, with a server that cannot start. */
function runSuite(env) {
  const result = spawnSync(process.execPath, [smoke], {
    encoding: 'utf8',
    timeout: 120_000,
    env: {
      ...process.env,
      // The deliberately missing server never needs a prepack rebuild.
      npm_config_ignore_scripts: 'true',
      AGENT_ENV_MCP_BIN: '/nonexistent/agent-env-smoke/dist/index.js',
      AGENT_ENV_BROWSER: '/usr/bin/chromium',
      SMOKE_REQUIRE_REAL_BROWSER: '',
      ...env,
    },
  })
  return { code: result.status, output: `${result.stdout ?? ''}${result.stderr ?? ''}` }
}

test('the gate reddens when the live checks never ran, even with a browser named', () => {
  const strict = runSuite({ SMOKE_REQUIRE_REAL_BROWSER: '1' })
  assert.equal(strict.code, 1, strict.output)
  assert.ok(strict.output.includes(LIVE_CHECKS_NEVER_RAN), strict.output)
  assert.ok(!strict.output.includes(NO_BROWSER_NAMED), `the run blamed the variable, not the missing live checks:\n${strict.output}`)
})

test('the same suite without the gate prints no gate line', () => {
  const off = runSuite({})
  assert.ok(!off.output.includes('SMOKE_REQUIRE_REAL_BROWSER'), off.output)
})

test('the gate reddens when no browser was named at all', () => {
  const missing = runSuite({ SMOKE_REQUIRE_REAL_BROWSER: '1', AGENT_ENV_BROWSER: '' })
  assert.equal(missing.code, 1, missing.output)
  assert.ok(missing.output.includes(NO_BROWSER_NAMED), missing.output)
  assert.ok(!missing.output.includes(LIVE_CHECKS_NEVER_RAN), missing.output)
})
