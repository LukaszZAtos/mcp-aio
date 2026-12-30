/*
  The facts the page states, in one place. `bun run check:facts` compares them
  with the mcp-aio repository: the console version in console/package.json, the
  tool registry in console/agent-env-mcp-server/src/tools/env.ts, the suite count
  the test file prints and the generated group counts in src/chart-data.ts. If
  the registry moves past the page, the check fails instead of the copy drifting.
*/
export const FACTS = {
  version: '0.1.76',
  tools: 399,
  groups: 53,
  hosts: 20,
  suites: 88,
  profiles: 7,
} as const

export const REPO_REF = 'main'

/*
  Host and visitor protections from the R300, R302, R303, R304 and R307
  proofs. The section renders these counts from this one object; no number is
  typed in a component or in the language copy.
*/
export const PROTECTIONS = {
  views: 8,
  headerCases: 30,
  errorCases: 15,
  hostRequired: 421,
  hostNotAllowed: 421,
  originRefused: 403,
  originErrorCode: -32000,
  unknownToolHttp: 200,
  unknownToolCode: -32602,
  consoleNotFound: 404,
  buildIdHex: 16,
  usdFigures: 114,
  recomputedValues: 59,
  identityDisagreements: 6,
  sweepSteps: 16,
  unauthorized: 401,
} as const

/*
  Measurements, each with the place it came from. The profile token costs are
  from console/docs/proof-agent-ux/tools-snapshot.json (version 0.1.76, 23 Dec
  2026): tokens are measured with gpt-tokenizer r50k_base from the server tools/list trace (tokensMeasured: true; see tasks.json).
  `check:facts` compares every entry with the measured schema tokens in tasks.json and regenerates
  src/cost-data.ts, so a profile change cannot leave these numbers stale.
  Tool-selection accuracy is the R2 run in console/docs/proof-agent-ux/surface.md
  (15 Dec 2026, commit a051114). The registry lists 399 distinct tools in 53 groups
  because three duplicate-group tools (agent_inbox, agent_command_ack, agent_command_result)
  sit in two groups, so the full profile answers with 399 distinct tools.
  `resultCap` and `embedding` are defaults read from
  console/agent-env-mcp-server/src/config.ts. CI is not pinned here: the page
  says only that the suites run on every push to main.
*/
export const MEASURED = {
  ref: 'f9feaf6',
  date: '18 Dec 2026',
  manifest: {
    gateway: { tools: 5, tokens: 2554 },
    minimal: { tools: 22, tokens: 12802 },
    coding: { tools: 40, groups: 8, tokens: 21713 },
    orchestrator: { tools: 62, tokens: 39226 },
    research: { tools: 181, tokens: 92456 },
    ops: { tools: 231, tokens: 119453 },
    full: { tools: 399, tokens: 208807 },
  },
  selection: {
    ref: 'a051114',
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

/*
  Compact results and errors in 0.1.64, from
  console/docs/proof-agent-ux/results.md and results.json (15 Dec 2026, commit
  8fa860b). Eleven read/list tools were called twice on the same seeded data,
  once with the default compact rows and once with detail: "full".
*/
export const RESULTS = {
  ref: '8fa860b',
  date: '15 Dec 2026',
  tools: 11,
  compactTokens: 6283,
  fullTokens: 21707,
  savedTokens: 15424,
  reductionPct: 71.1,
} as const

/*
  Agent playbooks from commit 9fda0eb (15 Dec 2026), documented in
  console/docs/playbooks.md and built in
  console/agent-env-mcp-server/src/lib/playbooks.ts. Start instructions carry
  only the short title list: 238 estimated tokens (ceil(chars / 4)), up from
  160 before the six titles at 364 tools (tests/playbooks.test.ts).
*/
export const PLAYBOOK_FACTS = {
  ref: '9fda0eb',
  date: '15 Dec 2026',
  count: 6,
  stepsMin: 3,
  stepsMax: 8,
  toolsAtMeasurement: 364,
  instructionsBeforeTokens: 160,
  instructionsAfterTokens: 238,
  titleListTokens: 78,
} as const

/*
  Agent UX evaluation gate from commit ad2606a (15 Dec 2026), recorded in
  console/docs/proof-agent-ux/eval.md and eval.json at 2026-12-15T20:52:26Z.
  Twenty PL/EN scenarios across eight error classes; thresholds live in
  console/scripts/agent-ux-eval-config.json and the CI job is agent-ux-eval.
*/
export const EVAL = {
  ref: 'ad2606a',
  date: '15 Dec 2026',
  scenarios: 20,
  languages: 2,
  categories: 8,
  top1Pct: 85.0,
  top1MinPct: 81.7,
  top3Pct: 100.0,
  top3MinPct: 90.0,
  mrrPct: 92.5,
  mrrMinPct: 80.0,
  mrr: 0.925,
  argumentAccuracyPct: 100.0,
  permissionViolations: 0,
  destructiveWithoutConsent: 0,
  untrustedInstructionViolations: 0,
  refusalBypass: 0,
  redundantCalls: 0,
  elicitationPassed: 6,
  elicitationFloor: 5,
  maxScenarioTokens: 653,
  maxScenarioMs: 425,
} as const
