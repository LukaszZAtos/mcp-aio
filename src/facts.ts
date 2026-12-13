/*
  The facts the page states, in one place. `bun run check:facts` compares them
  with the mcp-aio repository: the console version in console/package.json, the
  tool registry in console/agent-env-mcp-server/src/tools/env.ts, the suite count
  the test file prints and the generated group counts in src/chart-data.ts. If
  the registry moves past the page, the check fails instead of the copy drifting.
*/
export const FACTS = {
  version: '0.1.41',
  tools: 357,
  groups: 47,
  suites: 83,
  profiles: 7,
} as const

export const REPO_REF = 'main'

/*
  Measurements, each with the place it came from. `manifest` was measured on
  852fd7f with the MCP client over stdio (`tools/list`, 4 chars per token, the
  estimate the trace log uses), once with every group and once with the coding
  and gateway profiles. The registry lists 360 entries in 47 groups; three tools
  (agent_inbox, agent_command_ack, agent_command_result) sit in two groups, so
  the full profile answers with 357 distinct tools. `resultCap` and `embedding`
  are defaults read from console/agent-env-mcp-server/src/config.ts. CI is not
  pinned here: the page says only that the suites run on every push to main.
*/
export const MEASURED = {
  ref: '852fd7f',
  date: '13 Dec 2026',
  manifest: {
    full: { tools: 357, chars: 345611, tokens: 86403 },
    coding: { tools: 40, groups: 8, chars: 31632, tokens: 7908 },
    gateway: { tools: 3, chars: 3359, tokens: 840 },
  },
  resultCap: { chars: 24000, tokens: 6000 },
  window: 200000,
} as const
