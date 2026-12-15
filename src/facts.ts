/*
  The facts the page states, in one place. `bun run check:facts` compares them
  with the mcp-aio repository: the console version in console/package.json, the
  tool registry in console/agent-env-mcp-server/src/tools/env.ts, the suite count
  the test file prints and the generated group counts in src/chart-data.ts. If
  the registry moves past the page, the check fails instead of the copy drifting.
*/
export const FACTS = {
  version: '0.1.64',
  tools: 364,
  groups: 49,
  suites: 87,
  profiles: 7,
} as const

export const REPO_REF = 'main'

/*
  Measurements, each with the place it came from. The profile token costs and
  tool-selection accuracy are from the R2 tool-surface run in
  console/docs/proof-agent-ux/gateway.md and surface.md (15 Dec 2026, commit
  a051114): estimated tokens are ceil(chars / 4) from the whole tools/list JSON.
  The registry lists 367 entries in 49 groups because three tools
  (agent_inbox, agent_command_ack, agent_command_result) sit in two groups, so
  the full profile answers with 364 distinct tools. `resultCap` and `embedding`
  are defaults read from console/agent-env-mcp-server/src/config.ts. CI is not
  pinned here: the page says only that the suites run on every push to main.
*/
export const MEASURED = {
  ref: 'a051114',
  date: '15 Dec 2026',
  manifest: {
    gateway: { tools: 3, tokens: 1108 },
    minimal: { tools: 19, tokens: 7838 },
    coding: { tools: 40, groups: 8, tokens: 15367 },
    orchestrator: { tools: 50, tokens: 21601 },
    research: { tools: 173, tokens: 59648 },
    ops: { tools: 217, tokens: 75209 },
    full: { tools: 364, tokens: 123745 },
  },
  selection: {
    queries: 60,
    top1: 81.7,
    top3: 95.0,
    mrr: 0.880,
    rawMrr: 0.8803,
    hitsTop1: 49,
    hitsTop3: 57,
    zeroResult: 0,
  },
  resultCap: { chars: 24000, tokens: 6000 },
  window: 200000,
} as const
