/*
  Public comparison and source links for the #context-cost section. The seven
  profile numbers are read directly from src/profile-token-cost.generated.json
  (R447, real /mcp tools/list). The GitHub MCP figure is from
  console/docs/research/round20-2026-12.md (Corsair, 2026-12-18). It uses a
  different server and measurement method, so the section labels it as a scale
  comparison, not a tokenizer-identical run.
*/
export const CONTEXT_COST = {
  compare: {
    id: 'github-mcp',
    tools: 46,
    tokens: 19426,
    measured: 'Corsair · 2026-12-18',
    source: 'console/docs/research/round20-2026-12.md',
  },
  docs: 'console/docs/profile-token-cost.md',
  proof: 'console/docs/proof/r447-profile-token-cost.md',
  script: 'console/scripts/profile-token-cost.mts',
  research: 'console/docs/research/round20-2026-12.md',
} as const
