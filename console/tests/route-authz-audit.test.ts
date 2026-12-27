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
import { scanMutatingRoutes } from '../agent-env-mcp-server/src/lib/route-authz-scan.js'

const consoleRoot = join(dirname(fileURLToPath(import.meta.url)), '..')
const source = readFileSync(join(consoleRoot, 'server.ts'), 'utf8')
const routes = scanMutatingRoutes(source)

assert.ok(routes.length >= 350, `expected at least 350 mutating routes, found ${routes.length}`)

const unguarded = routes.filter((route) => !route.hasOperatorRole && !route.exempt)
assert.deepEqual(
  unguarded.map((route) => `${route.method} ${route.path} (server.ts:${route.line})`),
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

for (const entry of ROUTE_AUTHZ_EXEMPTIONS) {
  assert.ok(entry.reason.trim().length >= 12, `${entry.method} ${entry.path} needs a reason`)
  assert.equal(isMutationRouteExempt(entry.method, entry.path), true)
}
const categories: readonly RouteAuthzExemptCategory[] = ['public_auth', 'self_service', 'read_only']
for (const category of categories) {
  assert.ok(ROUTE_AUTHZ_EXEMPTIONS.some((entry) => entry.category === category), `category ${category} must be used`)
}

const gated = routes.filter((route) => route.hasOperatorRole && !route.exempt)
assert.ok(gated.length >= 250, `expected at least 250 operator-gated mutating routes, found ${gated.length}`)
assert.ok(routes.some((route) => route.method === 'POST' && route.path === '/api/observability/sla/queue/:id/retry' && route.hasOperatorRole), 'R530 manual retry route must be operator-only')
assert.equal(routes.some((route) => route.path === '/api/observability/sla/queue'), false, 'GET queue preview is not a mutating route')

console.log(`PASS route authz audit (${routes.length} mutating routes: ${gated.length} operator-gated, ${ROUTE_AUTHZ_EXEMPTIONS.length} explicit exemptions)`)
