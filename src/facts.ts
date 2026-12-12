/*
  The facts the page states, in one place. `bun run check:facts` compares them
  with the mcp-aio repository: the console version in console/package.json, the
  tool registry in console/agent-env-mcp-server/src/tools/env.ts, the documented
  suite count and the generated group counts in src/chart-data.ts. If the
  registry moves past the page, the check fails instead of the copy drifting.
*/
export const FACTS = {
  version: '0.1.25',
  tools: 338,
  groups: 45,
  suites: 76,
  profiles: 7,
} as const

export const REPO_REF = 'main'

/*
  Measurements, each with the place it came from. `manifest` was measured on
  c33169c with the MCP client over stdio (`tools/list`, 4 chars per token, the
  estimate the trace log uses), once with every group and once with the coding
  and gateway profiles. `resultCap` and `embedding` are defaults read from
  console/agent-env-mcp-server/src/config.ts; `ci` is the last workflow run on
  main at that commit.
*/
export const MEASURED = {
  ref: 'c33169c',
  date: '12 Dec 2026',
  manifest: {
    full: { tools: 338, chars: 280100, tokens: 70025 },
    coding: { tools: 40, groups: 8, chars: 27549, tokens: 6888 },
    gateway: { tools: 3, chars: 3071, tokens: 768 },
  },
  resultCap: { chars: 24000, tokens: 6000 },
  window: 200000,
  ci: { status: 'success', at: '2026-12-12T17:36:36Z' },
} as const
