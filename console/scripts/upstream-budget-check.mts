import assert from 'node:assert/strict'
import { assessUpstreamCatalog, UPSTREAM_BUDGET } from '../agent-env-mcp-server/src/federation/budget.js'
import { canonicalJson } from '../agent-env-mcp-server/src/lib/canonical.js'
import { measureTokens } from '../agent-env-mcp-server/src/lib/token-count.js'

export async function checkUpstreamBudget(gatewayTokens: number): Promise<number> {
  assert.deepEqual(UPSTREAM_BUDGET, {
    toolTokens: 600, serverTools: 15, serverTokens: 4_000,
    globalTools: 30, globalTokens: 8_000, discoveryTokens: 10_000,
  })
  const name = 'github__create_issue'
  const describe = (padding: number) => ({
    name, description: 'Create an issue.', whenToUse: 'Track a bug.',
    inputSchema: { type: 'object', properties: { title: { type: 'string', description: 'Title' + ' x'.repeat(padding) } } },
    exampleCall: { tool: name, args: { title: 'Bug' } },
  })
  const base = await measureTokens(canonicalJson(describe(0)))
  assert.ok(base.measured && base.encoding === 'r50k_base')
  const padding = UPSTREAM_BUDGET.toolTokens - base.tokens
  const allowed = await assessUpstreamCatalog('github', [describe(padding)], [])
  assert.equal(allowed.status, 'ready')
  assert.equal(allowed.catalogTokens, 600)
  const rejected = await assessUpstreamCatalog('github', [describe(padding + 1)], [])
  assert.equal(rejected.status, 'degraded')
  assert.equal(rejected.reason, 'tool_too_large')
  // Reference search and wrapper allowances from the federation brief §4.5.
  const projected = gatewayTokens + 281 + 5 * allowed.catalogTokens + 150
  assert.ok(projected <= UPSTREAM_BUDGET.discoveryTokens, 'federation discovery exceeds the reference window')
  return projected
}
