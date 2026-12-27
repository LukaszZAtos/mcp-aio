/**
 * R530: authz policy for mutating console routes.
 *
 * Every POST/PATCH/PUT/DELETE route in console/server.ts must reject an agent
 * token via requireOperatorRole, except the explicit allowlist below. The
 * static scan in tests/route-authz-audit.test.ts fails when a new mutating
 * route is added without the operator role and without an allowlist entry.
 * The dynamic test calls every gated mutating route with an agent token and
 * expects HTTP 403.
 */
export type MutatingMethod = 'POST' | 'PATCH' | 'PUT' | 'DELETE'

export type RouteAuthzExemptCategory = 'public_auth' | 'self_service' | 'read_only'

export interface RouteAuthzExemptEntry {
  method: MutatingMethod
  path: string
  category: RouteAuthzExemptCategory
  reason: string
}

export const ROUTE_AUTHZ_EXEMPTIONS: readonly RouteAuthzExemptEntry[] = [
  // Public authentication, OAuth and MCP session elevation endpoints: these
  // issue or revoke the caller's own session and cannot require an operator
  // session before it exists.
  { method: 'POST', path: '/api/auth/claim', category: 'public_auth', reason: 'First-run operator claim; there is no session yet.' },
  { method: 'POST', path: '/api/auth/login', category: 'public_auth', reason: 'Creates the operator session.' },
  { method: 'POST', path: '/api/auth/logout', category: 'public_auth', reason: 'Ends the caller session.' },
  { method: 'POST', path: '/oauth/register', category: 'public_auth', reason: 'OAuth dynamic client registration.' },
  { method: 'POST', path: '/oauth/login', category: 'public_auth', reason: 'OAuth authorization login.' },
  { method: 'POST', path: '/oauth/consent', category: 'public_auth', reason: 'OAuth consent decision for the current user.' },
  { method: 'POST', path: '/token', category: 'public_auth', reason: 'OAuth token issuance.' },
  { method: 'POST', path: '/oauth/revoke', category: 'public_auth', reason: 'Revokes the caller token.' },
  { method: 'POST', path: '/api/mcp/elevate', category: 'public_auth', reason: 'Caller elevation of its own MCP session.' },
  { method: 'POST', path: '/api/hooks/:slug', category: 'public_auth', reason: 'External webhook trigger authenticates with its own webhook token/slug.' },

  // Owner-scoped self-service routes. They act only on records owned by the
  // calling token (feedback, recommendations, tasks, commands, checkpoints)
  // or store caller-attributed memory/cost data; access checks restrict the
  // caller to its own records.
  { method: 'POST', path: '/api/tasks/:taskId/cancel', category: 'self_service', reason: 'Cancels the caller own running task.' },
  { method: 'POST', path: '/api/observability/feedback', category: 'self_service', reason: 'An agent reports its own observability feedback.' },
  { method: 'POST', path: '/api/observability/tasks/:id/queue', category: 'self_service', reason: 'Owner-scoped task queue update; operator sees all owners.' },
  { method: 'POST', path: '/api/observability/recommendations/:id/accept', category: 'self_service', reason: 'Owner-scoped recommendation accept.' },
  { method: 'POST', path: '/api/observability/recommendations/:id/resolve', category: 'self_service', reason: 'Owner-scoped recommendation resolve with evidence.' },
  { method: 'POST', path: '/api/observability/recommendations/:id/dismiss', category: 'self_service', reason: 'Owner-scoped recommendation dismiss.' },
  { method: 'POST', path: '/api/agent-commands/:id/ack', category: 'self_service', reason: 'Agent acknowledges its own command.' },
  { method: 'POST', path: '/api/agent-commands/:id/result', category: 'self_service', reason: 'Agent reports its own command result.' },
  { method: 'POST', path: '/api/cost-attribution/record', category: 'self_service', reason: 'Agent records its own cost entry.' },
  { method: 'POST', path: '/api/orchestrator/projects/:id/peer-reviews', category: 'self_service', reason: 'Agent submits a peer review for its project.' },
  { method: 'POST', path: '/api/resource-notifications/:id/dismiss', category: 'self_service', reason: 'Caller dismisses its own resource notification.' },
  { method: 'POST', path: '/api/instincts', category: 'self_service', reason: 'Caller-scoped instinct memory write.' },
  { method: 'POST', path: '/api/instincts/review', category: 'self_service', reason: 'Caller-scoped instinct review.' },
  { method: 'DELETE', path: '/api/instincts/:id', category: 'self_service', reason: 'Caller-scoped instinct delete.' },
  { method: 'POST', path: '/api/memory/governance/proposals', category: 'self_service', reason: 'Caller-scoped memory governance proposal.' },
  { method: 'POST', path: '/api/runs/resumable', category: 'self_service', reason: 'Caller-scoped resumable run registration.' },
  { method: 'POST', path: '/api/runs/resumable/:runId/checkpoint', category: 'self_service', reason: 'Caller-scoped resumable run checkpoint.' },

  // Read-only POST helpers: query, preview, simulate, verify, estimate or
  // search endpoints that return a result and do not change operator state.
  { method: 'POST', path: '/api/events/ticket', category: 'read_only', reason: 'Read-only event stream ticket.' },
  { method: 'POST', path: '/api/mcp/resources/read', category: 'read_only', reason: 'Reads an MCP resource.' },
  { method: 'POST', path: '/api/mcp/prompts/get', category: 'read_only', reason: 'Renders an MCP prompt.' },
  { method: 'POST', path: '/api/artifacts/:id/grep', category: 'read_only', reason: 'Searches artifact text.' },
  { method: 'POST', path: '/api/roi/cache/lookup', category: 'read_only', reason: 'Reads ROI cache lookup.' },
  { method: 'POST', path: '/api/roi/budget-guard', category: 'read_only', reason: 'Evaluates budget guard without writing.' },
  { method: 'POST', path: '/api/policies/simulate', category: 'read_only', reason: 'Simulates policy decision.' },
  { method: 'POST', path: '/api/skills/semantic-search', category: 'read_only', reason: 'Searches skills semantically.' },
  { method: 'POST', path: '/api/profiler/estimate-cost', category: 'read_only', reason: 'Estimates cost only.' },
  { method: 'POST', path: '/api/skills/compare-versions', category: 'read_only', reason: 'Compares skill versions.' },
  { method: 'POST', path: '/api/skills/repo-preview', category: 'read_only', reason: 'Previews a skill repository.' },
  { method: 'POST', path: '/api/skills/provenance/verify', category: 'read_only', reason: 'Verifies skill provenance.' },
  { method: 'POST', path: '/api/skills/resolve', category: 'read_only', reason: 'Resolves a skill without installing.' },
  { method: 'POST', path: '/api/skills/offline-bundle/verify', category: 'read_only', reason: 'Verifies an offline skill bundle.' },
  { method: 'POST', path: '/api/tool-search-probe', category: 'read_only', reason: 'Probes tool search scoring without changing scores.' },
  { method: 'POST', path: '/api/snapshots/:id/verify', category: 'read_only', reason: 'Verifies snapshot integrity.' },
  { method: 'POST', path: '/api/graph/search', category: 'read_only', reason: 'Searches the graph.' },
  { method: 'POST', path: '/api/workspace/binding/verify', category: 'read_only', reason: 'Verifies workspace binding.' },
  { method: 'POST', path: '/api/sources/:id/browse', category: 'read_only', reason: 'Browses a source tree.' },
  { method: 'POST', path: '/api/sqlite/databases/:name/query', category: 'read_only', reason: 'Runs a read-only SQLite SELECT.' },
  { method: 'POST', path: '/api/hooks/evaluate', category: 'read_only', reason: 'Evaluates hooks without saving.' },
  { method: 'POST', path: '/api/rag/search', category: 'read_only', reason: 'Searches the RAG index.' },
  { method: 'POST', path: '/api/prompts/:slug/render', category: 'read_only', reason: 'Renders a prompt template.' },
  { method: 'POST', path: '/api/mcp-booster/diagnose-error', category: 'read_only', reason: 'Diagnoses an error text.' },
  { method: 'POST', path: '/api/mcp-booster/compact-session', category: 'read_only', reason: 'Compacts session text in memory.' },
  { method: 'POST', path: '/api/mcp-booster/injection-firewall', category: 'read_only', reason: 'Scans text for prompt injection.' },
  { method: 'POST', path: '/api/mcp-booster/blast-radius', category: 'read_only', reason: 'Estimates blast radius.' },
  { method: 'POST', path: '/api/mcp-booster/semantic-route', category: 'read_only', reason: 'Routes a query without writing.' },
  { method: 'POST', path: '/api/mcp-booster/verify-contracts', category: 'read_only', reason: 'Verifies contracts.' },
  { method: 'POST', path: '/api/agent-efficiency/fuzzy-patch', category: 'read_only', reason: 'Computes a fuzzy patch preview.' },
  { method: 'POST', path: '/api/agent-efficiency/symbol-skeleton', category: 'read_only', reason: 'Builds a symbol skeleton.' },
  { method: 'POST', path: '/api/agent-efficiency/dry-run', category: 'read_only', reason: 'Dry-run evaluation.' },
  { method: 'POST', path: '/api/agent-efficiency/hypotheses', category: 'read_only', reason: 'Builds hypotheses.' },
  { method: 'POST', path: '/api/agent-efficiency/context-pack', category: 'read_only', reason: 'Builds a context pack preview.' },
  { method: 'POST', path: '/api/agent-efficiency/verify-grounding', category: 'read_only', reason: 'Verifies grounding.' },
  { method: 'POST', path: '/api/agent-efficiency/model-route', category: 'read_only', reason: 'Routes a model choice.' },
  { method: 'POST', path: '/api/agent-efficiency/json-repair', category: 'read_only', reason: 'Repairs JSON text in memory.' },
  { method: 'POST', path: '/api/agent-efficiency/checkpoint-cursor', category: 'read_only', reason: 'Computes a checkpoint cursor.' },
  { method: 'POST', path: '/api/agent-efficiency/idempotency-guard', category: 'read_only', reason: 'Checks an idempotency key.' },
  { method: 'POST', path: '/api/dojo/personas/preview-yaml', category: 'read_only', reason: 'Previews persona YAML.' },
  { method: 'POST', path: '/api/catalog/preview-diff', category: 'read_only', reason: 'Previews a catalog diff.' },
  { method: 'POST', path: '/api/host/cli-ops/:id/verify', category: 'read_only', reason: 'Verifies a host CLI operation.' },
  { method: 'POST', path: '/api/schedules/preview', category: 'read_only', reason: 'Previews schedule output.' },
  { method: 'POST', path: '/api/operator/host-setup/verify', category: 'read_only', reason: 'Verifies host setup.' },
  { method: 'POST', path: '/api/evaluations/v1/score', category: 'read_only', reason: 'Scores an evaluation input.' },
  { method: 'POST', path: '/api/evaluations/receipt/verify', category: 'read_only', reason: 'Verifies an evaluation receipt.' },
  { method: 'POST', path: '/api/mcp-catalog/recommend', category: 'read_only', reason: 'Recommends MCP catalog entries.' },
]

const EXEMPT_KEYS = new Set(ROUTE_AUTHZ_EXEMPTIONS.map((entry) => `${entry.method} ${entry.path}`))

export function isMutationRouteExempt(method: string, path: string): boolean {
  return EXEMPT_KEYS.has(`${method.toUpperCase()} ${path}`)
}

export function mutationRouteKey(method: string, path: string): string {
  return `${method.toUpperCase()} ${path}`
}
