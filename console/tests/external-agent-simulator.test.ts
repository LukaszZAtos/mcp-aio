/**
 * R549 external agent simulator end-to-end test.
 *
 * Runs the six-host simulator (MCP Apps, MRTR elicitation, OAuth PKCE, events)
 * on loopback with no external network and compares its deterministic report
 * with the committed proof artifact.
 *
 * Run from console/:
 *   npx tsx tests/external-agent-simulator.test.ts
 */
import assert from 'node:assert/strict'

import {
  SIMULATED_HOSTS,
  readSimulationReport,
  runExternalAgentSimulation,
} from '../scripts/external-agent-simulator.mts'

const expected = await readSimulationReport()
const actual = await runExternalAgentSimulation()

assert.equal(actual.format, 'mcp-aio-external-agent-simulation-v1')
assert.equal(actual.protocolVersion, '2026-07-28')
assert.equal(actual.hosts.length, SIMULATED_HOSTS.length)
assert.equal(actual.summary.hosts, SIMULATED_HOSTS.length)
assert.equal(actual.summary.okHosts, SIMULATED_HOSTS.length)
assert.equal(actual.summary.allOk, true)
assert.deepEqual(actual.hosts.map((host) => host.host), [...SIMULATED_HOSTS])
for (const host of actual.hosts) {
  assert.equal(host.ok, true, `${host.host} must complete every step`)
  assert.equal(host.steps.list.ok, true)
  assert.equal(host.steps.list.toolCount, 399)
  assert.ok(host.steps.list.uiToolCount >= 3)
  assert.equal(host.steps.call.ok, true)
  assert.equal(host.steps.mcpApps.ok, true)
  assert.equal(host.steps.mcpApps.mimeType, 'text/html;profile=mcp-app')
  assert.equal(host.steps.elicitation.ok, true)
  assert.equal(host.steps.elicitation.resultType, 'input_required')
  assert.equal(host.steps.elicitation.deleted, true)
  assert.equal(host.steps.oauth.ok, true)
  assert.equal(host.steps.oauth.scope, 'mcp:call')
  assert.equal(host.steps.oauth.pkceS256, true)
  assert.equal(host.steps.events.ok, true)
  assert.equal(host.steps.events.streamActive, true)
  assert.equal(host.steps.events.eventReceived, true)
  assert.equal(host.steps.events.webhookSubscribed, true)
  assert.equal(host.steps.events.webhookUnsubscribed, true)
}
assert.deepEqual(actual, expected, 'simulator report must match the committed deterministic proof')
console.log(`PASS external-agent-simulator: hosts=${actual.summary.hosts} ok=${actual.summary.okHosts} deterministic=true`)
