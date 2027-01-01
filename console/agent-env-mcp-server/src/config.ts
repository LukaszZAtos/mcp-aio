import { homedir } from 'node:os'
import { delimiter, join, resolve } from 'node:path'

import { readProductVersion, SERVER_CARD_NAME } from './lib/server-identity.js'
import { parseSlaRoutes, type SlaRouteMap } from './lib/sla-routing.js'
import { SLA_EXPORT_ORPHAN_MAX_AGE_MS } from './lib/sla-metrics-export.js'

function intEnv(name: string, fallback: number): number {
  const raw = process.env[name]?.trim()
  if (!raw) return fallback
  const n = Number.parseInt(raw, 10)
  return Number.isFinite(n) && n > 0 ? n : fallback
}

function boundedIntEnv(name: string, fallback: number, min: number, max: number): number {
  const raw = process.env[name]?.trim()
  if (!raw) return fallback
  const n = Number.parseInt(raw, 10)
  return Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : fallback
}

function boundedFloatEnv(name: string, fallback: number, min: number, max: number): number {
  const parsed = Number.parseFloat(process.env[name] ?? '')
  if (!Number.isFinite(parsed)) return fallback
  return Math.max(min, Math.min(max, parsed))
}

function boolEnv(name: string, fallback: boolean): boolean {
  const raw = process.env[name]?.trim().toLowerCase()
  if (!raw) return fallback
  return raw === '1' || raw === 'true' || raw === 'yes'
}

function boundedIntFrom(
  env: Record<string, string | undefined>,
  name: string,
  fallback: number,
  min: number,
  max: number,
): number {
  const raw = env[name]?.trim()
  if (!raw) return fallback
  const n = Number.parseInt(raw, 10)
  if (!Number.isFinite(n)) return fallback
  return Math.max(min, Math.min(max, n))
}

function boolFrom(env: Record<string, string | undefined>, name: string, fallback: boolean): boolean {
  const raw = env[name]?.trim().toLowerCase()
  if (!raw) return fallback
  return raw === '1' || raw === 'true' || raw === 'yes'
}

export interface OwnerLimitConfig {
  /** R608: per-owner caps that sit beside the global caps (200 sessions, 200 elevations, 500 cache entries). */
  ownerSessionLimit: number
  ownerSessionTtlMs: number
  ownerElevationLimit: number
  ownerCacheLimit: number
  ownerLimitsHard: boolean
}

/**
 * R608: parses the five owner-limit variables with their documented range and
 * default. Out-of-range numbers clamp to the range; a non-number keeps the
 * default. Pure, so tests can pass a fake environment.
 */
export function ownerLimitConfigFromEnv(env: Record<string, string | undefined> = process.env): OwnerLimitConfig {
  return {
    ownerSessionLimit: boundedIntFrom(env, 'AGENT_ENV_OWNER_SESSION_LIMIT', 10, 1, 200),
    ownerSessionTtlMs: boundedIntFrom(env, 'AGENT_ENV_OWNER_SESSION_TTL_MS', 1_800_000, 60_000, 86_400_000),
    ownerElevationLimit: boundedIntFrom(env, 'AGENT_ENV_OWNER_ELEVATION_LIMIT', 5, 1, 200),
    ownerCacheLimit: boundedIntFrom(env, 'AGENT_ENV_OWNER_CACHE_LIMIT', 100, 1, 10_000),
    ownerLimitsHard: boolFrom(env, 'AGENT_ENV_OWNER_LIMITS_HARD', false),
  }
}

/** R548: off/on flag; only `on` (or 1/true) enables it. */
function onOffEnv(name: string, fallback: boolean): boolean {
  const raw = process.env[name]?.trim().toLowerCase()
  if (!raw) return fallback
  return raw === 'on' || raw === '1' || raw === 'true'
}

function parseTimeoutOverrides(raw: string | undefined): Record<string, number> {
  const text = raw?.trim()
  if (!text) return {}
  const out: Record<string, number> = {}
  const add = (key: string, value: number): void => {
    const name = key.trim()
    if (!name || !Number.isFinite(value) || value < 50) return
    out[name] = Math.min(600_000, Math.floor(value))
  }
  try {
    const parsed = JSON.parse(text) as unknown
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      for (const [key, value] of Object.entries(parsed as Record<string, unknown>)) {
        if (typeof value === 'number') add(key, value)
      }
      return out
    }
  } catch {
    // Fall through to the comma-separated form: web_fetch=5000,web=8000.
  }
  for (const part of text.split(',')) {
    const [key, value] = part.split('=')
    if (key && value) add(key, Number(value.trim()))
  }
  return out
}

function listEnv(name: string, fallback: string[]): string[] {
  const raw = process.env[name]?.trim()
  if (!raw) return fallback
  return raw
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
}

