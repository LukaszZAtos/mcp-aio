/**
 * The tab groups the console keeps in `?tab=`.
 *
 * One list per route, in the module that parses the URL, so the console and its
 * test agree on what a link may ask for. A view imports its own list instead of
 * declaring one, and an unknown or stale value falls back to the first tab.
 */
export const ROUTE_TABS = {
  'agent-efficiency': [
    'fuzzy_ast_patch',
    'symbol_skeleton_indexer',
    'pre_exec_dry_run',
    'hypothesis_ledger',
    'budgeted_context_packer',
    'anti_hallucination_grounding',
    'adaptive_model_tier_router',
    'malformed_json_auto_repair',
    'resumable_checkpoint_cursor',
    'idempotency_side_effect_guard',
  ],
  automations: ['cron', 'webhooks', 'history', 'browser'],
  'coordination-hub': [
    'environment',
    'blackboard_locks',
    'consensus',
    'bundles',
    'presence_handoff',
    'playbooks',
    'universal_registry',
  ],
  'mcp-catalog': ['catalog', 'universal_registry', 'bridge', 'scaffolder', 'resources', 'guards', 'booster'],
  'skills-evals': ['instructions', 'diff', 'evals'],
  workspace: ['goals', 'tasks', 'snapshots', 'files', 'sources', 'sweeper'],
} as const

export type RouteWithTabs = keyof typeof ROUTE_TABS

export type AgentEfficiencyTabId = (typeof ROUTE_TABS)['agent-efficiency'][number]
export type AutomationTabId = (typeof ROUTE_TABS)['automations'][number]
export type CoordinationHubTabId = (typeof ROUTE_TABS)['coordination-hub'][number]
export type McpCatalogTabId = (typeof ROUTE_TABS)['mcp-catalog'][number]
export type SkillTabId = (typeof ROUTE_TABS)['skills-evals'][number]
export type WorkspaceTabId = (typeof ROUTE_TABS)['workspace'][number]

/** True when the route offers the tab. A link is trusted only this far. */
export function tabBelongsToRoute(route: string, tab: string): boolean {
  const tabs: readonly string[] | undefined = ROUTE_TABS[route as RouteWithTabs]
  return tabs ? tabs.includes(tab) : false
}
