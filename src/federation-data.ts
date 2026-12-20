/*
  R373: federation facts for the site section. Every number is copied from the
  R365 and R368 proofs, console/docs/upstream-probes.md and the federation
  source under console/agent-env-mcp-server/src/federation/. The context-cost
  table is the measured R365 run on 10 records x 15 entries; the live DeepWiki
  probe is the R368 public HTTPS upstream check (3 tools; 571 ms shown as
  requested by R373, probe time varies per run).
*/
export const FEDERATION_LIMITS = {
  records: 10,
  toolsPerServer: 15,
  toolsTotal: 30,
  tokensPerTool: 600,
  tokensPerServer: 4_000,
  tokensTotal: 8_000,
  tokensDiscovery: 10_000,
} as const

export const FEDERATION_STATES = ['ready', 'degraded'] as const

export const FEDERATION_PROFILES = [
  { id: 'gateway', measured: 49, limit: 600 },
  { id: 'tool_search', measured: 261, limit: 4_000 },
  { id: 'full', measured: 1_860, limit: 8_000 },
  { id: 'worstCase', measured: 2_170, limit: 10_000 },
] as const

export type FederationProfileId = (typeof FEDERATION_PROFILES)[number]['id']

/* R365 testFederationContextProfiles: 10 records x 15 entries. */
export const FEDERATION_MEASUREMENT = {
  records: 10,
  entriesPerRecord: 15,
  ready: 2,
  readyEntries: 30,
  degraded: 8,
  degradedReason: 'context_budget',
  readyTokens: 1_860,
  source: 'console/docs/proof/r365-federation-hardening.md',
  test: 'console/tests/token-budget.test.ts',
} as const

/* R368 public HTTPS upstream: DeepWiki, 3 tools. */
export const FEDERATION_LIVE = {
  server: 'DeepWiki',
  url: 'https://mcp.deepwiki.com/mcp',
  tools: 3,
  toolNames: ['live__ask_wiki_question', 'live__read_wiki_contents', 'live__read_wiki_structure'],
  probeMs: 571,
  recordedProofMs: 268,
  sourceProof: 'console/docs/proof/r368-federation-loose-ends.md',
  sourceTest: 'console/tests/live-upstream.test.ts',
  workflow: '.github/workflows/live-upstream.yml',
} as const

export const FEDERATION_PROBE = {
  transport: 'streamable-http',
  scheme: 'https',
  port: 443,
  maxResponseBytes: 5 * 1024 * 1024,
  maxToolsListBytes: 1024 * 1024,
  maxListEntries: 500,
  maxDescriptionChars: 350,
  defaultTimeoutMs: 10_000,
  maxTimeoutMs: 30_000,
  blocked: ['loopback', 'private', 'link-local', 'cloud-metadata'] as const,
  errorCodes: [
    'redirect_rejected:3xx',
    'tls_failed',
    'timeout',
    'payload_too_large',
    'invalid_jsonrpc',
    'blocked_target:scheme',
    'blocked_target:port',
    'blocked_target:private_ip',
    'blocked_target:loopback',
    'blocked_target:host',
    'blocked_target:dns',
    'auth_unavailable',
    'env_var_missing:<VAR>',
    'probe_failed',
    'invalid_catalog',
    'context_budget',
  ] as const,
} as const

export const FEDERATION_APPROVAL = {
  probeRoute: 'POST /upstream/:id/probe',
  approveField: 'approveDigest',
  approveRoute: 'POST /upstream/:id/approve',
  actions: [
    'add',
    'edit',
    'enable',
    'disable',
    'probe',
    'approveDigest',
    'pin',
    'suspect',
    'quarantine',
    'approve',
    'delete',
  ] as const,
  fallbackFile: '$AGENT_ENV_HOME/audit-fallback.jsonl',
  source: 'console/docs/upstream-probes.md',
} as const

export const FEDERATION_DOCS = {
  proof365: 'console/docs/proof/r365-federation-hardening.md',
  proof368: 'console/docs/proof/r368-federation-loose-ends.md',
  probes: 'console/docs/upstream-probes.md',
  testBudget: 'console/tests/token-budget.test.ts',
  testLive: 'console/tests/live-upstream.test.ts',
  workflow: '.github/workflows/live-upstream.yml',
  sourceDir: 'console/agent-env-mcp-server/src/federation',
} as const