export interface Config {
  name: string
  version: string
  agentLabel: string
  home: string
  workspaceDir: string
  /** Optional additional workspace roots (AGENT_ENV_EXTRA_ROOTS / AGENT_ENV_ALLOWED_WORKSPACES). */
  extraWorkspaceRoots: string[]
  memoryDir: string
  skillsDir: string
  sandboxDir: string
  tracesDir: string
  handoversDir: string
  snapshotsDir: string
  appsDir: string
  browserDir: string
  sourcesCacheDir: string
  tokensFile: string
  appsFile: string
  sourcesFile: string
  tasksFile: string
  secretsFile: string
  secretKey: string
  graphFile: string
  embeddingsFile: string
  policiesFile: string
  approvalsFile: string
  reflectionsFile: string
  evalsFile: string
  runsFile: string
  pagesDeploymentsFile: string
  databasesDir: string
  mcpBridgeFile: string
  automationsFile: string
  inferenceProvidersFile: string
  inferenceTimeoutMs: number
  /** R159: allow `ai_complete` to fall back to client sampling (`sampling/createMessage`). */
  samplingEnabled?: boolean
  /** R548: SEP-2792 per-request user language preference; MCP_USER_LANGUAGE=on. */
  mcpUserLanguage?: boolean
  /** R552: Mcp-Method/Mcp-Name header/body mismatch mode; default error, MCP_HEADER_MISMATCH_MODE=log-only. */
  mcpHeaderMismatchMode?: 'error' | 'log-only'
  ragIndexFile: string
  testRunsDir: string
  outcomesFile: string
  /** R225: short redacted prompt history JSONL; enabled by default, disabled with AGENT_ENV_PROMPT_HISTORY=0. */
  promptHistoryFile: string
  promptHistoryEnabled: boolean
  promptHistoryMaxBytes: number
  /** R537: task archive rotation limits (oldest JSONL files are removed first). */
  observabilityTaskArchiveMaxBytes: number
  observabilityTaskArchiveMaxFiles: number
  /** ECC point 4: opt-in project instincts. Off by default; hooks/automation stay off. */
  instinctsEnabled: boolean
  instinctHooksEnabled: boolean
  /** Share learned instincts across all agents (tokens) of this instance. On by default; AGENT_ENV_INSTINCTS_SHARED=0 keeps them per agent. */
  instinctsShared: boolean
  instinctsFile: string
  /** R225: context optimizer packs and learned relevance weights. */
  contextOptimizerFile: string
  contextOptimizerBudget: number
  /** R592: deterministic context packs and per-key/per-project limits. */
  contextPackStateFile: string
  groundedReflectionsFile: string
  promotionsFile: string
  candidatesFile: string
  goldenTasksDir: string
  goldenRunsFile: string
  goldenScheduleFile: string
  pricesFile: string
  routesFile: string
  receiptsFile: string
  budgetsFile: string
  budgetsJournalFile: string
  /** R210: optional durable per-token budget counter file (defaults to $AGENT_ENV_HOME/token-budget-state.json). */
  tokenBudgetStateFile?: string
  adviceFile: string
  consentsFile: string
  /** R114: SEP-2848 out-of-band approval requests instead of immediate refusal/MRTR. */
  approvalsOutOfBandEnabled?: boolean
  approvalsOutOfBandTtlMs?: number
  irreversibleGuard: boolean
  /** R116 (L5): paid tool preflight, limits and one-time consent. Off by default. */
  paidToolsEnabled: boolean
  paidToolsFile: string
  paidMaxAmount: number
  paidCurrency: string
  paidConsentsFile: string
  paidReceiptsFile: string
  paidConsentTtlMs: number
  /** R150 (L4): optional allowlist of hostnames for URL-mode elicitation; empty allows any HTTPS host. */
  elicitationUrlAllowedHosts: string[]
  /** R138: optional Ed25519 signature on discovery manifest documents. Off by default. */
  serverManifestSigning?: boolean
  /** R120: HMAC provenance for untrusted markers and trusted resources (default on). */
  untrustedProvenance?: boolean
  untrustedKeyFile?: string
  accessMode: 'read' | 'write'
  /** R5 part 2: AGENT_ENV_READONLY=1 hides every non-read-only tool and refuses its calls. */
  readOnly: boolean
  minRoutingTokens: number
  routingOverheadUsd: number
  workflowsFile: string
  promptsFile: string
  orchestratorFile?: string
  collaborationsFile?: string
  interactionLogsFile?: string
  dojoSchedulesFile?: string
  goalsFile?: string
  artifactsDir?: string
  guardConfigFile?: string
  browserSessionTtlMs: number
  maxBrowserSessions: number
  deployRepoRoot?: string
  deployHistoryFile: string
  deployUrl: string
  deployWranglerConfig?: string
  deployWranglerCommand: string
  deployPlanTtlMs: number
  /** A6: how long deploy_status waits for the live site's /api/health. */
  deployLiveTimeoutMs: number
  cloudflareApiBase: string
  cloudflareApiToken: string
  cloudflareAccountId: string
  cloudflareTimeoutMs: number
  shell: string
  sandboxBackend: 'directory' | 'container'
  sandboxImage: string
  sandboxEgressMode: 'closed' | 'allowlist'
  sandboxEgressHosts: string[]
  sandboxMaxMemoryMb: number
  sandboxMaxCpuSeconds: number
  sandboxMaxOutputBytes: number
  commandTimeoutMs: number
  maxTimeoutMs: number
  maxOutputChars: number
  artifactTtlMs: number
  artifactMaxBytes: number
  artifactMaxStoreBytes: number
  artifactMaxEntries: number
  allowUnsafeCommands: boolean
  traceRetention: number
  /** R12: bounded parsed-trace cache and per-session usage limits. */
  traceCacheMaxEntries: number
  traceCacheMaxBytes: number
  traceCacheTtlMs: number
  /** R12: bounded ContextGuard sessions, failures and read cache. */
  contextGuardMaxSessions: number
  contextGuardMaxFailures: number
  contextGuardCacheMaxEntries: number
  contextGuardCacheMaxBytes: number
  contextGuardCacheMaxTotalBytes: number
  contextGuardRecentEvents: number
  contextGuardSessionTtlMs: number
  /** R12: bounded console in-memory maps. */
  externalMcpSessionsMax: number
  memorySessionsMax: number
  sseTicketsMax: number
  /** Lifetime of a one-time SSE stream ticket in milliseconds (default 60 s). */
  sseTicketTtlMs: number
  authFailureKeysMax: number
  scopeElevationsMax: number
  elevationLogMax: number
  /** R608: per-owner limits; the global caps above stay unchanged. */
  ownerSessionLimit: number
  ownerSessionTtlMs: number
  ownerElevationLimit: number
  ownerCacheLimit: number
  ownerLimitsHard: boolean
  otelEnabled: boolean
  otelEndpoint: string
  otelServiceName: string
  otelTimeoutMs: number
  dockerBin: string
  dockerTimeoutMs: number
  publicHost: string
  /** Browser origins explicitly allowed to call /mcp (besides the request's own origin). */
  mcpAllowedOrigins: string[]
  browserBin: string
  browserTimeoutMs: number
  requiredTools: string[]
  fetchTimeoutMs: number
  /** R8c: central per-call time budget and resilience policy. */
  toolTimeoutMs: number
  toolTimeoutOverrides: Record<string, number>
  retryMaxAttempts: number
  retryBaseMs: number
  circuitFailureThreshold: number
  circuitCooldownMs: number
  idempotencyTtlMs: number
  /** R8c: test-only switch to allow loopback/private targets for SSRF guard. */
  ssrfAllowLocal: boolean
  /** R9: token cost control, estimated from tool result size (chars / 4). */
  tokenBudgetPerCall: number
  tokenBudgetPerSession: number
  tokenBudgetWarningPct: number
  tokenBudgetHardStopPct: number
  /** OAuth: maximum number of dynamically registered public clients. */
  oauthMaxClients: number
  /** R10: skill promotion gate thresholds and trace-derived candidate registry. */
  skillGateFile: string
  skillMinSuccessfulRuns: number
  skillMinSuccessRatePct: number
  skillMinConfidenceUpperPct: number
  skillMaxCostRatioPct: number
  skillCandidateMaxAgeHours: number
  skillMaxConsecutiveFailures: number
  skillDemoteAfterBadRuns: number
  skillBaselineCostTokens: number
  webMaxBytes: number
  sourceMaxSkills: number
  sourceMaxFiles: number
  /** R527: automatic skill catalog sync. Enabled by default; disable with AGENT_ENV_SKILL_SYNC=0. */
  skillSyncEnabled: boolean
  skillSyncIntervalMs: number
  skillSyncMaxSources: number
  skillSyncBackoffMs: number
  /** R546: conscious opt-in to baseline auto-download for built-in sources. Off by default. */
  skillSyncAutoDownloadBuiltins: boolean
  /** R527: SLA watch interval for breach events and snooze reminders. */
  slaWatchIntervalMs: number
  /** R538: configurable orphan export retention threshold (default 24 hours). */
  slaExportOrphanMaxAgeMs: number
  /** R539: automatic retention prune schedule (dry-run by default). */
  retentionPruneScheduleEnabled: boolean
  retentionPruneIntervalMs: number
  retentionPruneDryRun: boolean
  retentionPruneOrphanMaxAgeMs: number
  /** R528: SLA routing by team/on-call, second-level delay and daily digest hour. */
  slaRoutes: SlaRouteMap
  slaSecondLevelMinutes: number
  slaDigestHourUtc: number
  /** R529: estimated USD per 1M tokens for osiris_* feedback cost. */
  osirisCostPerMillionTokensUsd: number
  /** R531: hours-like milliseconds before an accepted osiris task without verification is stalled. */
  osirisStallMs: number
  /** R532: milliseconds after the first stall alert before the second-level escalation fires. */
  osirisStallLevel2Ms: number
  githubApi: string
  githubRaw: string
  githubToken: string
  skillsShApi: string
  mcpRegistry: string
  uiHost: string
  uiPort: number
  uiToken: string
  authMaxFailures: number
  authLockMs: number
  /** R54: local usage learning counters, report and ranking. */
  usageLearning: boolean
  usageRanking: boolean
  usageLearningFile: string
  usageLearningTtlMs: number
  usageLearningMaxBytes: number
  usageRankingWeight: number
  usageRankingDecayMs: number
  usagePinLimit: number
  usageLearningScope: 'global' | 'caller'
  usageLearningWarmupObservations: number
  usageLearningMaxCallers: number
  /** R63: next-step hints from learned tool-to-tool transitions. */
  usageHints: boolean
  usageHintMinObservations: number
  usageHintLeadRatio: number
  usageTaskGapMs: number
  /** R152: numeric tool_search cost hint in _meta.next_step. */
  usageSearchHint: boolean
  usageSearchHintMinCalls: number
  usageSearchHintTokenRatio: number
}

