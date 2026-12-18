/**
 * R156: console mirror of the canonical shared module in the standalone
 * package (`agent-env-mcp-server/src/lib/setup-recipe.ts`). Kept as a
 * re-export so the console Server Card, `/.well-known/mcp-setup.json` and
 * `agentenv://setup` use the exact same recipe as the root package.
 */
export * from '../../../../agent-env-mcp-server/src/lib/setup-recipe.js'
