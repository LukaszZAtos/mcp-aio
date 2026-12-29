/**
 * R530: authz audit gate. Every mutating route in console/server.ts must have
 * requireOperatorRole or an explicit policy exemption (public auth, owner
 * scoped self-service, read-only helper). A new mutating route without the
 * operator role fails this test immediately.
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { ROUTE_AUTHZ_EXEMPTIONS, isMutationRouteExempt, mutationRouteKey, type RouteAuthzExemptCategory } from '../agent-env-mcp-server/src/lib/route-authz-policy.js'
import { ROUTE_AUTHZ_EXEMPTION_TESTS } from './route-authz-exemption-contract.js'
import { loadMutatingRouteSources } from './route-source-scan.js'

const consoleRoot = join(dirname(fileURLToPath(import.meta.url)), '..')
const { files: routeFiles, routes } = loadMutatingRouteSources(consoleRoot)
const source = readFileSync(join(consoleRoot, 'server.ts'), 'utf8')

assert.ok(routes.length >= 350, `expected at least 350 mutating routes, found ${routes.length}`)
assert.ok(routeFiles.includes('server-core.ts') || routeFiles.includes('server.ts'), 'server core/entry must be scanned')
assert.ok(routeFiles.some((file) => file.includes('consolidated-routes')), 'new route files must be scanned')

const unguarded = routes.filter((route) => !route.hasOperatorRole && !route.exempt)
assert.deepEqual(
  unguarded.map((route) => `${route.method} ${route.path} (${route.file}:${route.line})`),
  [],
  'mutating routes without requireOperatorRole must not exist; add requireOperatorRole or an explicit policy exemption',
)

const allowlistedButGuarded = routes.filter((route) => route.hasOperatorRole && route.exempt)
assert.deepEqual(
  allowlistedButGuarded.map((route) => `${route.method} ${route.path}`),
  [],
  'policy exemptions must not also carry requireOperatorRole (stale allowlist entry)',
)

const scanKeys = new Set(routes.map((route) => mutationRouteKey(route.method, route.path)))
const staleExemptions = ROUTE_AUTHZ_EXEMPTIONS
  .filter((entry) => !scanKeys.has(mutationRouteKey(entry.method, entry.path)))
  .map((entry) => mutationRouteKey(entry.method, entry.path))
assert.deepEqual(staleExemptions, [], 'policy exemptions must point at existing mutating routes')

const testIds = new Set<string>()
for (const entry of ROUTE_AUTHZ_EXEMPTIONS) {
  assert.ok(entry.reason.trim().length >= 12, `${entry.method} ${entry.path} needs a reason`)
  assert.equal(isMutationRouteExempt(entry.method, entry.path), true)
  const key = mutationRouteKey(entry.method, entry.path)
  const contract = ROUTE_AUTHZ_EXEMPTION_TESTS[key]
  assert.ok(contract, `policy exemption ${key} has no entry in route-authz-exemption-contract; add its own test contract`)
  assert.equal(contract.testId, `exempt:${entry.method} ${entry.path}`)
  assert.equal(contract.probe, 'agent')
  assert.equal(contract.expect, 'not_403')
  assert.ok(contract.description.trim().length >= 12, `${key} contract needs a description`)
  assert.equal(testIds.has(contract.testId), false, `duplicate exemption test id ${contract.testId}`)
  testIds.add(contract.testId)
}
const policyKeys = new Set(ROUTE_AUTHZ_EXEMPTIONS.map((entry) => mutationRouteKey(entry.method, entry.path)))
const orphanContracts = Object.keys(ROUTE_AUTHZ_EXEMPTION_TESTS).filter((key) => !policyKeys.has(key))
assert.deepEqual(orphanContracts, [], 'exemption test contracts must point at policy exemptions')
assert.equal(Object.keys(ROUTE_AUTHZ_EXEMPTION_TESTS).length, ROUTE_AUTHZ_EXEMPTIONS.length)
const categories: readonly RouteAuthzExemptCategory[] = ['public_auth', 'self_service', 'read_only']
for (const category of categories) {
  assert.ok(ROUTE_AUTHZ_EXEMPTIONS.some((entry) => entry.category === category), `category ${category} must be used`)
}

const gated = routes.filter((route) => route.hasOperatorRole && !route.exempt)
assert.ok(gated.length >= 250, `expected at least 250 operator-gated mutating routes, found ${gated.length}`)
assert.ok(routes.some((route) => route.method === 'POST' && route.path === '/api/observability/sla/queue/:id/retry' && route.hasOperatorRole), 'R530 manual retry route must be operator-only')
assert.ok(routes.some((route) => route.method === 'POST' && route.path === '/api/observability/sla/queue/requeue' && route.hasOperatorRole), 'R531 bulk requeue route must be operator-only')
assert.equal(routes.some((route) => route.path === '/api/observability/sla/queue'), false, 'GET queue preview is not a mutating route')

console.log(`PASS route authz audit (${routeFiles.length} route files, ${routes.length} mutating routes: ${gated.length} operator-gated, ${ROUTE_AUTHZ_EXEMPTIONS.length} explicit exemptions with ${testIds.size} test contracts)`)