const workspaceDir = resolve(process.env.AGENT_ENV_WORKSPACE_DIR?.trim() || process.cwd())
const extraWorkspaceRoots = (() => {
  const raw =
    process.env.AGENT_ENV_EXTRA_ROOTS?.trim() ||
    process.env.AGENT_ENV_ALLOWED_WORKSPACES?.trim() ||
    ''
  if (!raw) return []
  const sep = delimiter === ':' ? ':' : ';'
  const seen = new Set<string>([workspaceDir])
  const out: string[] = []
  for (const part of raw.split(new RegExp(`[,${sep}]`))) {
    const clean = part.trim()
    if (!clean || clean.includes('\0')) continue
    const abs = resolve(clean)
    if (!seen.has(abs)) {
      seen.add(abs)
      out.push(abs)
    }
  }
  return out
})()
const home = resolve(
  process.env.AGENT_ENV_HOME?.trim() ||
    join(workspaceDir, '.agent-env') ||
    join(homedir(), '.agent-env'),
)

export const config: Config = {
  name: SERVER_CARD_NAME,
  version: readProductVersion('0.1.76'),
  agentLabel: process.env.AGENT_ENV_LABEL?.trim() || 'agent',
  home,
  workspaceDir,
  extraWorkspaceRoots,
  memoryDir: resolve(process.env.AGENT_ENV_MEMORY_DIR?.trim() || join(home, 'memory')),
  skillsDir: resolve(process.env.AGENT_ENV_SKILLS_DIR?.trim() || join(home, 'skills')),
  sandboxDir: resolve(process.env.AGENT_ENV_SANDBOX_DIR?.trim() || join(home, 'sandbox')),
  tracesDir: resolve(process.env.AGENT_ENV_TRACES_DIR?.trim() || join(home, 'traces')),
  handoversDir: resolve(process.env.AGENT_ENV_HANDOVERS_DIR?.trim() || join(home, 'handovers')),
  snapshotsDir: resolve(process.env.AGENT_ENV_SNAPSHOTS_DIR?.trim() || join(home, 'snapshots')),
  appsDir: resolve(process.env.AGENT_ENV_APPS_DIR?.trim() || join(home, 'apps')),
  browserDir: resolve(process.env.AGENT_ENV_BROWSER_DIR?.trim() || join(home, 'browser')),
  sourcesCacheDir: resolve(process.env.AGENT_ENV_SOURCES_CACHE_DIR?.trim() || join(home, 'sources-cache')),
  tokensFile: resolve(process.env.AGENT_ENV_TOKENS_FILE?.trim() || join(home, 'tokens.json')),
  appsFile: resolve(process.env.AGENT_ENV_APPS_FILE?.trim() || join(home, 'apps.json')),
  sourcesFile: resolve(process.env.AGENT_ENV_SOURCES_FILE?.trim() || join(home, 'sources.json')),
  tasksFile: resolve(process.env.AGENT_ENV_TASKS_FILE?.trim() || join(home, 'tasks.json')),
  secretsFile: resolve(process.env.AGENT_ENV_SECRETS_FILE?.trim() || join(home, 'secrets.json')),
  secretKey: process.env.AGENT_ENV_SECRET_KEY?.trim() || '',
  graphFile: resolve(process.env.AGENT_ENV_GRAPH_FILE?.trim() || join(home, 'graph.json')),
  embeddingsFile: resolve(process.env.AGENT_ENV_EMBEDDINGS_FILE?.trim() || join(home, 'embeddings.json')),
  policiesFile: resolve(process.env.AGENT_ENV_POLICIES_FILE?.trim() || join(home, 'policies.json')),
  approvalsFile: resolve(process.env.AGENT_ENV_APPROVALS_FILE?.trim() || join(home, 'approvals.json')),
  reflectionsFile: resolve(process.env.AGENT_ENV_REFLECTIONS_FILE?.trim() || join(home, 'reflections.json')),
  evalsFile: resolve(process.env.AGENT_ENV_EVALS_FILE?.trim() || join(home, 'evals.json')),
  runsFile: resolve(process.env.AGENT_ENV_RUNS_FILE?.trim() || join(home, 'runs.json')),
  pagesDeploymentsFile: resolve(process.env.AGENT_ENV_PAGES_FILE?.trim() || join(home, 'cloudflare-pages.json')),
  databasesDir: resolve(process.env.AGENT_ENV_DATABASES_DIR?.trim() || join(home, 'databases')),
  mcpBridgeFile: resolve(process.env.AGENT_ENV_MCP_BRIDGE_FILE?.trim() || join(home, 'mcp-bridge.json')),
  automationsFile: resolve(process.env.AGENT_ENV_AUTOMATIONS_FILE?.trim() || join(home, 'automations.json')),
  inferenceProvidersFile: resolve(process.env.AGENT_ENV_INFERENCE_FILE?.trim() || join(home, 'inference-providers.json')),
  inferenceTimeoutMs: intEnv('AGENT_ENV_INFERENCE_TIMEOUT_MS', 90_000),
  samplingEnabled: boolEnv('AGENT_ENV_SAMPLING_ENABLED', false),
  // R588: SEP-2792 language negotiation is on by default; MCP_USER_LANGUAGE=off keeps old behavior.
  mcpUserLanguage: onOffEnv('MCP_USER_LANGUAGE', true),
  mcpHeaderMismatchMode: (() => {
    const raw = (process.env.MCP_HEADER_MISMATCH_MODE ?? process.env.AGENT_ENV_MCP_HEADER_MISMATCH_MODE ?? '').trim().toLowerCase().replace(/_/g, '-')
    return raw === 'log-only' || raw === 'log' || raw === 'observe' ? 'log-only' as const : 'error' as const
  })(),
  ragIndexFile: resolve(process.env.AGENT_ENV_RAG_FILE?.trim() || join(home, 'rag-index.json')),
  testRunsDir: resolve(process.env.AGENT_ENV_TEST_RUNS_DIR?.trim() || join(home, 'test-runs')),
  outcomesFile: resolve(process.env.AGENT_ENV_OUTCOMES_FILE?.trim() || join(home, 'outcomes', 'outcomes.jsonl')),
  promptHistoryFile: resolve(process.env.AGENT_ENV_PROMPT_HISTORY_FILE?.trim() || join(home, 'prompt-history.jsonl')),
  promptHistoryEnabled: boolEnv('AGENT_ENV_PROMPT_HISTORY', true),
  promptHistoryMaxBytes: intEnv('AGENT_ENV_PROMPT_HISTORY_MAX_BYTES', 4 * 1024 * 1024),
  observabilityTaskArchiveMaxBytes: intEnv('AGENT_ENV_TASK_ARCHIVE_MAX_BYTES', 20 * 1024 * 1024),
  observabilityTaskArchiveMaxFiles: intEnv('AGENT_ENV_TASK_ARCHIVE_MAX_FILES', 90),
  instinctsEnabled: boolEnv('AGENT_ENV_INSTINCTS_ENABLED', false),
  instinctHooksEnabled: boolEnv('AGENT_ENV_INSTINCT_HOOKS_ENABLED', false),
  instinctsShared: boolEnv('AGENT_ENV_INSTINCTS_SHARED', true),
  instinctsFile: resolve(process.env.AGENT_ENV_INSTINCTS_FILE?.trim() || join(home, 'instincts.json')),
  contextOptimizerFile: resolve(
    process.env.AGENT_ENV_CONTEXT_OPTIMIZER_FILE?.trim() || join(home, 'context-optimizer.json'),
  ),
  contextOptimizerBudget: Math.min(4000, Math.max(200, intEnv('AGENT_ENV_CONTEXT_PACK_BUDGET', 900))),
  contextPackStateFile: resolve(process.env.AGENT_ENV_CONTEXT_PACK_STATE_FILE?.trim() || join(home, 'context-packs.json')),
  groundedReflectionsFile: resolve(
    process.env.AGENT_ENV_GROUNDED_REFLECTIONS_FILE?.trim() || join(home, 'reflections', 'grounded.jsonl'),
  ),
  promotionsFile: resolve(process.env.AGENT_ENV_PROMOTIONS_FILE?.trim() || join(home, 'promotions', 'promotions.jsonl')),
  candidatesFile: resolve(
    process.env.AGENT_ENV_CANDIDATES_FILE?.trim() || join(home, 'trajectories', 'candidates.jsonl'),
  ),
  goldenTasksDir: resolve(process.env.AGENT_ENV_GOLDEN_TASKS_DIR?.trim() || join(home, 'golden', 'tasks')),
  goldenRunsFile: resolve(process.env.AGENT_ENV_GOLDEN_RUNS_FILE?.trim() || join(home, 'golden', 'runs.jsonl')),
  goldenScheduleFile: resolve(
    process.env.AGENT_ENV_GOLDEN_SCHEDULE_FILE?.trim() || join(home, 'golden', 'schedule.json'),
  ),
  pricesFile: resolve(process.env.AGENT_ENV_PRICES_FILE?.trim() || join(home, 'routing', 'prices.json')),
  routesFile: resolve(process.env.AGENT_ENV_ROUTES_FILE?.trim() || join(home, 'routing', 'routes.jsonl')),
  receiptsFile: resolve(process.env.AGENT_ENV_RECEIPTS_FILE?.trim() || join(home, 'routing', 'receipts.jsonl')),
  budgetsFile: resolve(process.env.AGENT_ENV_BUDGETS_FILE?.trim() || join(home, 'budgets.json')),
  budgetsJournalFile: resolve(process.env.AGENT_ENV_BUDGETS_JOURNAL_FILE?.trim() || join(home, 'budgets.jsonl')),
  tokenBudgetStateFile: process.env.AGENT_ENV_TOKEN_BUDGET_STATE_FILE?.trim()
    ? resolve(process.env.AGENT_ENV_TOKEN_BUDGET_STATE_FILE.trim())
    : undefined,
  adviceFile: resolve(process.env.AGENT_ENV_ADVICE_FILE?.trim() || join(home, 'optimization', 'advice.jsonl')),
  consentsFile: resolve(process.env.AGENT_ENV_CONSENTS_FILE?.trim() || join(home, 'consents', 'consents.jsonl')),
  approvalsOutOfBandEnabled: boolEnv('AGENT_ENV_APPROVALS_OUT_OF_BAND_ENABLED', false),
  approvalsOutOfBandTtlMs: intEnv('AGENT_ENV_APPROVALS_OUT_OF_BAND_TTL_MS', 900_000),
  irreversibleGuard: boolEnv('AGENT_ENV_IRREVERSIBLE_GUARD', true),
  // R116: no wallet and no payment key in the server; preflight only. The
  // switch is off by default, so every existing tool keeps its old behaviour.
  paidToolsEnabled: boolEnv('AGENT_ENV_PAID_TOOLS_ENABLED', false),
  paidToolsFile: resolve(process.env.AGENT_ENV_PAID_TOOLS_FILE?.trim() || join(home, 'paid-tools.json')),
  paidMaxAmount: (() => {
    const raw = process.env.AGENT_ENV_PAID_MAX_AMOUNT?.trim()
    const parsed = raw ? Number.parseFloat(raw) : Number.NaN
    return Number.isFinite(parsed) && parsed >= 0 ? parsed : 1
  })(),
  paidCurrency: (process.env.AGENT_ENV_PAID_CURRENCY?.trim() || 'USD').toUpperCase(),
  paidConsentsFile: resolve(
    process.env.AGENT_ENV_PAID_CONSENTS_FILE?.trim() || join(home, 'paid', 'consents.jsonl'),
  ),
  paidReceiptsFile: resolve(
    process.env.AGENT_ENV_PAID_RECEIPTS_FILE?.trim() || join(home, 'paid', 'receipts.jsonl'),
  ),
  paidConsentTtlMs: intEnv('AGENT_ENV_PAID_CONSENT_TTL_MS', 10 * 60_000),
  // R150: empty allowlist means any HTTPS host is allowed for URL elicitation.
  elicitationUrlAllowedHosts: (process.env.AGENT_ENV_ELICITATION_URL_ALLOWED_HOSTS ?? '')
    .split(',')
    .map((entry) => entry.trim().toLowerCase())
    .filter((entry) => entry.length > 0),
  // R138: signed manifest stays optional and off by default; it reuses the
  // encrypted snapshot/audit signing key and never exports the private half.
  serverManifestSigning: boolEnv('AGENT_ENV_SERVER_MANIFEST_SIGNING', false),
  // R120: the HMAC key stays local in AGENT_ENV_HOME; the kill switch is off-only.
  untrustedProvenance: boolEnv('AGENT_ENV_UNTRUSTED_PROVENANCE', true),
  untrustedKeyFile: resolve(
    process.env.AGENT_ENV_UNTRUSTED_KEY_FILE?.trim() || join(home, 'untrusted-provenance.key'),
  ),
  accessMode: process.env.AGENT_ENV_ACCESS?.trim().toLowerCase() === 'read' ? 'read' : 'write',
  readOnly: boolEnv('AGENT_ENV_READONLY', false),
  minRoutingTokens: intEnv('AGENT_ENV_MIN_ROUTING_TOKENS', 1_000),
  routingOverheadUsd: Number.parseFloat(process.env.AGENT_ENV_ROUTING_OVERHEAD_USD?.trim() || '0.00002') || 0.00002,
  workflowsFile: resolve(process.env.AGENT_ENV_WORKFLOWS_FILE?.trim() || join(home, 'workflows.json')),
  promptsFile: resolve(process.env.AGENT_ENV_PROMPTS_FILE?.trim() || join(home, 'prompts.json')),
  orchestratorFile: resolve(process.env.AGENT_ENV_ORCHESTRATOR_FILE?.trim() || join(home, 'orchestrator.json')),
  collaborationsFile: resolve(process.env.AGENT_ENV_COLLABORATIONS_FILE?.trim() || join(home, 'collaborations.json')),
  interactionLogsFile: resolve(process.env.AGENT_ENV_INTERACTION_LOGS_FILE?.trim() || join(home, 'interaction-logs.json')),
  dojoSchedulesFile: resolve(process.env.AGENT_ENV_DOJO_SCHEDULES_FILE?.trim() || join(home, 'dojo-schedules.json')),
  goalsFile: resolve(process.env.AGENT_ENV_GOALS_FILE?.trim() || join(home, 'goals.json')),
  artifactsDir: resolve(process.env.AGENT_ENV_ARTIFACTS_DIR?.trim() || join(home, 'artifacts')),
  guardConfigFile: resolve(process.env.AGENT_ENV_GUARD_CONFIG_FILE?.trim() || join(home, 'context-guard.json')),
  browserSessionTtlMs: intEnv('AGENT_ENV_BROWSER_SESSION_TTL_MS', 10 * 60_000),
  maxBrowserSessions: intEnv('AGENT_ENV_MAX_BROWSER_SESSIONS', 4),
  // Roadmap A6: where the console is deployed, what it is deployed from and
  // where the deploy history lives. Every value is a path or a name; no secret.
  deployRepoRoot: process.env.AGENT_ENV_DEPLOY_REPO_ROOT?.trim() || undefined,
  deployHistoryFile: resolve(process.env.AGENT_ENV_DEPLOYMENTS_FILE?.trim() || join(home, 'deployments.jsonl')),
  deployUrl: (process.env.AGENT_ENV_DEPLOY_URL?.trim() || 'https://your-server.example').replace(/\/+$/, ''),
  deployWranglerConfig: process.env.AGENT_ENV_WRANGLER_CONFIG?.trim() || undefined,
  deployWranglerCommand: process.env.AGENT_ENV_WRANGLER_CMD?.trim() || 'npx --no-install wrangler',
  deployPlanTtlMs: intEnv('AGENT_ENV_DEPLOY_PLAN_TTL_MS', 10 * 60_000),
  deployLiveTimeoutMs: intEnv('AGENT_ENV_DEPLOY_LIVE_TIMEOUT_MS', 8_000),
  cloudflareApiBase: process.env.CLOUDFLARE_API_BASE?.trim() || 'https://api.cloudflare.com/client/v4',
  cloudflareApiToken: process.env.CLOUDFLARE_API_TOKEN?.trim() || '',
  cloudflareAccountId: process.env.CLOUDFLARE_ACCOUNT_ID?.trim() || '',
  cloudflareTimeoutMs: intEnv('AGENT_ENV_CLOUDFLARE_TIMEOUT_MS', 120_000),
  shell: process.env.AGENT_ENV_SHELL?.trim() || (process.platform === 'win32' ? 'powershell.exe' : 'bash'),
  // D4: the container backend is opt-in; the directory backend stays the default
  // so an install without Docker keeps working, and a refused backend never
  // reports a success it did not run.
  sandboxBackend: process.env.AGENT_ENV_SANDBOX_BACKEND?.trim().toLowerCase() === 'container' ? 'container' : 'directory',
  sandboxImage: process.env.AGENT_ENV_SANDBOX_IMAGE?.trim() || 'node:22-alpine',
  sandboxEgressMode: listEnv('AGENT_ENV_SANDBOX_EGRESS', []).length > 0 ? 'allowlist' : 'closed',
  sandboxEgressHosts: listEnv('AGENT_ENV_SANDBOX_EGRESS', []).map((host) => host.trim().toLowerCase()),
  sandboxMaxMemoryMb: intEnv('AGENT_ENV_SANDBOX_MAX_MEMORY_MB', 512),
  sandboxMaxCpuSeconds: intEnv('AGENT_ENV_SANDBOX_MAX_CPU_SECONDS', 30),
  sandboxMaxOutputBytes: intEnv('AGENT_ENV_SANDBOX_MAX_OUTPUT_BYTES', 24_000),
  commandTimeoutMs: intEnv('AGENT_ENV_COMMAND_TIMEOUT_MS', 30_000),
  maxTimeoutMs: intEnv('AGENT_ENV_MAX_TIMEOUT_MS', 180_000),
  maxOutputChars: intEnv('AGENT_ENV_MAX_OUTPUT_CHARS', 24_000),
  artifactTtlMs: intEnv('AGENT_ENV_ARTIFACT_TTL_MS', 24 * 3600_000),
  artifactMaxBytes: intEnv('AGENT_ENV_ARTIFACT_MAX_BYTES', 24 * 1024 * 1024),
  artifactMaxStoreBytes: intEnv('AGENT_ENV_ARTIFACT_MAX_STORE_BYTES', 128 * 1024 * 1024),
  artifactMaxEntries: intEnv('AGENT_ENV_ARTIFACT_MAX_ENTRIES', 200),
  allowUnsafeCommands: boolEnv('AGENT_ENV_ALLOW_UNSAFE_COMMANDS', false),
  traceRetention: intEnv('AGENT_ENV_TRACE_RETENTION', 4000),
  traceCacheMaxEntries: intEnv('AGENT_ENV_TRACE_CACHE_MAX_EVENTS', 5000),
  traceCacheMaxBytes: intEnv('AGENT_ENV_TRACE_CACHE_MAX_BYTES', 8_000_000),
  traceCacheTtlMs: intEnv('AGENT_ENV_TRACE_CACHE_TTL_MS', 30_000),
  contextGuardMaxSessions: intEnv('AGENT_ENV_CONTEXT_GUARD_MAX_SESSIONS', 150),
  contextGuardMaxFailures: intEnv('AGENT_ENV_CONTEXT_GUARD_MAX_FAILURES', 100),
  contextGuardCacheMaxEntries: intEnv('AGENT_ENV_CONTEXT_GUARD_CACHE_MAX_ENTRIES', 50),
  contextGuardCacheMaxBytes: intEnv('AGENT_ENV_CONTEXT_GUARD_CACHE_MAX_BYTES', 1_000_000),
  contextGuardCacheMaxTotalBytes: intEnv('AGENT_ENV_CONTEXT_GUARD_CACHE_MAX_TOTAL_BYTES', 8_000_000),
  contextGuardRecentEvents: intEnv('AGENT_ENV_CONTEXT_GUARD_RECENT_EVENTS', 60),
  contextGuardSessionTtlMs: intEnv('AGENT_ENV_CONTEXT_GUARD_SESSION_TTL_MS', 24 * 3600_000),
  externalMcpSessionsMax: intEnv('AGENT_ENV_EXTERNAL_MCP_SESSIONS_MAX', 200),
  memorySessionsMax: intEnv('AGENT_ENV_MEMORY_SESSIONS_MAX', 200),
  sseTicketsMax: intEnv('AGENT_ENV_SSE_TICKETS_MAX', 200),
  sseTicketTtlMs: intEnv('AGENT_ENV_SSE_TICKET_TTL_MS', 60_000),
  authFailureKeysMax: intEnv('AGENT_ENV_AUTH_FAILURE_KEYS_MAX', 1000),
  scopeElevationsMax: intEnv('AGENT_ENV_SCOPE_ELEVATIONS_MAX', 200),
  elevationLogMax: intEnv('AGENT_ENV_ELEVATION_LOG_MAX', 100),
  ...ownerLimitConfigFromEnv(),
  otelEnabled: boolEnv('AGENT_ENV_OTEL', false),
  otelEndpoint: process.env.AGENT_ENV_OTEL_ENDPOINT?.trim() || 'http://127.0.0.1:4318/v1/traces',
  otelServiceName: process.env.AGENT_ENV_OTEL_SERVICE_NAME?.trim() || 'mcp-aio',
  otelTimeoutMs: intEnv('AGENT_ENV_OTEL_TIMEOUT_MS', 1_000),
  dockerBin: process.env.AGENT_ENV_DOCKER?.trim() || 'docker',
  dockerTimeoutMs: intEnv('AGENT_ENV_DOCKER_TIMEOUT_MS', 45_000),
  publicHost: process.env.AGENT_ENV_PUBLIC_HOST?.trim() || '127.0.0.1',
  mcpAllowedOrigins: listEnv('AGENT_ENV_MCP_ALLOWED_ORIGINS', []),
  browserBin: process.env.AGENT_ENV_BROWSER?.trim() || '',
  browserTimeoutMs: intEnv('AGENT_ENV_BROWSER_TIMEOUT_MS', 20_000),
  requiredTools: listEnv('AGENT_ENV_REQUIRED_TOOLS', ['node', 'npm', 'git']),
  fetchTimeoutMs: intEnv('AGENT_ENV_FETCH_TIMEOUT_MS', 15_000),
  toolTimeoutMs: intEnv('AGENT_ENV_TOOL_TIMEOUT_MS', 15_000),
  toolTimeoutOverrides: parseTimeoutOverrides(process.env.AGENT_ENV_TOOL_TIMEOUT_OVERRIDES),
  retryMaxAttempts: intEnv('AGENT_ENV_RETRY_MAX_ATTEMPTS', 2),
  retryBaseMs: intEnv('AGENT_ENV_RETRY_BASE_MS', 250),
  circuitFailureThreshold: intEnv('AGENT_ENV_CIRCUIT_FAILURE_THRESHOLD', 3),
  circuitCooldownMs: intEnv('AGENT_ENV_CIRCUIT_COOLDOWN_MS', 30_000),
  idempotencyTtlMs: intEnv('AGENT_ENV_IDEMPOTENCY_TTL_MS', 600_000),
  ssrfAllowLocal: boolEnv('AGENT_ENV_SSRF_ALLOW_LOCAL', false),
  tokenBudgetPerCall: intEnv('AGENT_ENV_TOKEN_BUDGET_PER_CALL', 25_000),
  tokenBudgetPerSession: intEnv('AGENT_ENV_TOKEN_BUDGET_PER_SESSION', 2_000_000),
  tokenBudgetWarningPct: intEnv('AGENT_ENV_TOKEN_BUDGET_WARNING_PCT', 80),
  tokenBudgetHardStopPct: intEnv('AGENT_ENV_TOKEN_BUDGET_HARD_STOP_PCT', 100),
  oauthMaxClients: intEnv('AGENT_ENV_OAUTH_MAX_CLIENTS', 50),
  skillGateFile: resolve(
    process.env.AGENT_ENV_SKILL_GATE_FILE?.trim() || join(home, 'skills', '.gate', 'skill-gate.jsonl'),
  ),
  skillMinSuccessfulRuns: intEnv('AGENT_ENV_SKILL_MIN_SUCCESSFUL_RUNS', 5),
  skillMinSuccessRatePct: intEnv('AGENT_ENV_SKILL_MIN_SUCCESS_RATE_PCT', 90),
  skillMinConfidenceUpperPct: intEnv('AGENT_ENV_SKILL_MIN_CONFIDENCE_UPPER_PCT', 80),
  skillMaxCostRatioPct: intEnv('AGENT_ENV_SKILL_MAX_COST_RATIO_PCT', 100),
  skillCandidateMaxAgeHours: intEnv('AGENT_ENV_SKILL_CANDIDATE_MAX_AGE_HOURS', 168),
  skillMaxConsecutiveFailures: intEnv('AGENT_ENV_SKILL_MAX_CONSECUTIVE_FAILURES', 3),
  skillDemoteAfterBadRuns: intEnv('AGENT_ENV_SKILL_DEMOTE_AFTER_BAD_RUNS', 2),
  skillBaselineCostTokens: intEnv('AGENT_ENV_SKILL_BASELINE_COST_TOKENS', 1200),
  webMaxBytes: intEnv('AGENT_ENV_WEB_MAX_BYTES', 512_000),
  sourceMaxSkills: intEnv('AGENT_ENV_SOURCE_MAX_SKILLS', 60),
  sourceMaxFiles: intEnv('AGENT_ENV_SOURCE_MAX_FILES', 20),
  skillSyncEnabled: boolEnv('AGENT_ENV_SKILL_SYNC', true),
  skillSyncIntervalMs: intEnv('AGENT_ENV_SKILL_SYNC_INTERVAL_MS', 6 * 60 * 60_000),
  skillSyncMaxSources: intEnv('AGENT_ENV_SKILL_SYNC_MAX_SOURCES', 12),
  skillSyncBackoffMs: intEnv('AGENT_ENV_SKILL_SYNC_BACKOFF_MS', 15 * 60_000),
  skillSyncAutoDownloadBuiltins: boolEnv('AGENT_ENV_SKILL_SYNC_AUTO_DOWNLOAD_BUILTINS', false),
  slaWatchIntervalMs: intEnv('AGENT_ENV_SLA_WATCH_INTERVAL_MS', 60_000),
  slaExportOrphanMaxAgeMs: (() => {
    const msRaw = process.env.AGENT_ENV_SLA_EXPORT_ORPHAN_MAX_AGE_MS?.trim()
    if (msRaw && /^\d+$/.test(msRaw)) return Math.max(60_000, Math.min(365 * 24 * 60 * 60_000, Number(msRaw)))
    const hoursRaw = process.env.AGENT_ENV_SLA_EXPORT_ORPHAN_MAX_AGE_HOURS?.trim()
    const hours = hoursRaw && /^\d+$/.test(hoursRaw) ? Math.max(1, Math.min(8760, Number(hoursRaw))) : Math.round(SLA_EXPORT_ORPHAN_MAX_AGE_MS / 3_600_000)
    return hours * 3_600_000
  })(),
  retentionPruneScheduleEnabled: boolEnv('AGENT_ENV_RETENTION_PRUNE_SCHEDULE_ENABLED', true),
  retentionPruneIntervalMs: boundedIntEnv('AGENT_ENV_RETENTION_PRUNE_INTERVAL_MS', 6 * 60 * 60_000, 100, 7 * 24 * 60 * 60_000),
  retentionPruneDryRun: boolEnv('AGENT_ENV_RETENTION_PRUNE_DRY_RUN', true),
  retentionPruneOrphanMaxAgeMs: (() => {
    const msRaw = process.env.AGENT_ENV_RETENTION_PRUNE_ORPHAN_MAX_AGE_MS?.trim()
    if (msRaw && /^\d+$/.test(msRaw)) return Math.max(60_000, Math.min(365 * 24 * 60 * 60_000, Number(msRaw)))
    const hoursRaw = process.env.AGENT_ENV_RETENTION_PRUNE_ORPHAN_MAX_AGE_HOURS?.trim() || process.env.AGENT_ENV_SLA_EXPORT_ORPHAN_MAX_AGE_HOURS?.trim()
    if (hoursRaw && /^\d+$/.test(hoursRaw)) return Math.max(1, Math.min(8760, Number(hoursRaw))) * 3_600_000
    return (() => {
      const localMsRaw = process.env.AGENT_ENV_SLA_EXPORT_ORPHAN_MAX_AGE_MS?.trim()
      if (localMsRaw && /^\d+$/.test(localMsRaw)) return Math.max(60_000, Math.min(365 * 24 * 60 * 60_000, Number(localMsRaw)))
      return SLA_EXPORT_ORPHAN_MAX_AGE_MS
    })()
  })(),
  slaRoutes: parseSlaRoutes(process.env.AGENT_ENV_SLA_ROUTES),
  slaSecondLevelMinutes: intEnv('AGENT_ENV_SLA_SECOND_LEVEL_MINUTES', 30),
  slaDigestHourUtc: boundedIntEnv('AGENT_ENV_SLA_DIGEST_HOUR_UTC', 8, 0, 23),
  osirisCostPerMillionTokensUsd: boundedFloatEnv('AGENT_ENV_OSIRIS_COST_PER_MILLION_TOKENS_USD', 0.6, 0, 1000),
  osirisStallMs: boundedIntEnv('AGENT_ENV_OSIRIS_STALL_MS', 24 * 60 * 60_000, 1_000, 30 * 24 * 60 * 60_000),
  osirisStallLevel2Ms: boundedIntEnv('AGENT_ENV_OSIRIS_STALL_LEVEL2_MS', 60 * 60_000, 1_000, 30 * 24 * 60 * 60_000),
  githubApi: process.env.AGENT_ENV_GITHUB_API?.trim() || 'https://api.github.com',
  githubRaw: process.env.AGENT_ENV_GITHUB_RAW?.trim() || 'https://raw.githubusercontent.com',
  githubToken: process.env.GITHUB_TOKEN?.trim() || process.env.AGENT_ENV_GITHUB_TOKEN?.trim() || '',
  skillsShApi: process.env.AGENT_ENV_SKILLS_SH_API?.trim() || 'https://skills.sh/api',
  mcpRegistry: process.env.AGENT_ENV_MCP_REGISTRY?.trim() || 'https://registry.modelcontextprotocol.io',
  uiHost: process.env.AGENT_ENV_UI_HOST?.trim() || '127.0.0.1',
  uiPort: intEnv('AGENT_ENV_UI_PORT', 4319),
  uiToken: process.env.AGENT_ENV_UI_TOKEN?.trim() || '',
  authMaxFailures: intEnv('AGENT_ENV_AUTH_MAX_FAILURES', 10),
  authLockMs: intEnv('AGENT_ENV_AUTH_LOCK_MS', 5 * 60_000),
  // R54: learning stays local in AGENT_ENV_HOME. AGENT_ENV_USAGE_LEARNING=0
  // turns the counters, ranking and report off; AGENT_ENV_USAGE_RANKING=0
  // keeps the counters and report but disables the ranking bonus.
  usageLearning: boolEnv('AGENT_ENV_USAGE_LEARNING', true),
  usageRanking: boolEnv('AGENT_ENV_USAGE_RANKING', true),
  usageLearningFile: resolve(
    process.env.AGENT_ENV_USAGE_LEARNING_FILE?.trim() || join(home, 'usage-learning.json'),
  ),
  usageLearningTtlMs: intEnv('AGENT_ENV_USAGE_LEARNING_TTL_MS', 30 * 24 * 3600_000),
  usageLearningMaxBytes: intEnv('AGENT_ENV_USAGE_LEARNING_MAX_BYTES', 262_144),
  usageRankingWeight: Number.parseFloat(process.env.AGENT_ENV_USAGE_RANKING_WEIGHT ?? '') || 4,
  usageRankingDecayMs: intEnv('AGENT_ENV_USAGE_RANKING_DECAY_MS', 7 * 24 * 3600_000),
  usagePinLimit: intEnv('AGENT_ENV_USAGE_PIN_LIMIT', 5),
  // R127: caller keeps separate ranking spaces keyed by sha256(tokenId).
  usageLearningScope: (process.env.AGENT_ENV_USAGE_LEARNING_SCOPE?.trim().toLowerCase() === 'caller'
    ? 'caller'
    : 'global') as 'global' | 'caller',
  usageLearningWarmupObservations: intEnv('AGENT_ENV_USAGE_LEARNING_WARMUP_OBSERVATIONS', 5),
  usageLearningMaxCallers: intEnv('AGENT_ENV_USAGE_LEARNING_MAX_CALLERS', 32),
  // R63: same local mechanism; AGENT_ENV_USAGE_LEARNING=0 turns pairs and hints off.
  usageHints: boolEnv('AGENT_ENV_USAGE_HINTS', true),
  usageHintMinObservations: intEnv('AGENT_ENV_USAGE_HINT_MIN_OBSERVATIONS', 5),
  usageHintLeadRatio: Number.parseFloat(process.env.AGENT_ENV_USAGE_HINT_LEAD_RATIO ?? '') || 1.5,
  usageTaskGapMs: intEnv('AGENT_ENV_USAGE_TASK_GAP_MS', 5 * 60_000),
  // R152: search-cost next_step, threshold by numbers only; 0 disables the hint.
  usageSearchHint: boolEnv('AGENT_ENV_USAGE_SEARCH_HINT', true),
  usageSearchHintMinCalls: intEnv('AGENT_ENV_USAGE_SEARCH_HINT_MIN_CALLS', 3),
  usageSearchHintTokenRatio:
    Number.parseFloat(process.env.AGENT_ENV_USAGE_SEARCH_HINT_TOKEN_RATIO ?? '') || 1,
}
