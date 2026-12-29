import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'

import { TOOL_GROUPS } from '../agent-env-mcp-server/src/tools/env.js'
import { readServerSource } from './server-source.js'

const root = join(import.meta.dirname, '..')
const doc = await readFile(join(root, 'docs', 'mcp-surface.md'), 'utf8')
const server = readServerSource(join(root, 'server.ts'))

// The Markdown group table must be an exact copy of TOOL_GROUPS: every group,
// every tool, no extra or missing tool.
const groupSection = doc.split('## Tool groups')[1]?.split('\n## ')[0] ?? ''
const documented = new Map<string, string[]>()
for (const line of groupSection.split('\n')) {
  const match = /^\| `([^`]+)` \| (.+) \|$/.exec(line.trim())
  if (!match) continue
  const tools = [...match[2]!.matchAll(/`([^`]+)`/g)].map((entry) => entry[1]!)
  documented.set(match[1]!, tools)
}
assert.equal(documented.size, TOOL_GROUPS.length, 'every TOOL_GROUPS group is documented')
for (const entry of TOOL_GROUPS) {
  assert.deepEqual(documented.get(entry.group), entry.tools, `${entry.group} tools match mcp-surface.md`)
}
for (const entry of TOOL_GROUPS) assert.equal(new Set(entry.tools).size, entry.tools.length, `${entry.group} lists each tool once`)

// Every documented console route exists in server.ts, and every documented
// operator-only mutating route really carries requireOperatorRole on its line.
const routeSection = doc.split('## Console routes')[1]?.split('\n## ')[0] ?? ''
const routes: Array<{ method: string; path: string; line: string }> = []
for (const line of routeSection.split('\n')) {
  const match = /^\| `(GET|POST|PATCH|PUT|DELETE) ([^`]+)` \| ([^|]+) \|/.exec(line.trim())
  if (!match) continue
  const method = match[1]!.toLowerCase()
  const path = match[2]!
  const needle = `app.${method}('${path}'`
  assert.ok(server.includes(needle), `${match[1]} ${path} exists in server.ts`)
  const sourceLine = server.split('\n').find((source) => source.includes(needle)) ?? ''
  if (match[3]!.includes('operator role')) {
    assert.ok(sourceLine.includes('requireOperatorRole'), `${match[1]} ${path} uses requireOperatorRole`)
  }
  routes.push({ method, path, line: sourceLine })
}
for (const required of [
  'POST /api/feedback/:id/review',
  'POST /api/mcp/fleet-overview/probe',
  'POST /api/mcp/fleet-overview/heartbeat-poll',
  'PATCH /api/mcp/fleet-overview/heartbeat-config',
  'POST /api/mcp/fleet-overview/simulate-fault',
  'POST /api/mcp/fleet-overview/alerts/:alertId/action',
  'POST /api/mcp/fleet-overview/jsonrpc-telemetry/capture',
  'POST /api/mcp/fleet-overview/export-report',
  'GET /api/git/insights',
  'GET /api/git/release-notes',
  'GET /api/observability/sla/deliveries',
  'GET /api/observability/sla/digests',
  'GET /api/observability/sla/digests/latest',
  'GET /api/observability/sla/digests/:date',
  'GET /api/observability/effectiveness/alerts',
  'GET /api/observability/osiris',
]) {
  assert.ok(routes.some((route) => `${route.method.toUpperCase()} ${route.path}` === required), `${required} is documented`)
}

// The osiris-lite feedback loop talks to MCP-AIO through osiris_* tools. The
// tool group table and the osiris endpoint stay described in the same surface.
assert.ok(doc.includes('osiris_*') || doc.includes('/api/observability/osiris'), 'mcp-surface.md mentions the osiris loop')
assert.ok(server.includes("app.get('/api/observability/osiris', requireScope('traces:read')"), 'osiris endpoint keeps a read scope')

console.log('PASS mcp-surface docs match TOOL_GROUPS and console routes')
