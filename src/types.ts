export type NavSection =
  | 'overview'
  | 'inference'
  | 'workflows'
  | 'prompts'
  | 'mcp-catalog'
  | 'dojo'
  | 'orchestrator'
  | 'collaboration'
  | 'interaction-log'
  | 'dojo-scheduler'
  | 'timeline'
  | 'batches'
  | 'approvals'
  | 'git'
  | 'database'
  | 'automations'
  | 'skills'
  | 'training'
  | 'reflections'
  | 'health'
  | 'heatmap'
  | 'graph'
  | 'memory-fusion'
  | 'workspace'
  | 'sandboxes'
  | 'cloudflare'
  | 'access'
  | 'optimization-journal'
  | 'skill-matrix'

export interface AuthStatusResponse {
  configured: boolean
  envTokenConfigured: boolean
  claimedAt: string | null
  geminiConfigured: boolean
  aiConfigured?: boolean
}

export interface SessionInfo {
  sessionToken: string
  role: 'admin' | 'agent'
  label: string
  scopes: string[]
}

export type AgentRunStatus =
  | 'queued'
  | 'running'
  | 'awaiting_approval'
  | 'cancelling'
  | 'succeeded'
  | 'failed'
  | 'cancelled'
  | 'timed_out'

export interface AgentRunStep {
  index: number
  ts: string
  kind: 'thought' | 'tool_call' | 'approval_wait' | 'tool_result' | 'final_answer' | 'error' | 'system'
  title: string
  tool?: string
  argsSummary?: string
  outputExcerpt?: string
  truncated?: boolean
  durationMs?: number
  tokens?: number
  traceId?: string
  approvalId?: string
}

export interface AgentRunRecord {
  id: string
  idempotencyKey: string | null
  sessionId: string
  title: string
  prompt: string
  skillSlug: string | null
  skillVersion: string | null
  evalSuiteId: string | null
  providerId?: string | null
  model?: string | null
  allowedToolGroups: string[]
  status: AgentRunStatus
  maxSteps: number
  maxDurationMs: number
  maxTokenBudget: number
  stepsUsed: number
  tokensUsed: number
  pendingApprovalId: string | null
  finalOutput: string | null
  errorReason: string | null
  budgetExceeded: 'steps' | 'duration' | 'tokens' | null
  steps: AgentRunStep[]
  createdAt: string
  startedAt: string | null
  updatedAt: string
  finishedAt: string | null
}

export type BatchTaskStatus =
  | 'pending'
  | 'running'
  | 'awaiting_approval'
  | 'succeeded'
  | 'failed'
  | 'blocked'
  | 'cancelled'

export type BatchStatus =
  | 'queued'
  | 'running'
  | 'succeeded'
  | 'partial'
  | 'failed'
  | 'cancelled'

export type BatchFailurePolicy = 'skip_dependents' | 'fail_fast'

export type TaskPriorityTier = 'critical' | 'high' | 'normal' | 'low'

export interface BatchTaskRecord {
  key: string
  title: string
  prompt: string
  priority?: TaskPriorityTier
  dependsOn: string[]
  wave: number
  skillSlug: string | null
  skillVersion: string | null
  providerId: string | null
  model: string | null
  allowedToolGroups: string[]
  maxSteps: number
  maxDurationMs: number
  maxTokenBudget: number
  status: BatchTaskStatus
  runId: string | null
  stepsUsed: number
  tokensUsed: number
  outputExcerpt: string | null
  error: string | null
  startedAt: string | null
  finishedAt: string | null
}

export interface BatchRecord {
  id: string
  name: string
  description: string
  status: BatchStatus
  concurrency: number
  governorAppliedLimit?: number
  governorPressureLevel?: 'nominal' | 'elevated' | 'high' | 'critical'
  governorNote?: string | null
  failurePolicy: BatchFailurePolicy
  passUpstreamContext: boolean
  tasks: BatchTaskRecord[]
  totalWaves: number
  totalTokensUsed: number
  createdBy: string
  createdAt: string
  startedAt: string | null
  updatedAt: string
  finishedAt: string | null
}

export type BatchGovernorPressureLevel = 'nominal' | 'elevated' | 'high' | 'critical'

export interface ResourceGovernorConfig {
  autoThrottleEnabled: boolean
  priorityBalancingEnabled: boolean
  minConcurrencyFloor: number
  maxConcurrencyCeiling: number
  criticalReservedSlots: number
  manualOverrideLimit: number | null
  targetP95LatencyMs: number
  minTargetSuccessRatePct: number
  maxAcceptableErrorRatePct: number
  cpuLoadThresholdPct: number
  memoryThresholdPct: number
  updatedAt: string
}

export interface ResourceGovernorAdjustmentEvent {
  ts: string
  previousLimit: number
  newLimit: number
  pressureLevel: BatchGovernorPressureLevel
  reason: string
}

export interface LoadBalancerTierPolicy {
  tier: TaskPriorityTier
  maxConcurrency: number
  guaranteedSlots: number
  status: 'unthrottled' | 'prioritized' | 'throttled' | 'deferred'
  rationale: string
}

export interface SystemLoadBalancerState {
  priorityBalancingEnabled: boolean
  criticalReservedSlots: number
  minTargetSuccessRatePct: number
  tierLimits: Record<TaskPriorityTier, number>
  tierPolicies: LoadBalancerTierPolicy[]
}

export interface ResourceGovernorTelemetry {
  evaluatedAt: string
  config: ResourceGovernorConfig
  pressureLevel: BatchGovernorPressureLevel
  recommendedConcurrency: number
  effectiveConcurrencyLimit: number
  adaptationReason: string
  loadBalancer: SystemLoadBalancerState
  metrics: {
    cpuLoadPct: number
    cpuCores: number
    memoryUsedMb: number
    memoryTotalMb: number
    memoryUtilizationPct: number
    activeRunsCount: number
    activeBatchesCount: number
    historicalRunsAnalyzed: number
    historicalP95LatencyMs: number
    historicalAvgLatencyMs: number
    historicalSuccessRatePct: number
    historicalErrorRatePct: number
    recentTimeoutsOrFailures: number
  }
  history: ResourceGovernorAdjustmentEvent[]
}

export interface BatchDetailResponse {
  batch: BatchRecord
  runsByTaskKey: Record<string, AgentRunRecord>
}

export type PolicyAction = 'allow' | 'require_approval' | 'deny'
export type RiskLevel = 'low' | 'medium' | 'high'

export interface ToolPolicyRule {
  id: string
  toolPattern: string
  riskLevel: RiskLevel
  action: PolicyAction
  description: string
  matchCondition?: 'always' | 'http_mutating' | 'workspace_write' | 'git_mutating'
  updatedAt: string
}

export interface ApprovalRequestRecord {
  id: string
  runId: string | null
  sessionId: string
  agent: string
  tool: string
  target: string
  argsSummary: string
  paramsHash: string
  riskLevel: RiskLevel
  reason: string
  status: 'pending' | 'approved' | 'rejected' | 'expired'
  createdAt: string
  expiresAt: string
  decidedAt: string | null
  decidedBy: string | null
  decisionNote: string | null
  consumedAt: string | null
}

export interface SkillMeta {
  name: string
  slug: string
  description: string
  updatedAt: string
  files: string[]
  author: string | null
  authors: string[]
  source: string | null
  sourceUrl: string | null
  versionCount?: number
  latestVersion?: string
}

export interface SkillRecord extends SkillMeta {
  instructions: string
}

export interface SkillVersionRecord {
  version: number
  versionId: string
  name: string
  slug: string
  description: string
  instructions: string
  author: string | null
  reason: string | null
  reflectionId: string | null
  contentHash: string
  chars: number
  createdAt: string
}

export type SkillOptimizationCategory =
  | 'verb_reduction'
  | 'step_reorder'
  | 'tool_group_prune'
  | 'memory_preinject'
  | 'cache_pattern'

export interface SkillOptimizationRecord {
  id: string
  skillSlug: string
  skillVersionBefore: string
  skillVersionAfter: string
  category: SkillOptimizationCategory
  title: string
  description: string
  beforeAfterComparison: {
    latencyBeforeMs: number
    latencyAfterMs: number
    latencyDeltaPct: number
    costBeforeTokens: number
    costAfterTokens: number
    costDeltaPct: number
    successRateBeforePct: number
    successRateAfterPct: number
    successRateDeltaPct: number
  }
  diffMarkdown: string
  evidenceTraceIds: string[]
  author: string
  createdAt: string
}

export interface AgentInsightFinding {
  id: string
  skillSlug: string | null
  tracePattern: string
  category: SkillOptimizationCategory
  title: string
  observation: string
  recommendedRefactoring: string
  estimatedTokenSavingsPerRun: number
  estimatedLatencySavingsMs: number
  confidenceScore: number
  evidenceTraceCount: number
  suggestedDiffMarkdown: string
  createdAt: string
  status: 'pending_review' | 'applied' | 'dismissed'
}

export interface SkillPruningMember {
  slug: string
  name: string
  namespace: string
  author: string | null
  latestVersion: string
  matchedTools: string[]
  overlapScorePct: number
  chars: number
  estimatedTokens: number
}

export interface SkillPruningCandidateCluster {
  id: string
  title: string
  sharedTools: string[]
  primaryToolGroup: string
  agentNamespaces: string[]
  memberSkills: SkillPruningMember[]
  similarityScorePct: number
  duplicateLinesCount: number
  estimatedTokenSavings: number
  suggestedConsolidatedSlug: string
  suggestedConsolidatedName: string
  suggestedDescription: string
  suggestedInstructions: string
}

export interface SkillPruningAnalysisReport {
  analyzedAt: string
  totalSkillsScanned: number
  totalNamespacesCount: number
  clustersCount: number
  totalEstimatedTokenSavings: number
  clusters: SkillPruningCandidateCluster[]
}

export interface SkillPruningConsolidationResult {
  clusterId: string
  sharedSkill: {
    slug: string
    name: string
    versionId: string
    chars: number
  }
  refactoredMembers: Array<{
    slug: string
    previousVersion: string
    newVersion: string
    charsBefore: number
    charsAfter: number
    savedTokens: number
  }>
  totalSavedTokens: number
  consolidatedAt: string
}

export interface SkillDiffLine {
  type: 'context' | 'add' | 'remove'
  lineNumberOld: number | null
  lineNumberNew: number | null
  text: string
}

export interface SkillDiffResult {
  slug: string
  fromVersion: string
  toVersion: string
  addedLines: number
  removedLines: number
  descriptionChanged: boolean
  fromDescription: string
  toDescription: string
  lines: SkillDiffLine[]
}

export type EvalAssertionKind =
  | 'tool_called'
  | 'no_tool_errors'
  | 'output_contains'
  | 'output_not_contains'
  | 'file_exists'
  | 'max_tokens'

export interface EvalAssertion {
  id: string
  kind: EvalAssertionKind
  target: string
  description: string
}

export interface EvalSuite {
  id: string
  name: string
  description: string
  targetSkillSlug: string | null
  prompt: string
  allowedToolGroups: string[]
  maxSteps: number
  timeoutMs: number
  assertions: EvalAssertion[]
  createdAt: string
  updatedAt: string
}

export interface EvalAssertionOutcome {
  assertionId: string
  kind: EvalAssertionKind
  description: string
  passed: boolean
  evidence: string
}

export interface EvalRunRecord {
  id: string
  suiteId: string
  suiteName: string
  skillSlug: string | null
  skillVersion: string | null
  runId: string
  sessionId: string
  passed: boolean
  passedAssertions: number
  totalAssertions: number
  assertionOutcomes: EvalAssertionOutcome[]
  tokensUsed: number
  durationMs: number
  stepsUsed: number
  createdAt: string
}

export interface TraceEvent {
  id: string
  ts: string
  sessionId: string
  agent: string
  kind: 'session-start' | 'session-end' | 'tool' | 'custom'
  tool?: string
  status: 'ok' | 'error'
  durationMs?: number
  args?: string
  error?: string
  outputChars?: number
  tokens?: number
}

export interface TraceAnalysis {
  generatedAt: string
  totals: {
    events: number
    calls: number
    errors: number
    errorRate: number
    averageMs: number
    p50Ms: number
    p95Ms: number
    maxMs: number
    tokens: number
    averageTokens: number
    errorTokens: number
  }
  tools: Array<{
    tool: string
    calls: number
    errors: number
    errorRate: number
    p50Ms: number
    p95Ms: number
    tokens: number
    averageTokens: number
  }>
  sessions: Array<{
    sessionId: string
    agent: string
    startedAt: string
    endedAt: string | null
    calls: number
    errors: number
    durationMs: number
    active: boolean
    tokens: number
  }>
  duplicates: Array<{
    tool: string
    args: string
    count: number
    tokens: number
    saving: number
  }>
  failures: Array<{
    tool: string
    count: number
    message: string
    lastAt: string
  }>
  insights: string[]
}

export interface AgentHealthDailyPoint {
  date: string
  totalCalls: number
  okCalls: number
  errorCount: number
  successRate: number | null
  skillUsageCount: number
  skillBreakdown: Record<string, number>
  avgLatencyMs: number
  tokens: number
}

export interface AgentSkillUsageStat {
  skill: string
  count: number
  successCount: number
  errorCount: number
  lastUsedAt: string
}

export interface AgentErrorCluster {
  tool: string
  message: string
  count: number
  lastAt: string
}

export interface AgentHealthProfile {
  agent: string
  status: 'healthy' | 'degraded' | 'critical' | 'idle'
  totalCalls: number
  okCalls: number
  errorCount: number
  successRate: number | null
  errorRate: number
  errorsPerDay: number
  skillUsageTotal: number
  uniqueSkillsUsed: number
  avgLatencyMs: number
  p95LatencyMs: number
  totalTokens: number
  sessionsCount: number
  runsCount: number
  lastActiveAt: string | null
  daily: AgentHealthDailyPoint[]
  skillUsage: AgentSkillUsageStat[]
  topSkillNames: string[]
  topErrors: AgentErrorCluster[]
}

export interface AgentHealthResponse {
  generatedAt: string
  days: number
  selectedAgent: string | null
  agents: Array<{
    agent: string
    status: 'healthy' | 'degraded' | 'critical' | 'idle'
    totalCalls: number
    errorCount: number
    successRate: number | null
    skillUsageTotal: number
    lastActiveAt: string | null
  }>
  profile: AgentHealthProfile
}

export interface ReflectionEvidenceItem {
  traceId: string
  tool: string
  ts: string
  status: 'ok' | 'error'
  rawExcerpt: string
  durationMs: number | null
  tokens: number | null
}

export interface CandidateRuleProposal {
  id: string
  kind: 'skill_patch' | 'memory_rule'
  targetName: string
  title: string
  rationale: string
  proposedContent: string
  proposedDescription?: string
  tags?: string[]
  status: 'pending' | 'applied' | 'rejected'
  appliedAt: string | null
  appliedVersionId: string | null
}

export interface ReflectionReport {
  id: string
  sessionId: string
  title: string
  severity: 'low' | 'medium' | 'high' | 'critical'
  confidence: 'low' | 'medium' | 'high'
  verificationStatus: 'observation_only' | 'hypothesis' | 'verified_by_eval' | 'applied_to_skill'
  observations: string[]
  rootCauseHypothesis: string
  evidence: ReflectionEvidenceItem[]
  proposals: CandidateRuleProposal[]
  generatedBy: 'deterministic-analyzer' | 'gemini-reflection' | 'operator'
  createdAt: string
  updatedAt: string
}

export type GraphEntityKind =
  | 'memory'
  | 'skill'
  | 'task'
  | 'trace'
  | 'session'
  | 'handover'
  | 'reflection'
  | 'eval'
  | 'run'

export type GraphRelation =
  | 'derived_from_trace'
  | 'validates_skill'
  | 'improves_skill'
  | 'relates_to'
  | 'blocks_task'
  | 'produced_by_run'
  | 'evidences_finding'
  | 'authored_in_session'

export interface KnowledgeNode {
  ref: string
  kind: GraphEntityKind
  id: string
  label: string
  subtitle: string
  updatedAt: string
  degree: number
}

export interface KnowledgeEdge {
  id: string
  fromKind: GraphEntityKind
  fromId: string
  toKind: GraphEntityKind
  toId: string
  relation: GraphRelation
  note: string | null
  weight: number
  author: string
  createdAt: string
}

export interface GraphSearchNeighbor {
  ref: string
  kind: GraphEntityKind
  id: string
  label: string
  relation: GraphRelation
  direction: 'out' | 'in'
  note: string | null
}

export interface GraphFullTextHit {
  ref: string
  kind: GraphEntityKind
  id: string
  label: string
  subtitle: string
  excerpt: string
  score: number
  matchedFields: string[]
  tags: string[]
  updatedAt: string
  degree: number
  neighbors: GraphSearchNeighbor[]
}

export interface GraphFullTextSearchResponse {
  query: string
  terms: string[]
  total: number
  countsByKind: Partial<Record<GraphEntityKind, number>>
  hits: GraphFullTextHit[]
  matchedEdgeIds: string[]
  matchedNodes: KnowledgeNode[]
  lexicalHits: Array<{ key: string; excerpt: string; score: number }>
  semanticUsed: boolean
  semanticHits: Array<{ ref: string; kind: string; id: string; title: string; excerpt: string; similarity: number }>
}

export interface MemoryRecord {
  key: string
  value: string
  tags: string[]
  author: string | null
  authors: string[]
  sessionId: string | null
  createdAt: string
  updatedAt: string
}

export type TaskStatus = 'todo' | 'doing' | 'done' | 'dropped'

export interface TaskRecord {
  id: string
  title: string
  status: TaskStatus
  note: string
  agent: string
  createdAt: string
  updatedAt: string
}

export interface HandoverRecord {
  id: string
  sessionId: string
  agent: string
  title: string
  summary: string
  done: string[]
  next: string[]
  blockers: string[]
  artifacts: string[]
  createdAt: string
  updatedAt: string
}

export interface WorkspaceWalkEntry {
  path: string
  size: number
  type: 'file' | 'directory'
}

export interface SourceRecordView {
  id: string
  kind: 'github' | 'git' | 'url' | 'skills-sh' | 'mcp'
  label: string
  target: string
  path: string
  ref: string
  builtin: boolean
  lastSyncAt: string | null
  lastError: string | null
  cachedCount: number | null
}

export interface TokenPublicRecord {
  id: string
  label: string
  role: 'admin' | 'agent'
  scopes: string[]
  mcpProfile?: 'gateway' | 'minimal' | 'coding' | 'orchestrator' | 'research' | 'ops' | 'full' | null
  mcpAllowedGroups?: string[] | null
  defaultSessionId?: string | null
  prefix: string
  createdAt: string
  expiresAt: string | null
  lastUsedAt: string | null
  uses: number
  revokedAt: string | null
  expired: boolean
  active: boolean
}

export interface SecretMetaRecord {
  name: string
  description: string
  length: number
  author: string
  createdAt: string
  updatedAt: string
}

export interface HostedAppsResponse {
  engine: {
    available: boolean
    binary?: string
    serverVersion?: string
    clientVersion?: string
    error?: string
    hint?: string
  }
  apps: Array<{
    name: string
    mode: 'container' | 'compose'
    status: string
    url: string | null
    image: string
    container: string | null
    project: string | null
    updatedAt: string
    lastError: string | null
  }>
}

export interface OverviewResponse {
  caller: { role: 'admin' | 'agent'; label: string; scopes: string[] }
  geminiConfigured: boolean
  aiConfigured?: boolean
  activeInferenceProvider?: {
    id: string
    name: string
    apiFormat: 'gemini' | 'openai-compatible' | 'anthropic'
    defaultModel: string
    configured: boolean
  } | null
  toolGroups: Array<{ group: string; tools: string[] }>
  totalTools: number
  endpoints: {
    mcpHttpUrl: string
    stdioSnippet: string
  }
  counts: {
    memories: number
    skills: number
    tasks: { total: number; todo: number; doing: number; done: number; dropped: number; open: number }
    traces: { events: number; sessions: number; lastAt: string | null; errors: number }
    handovers: number
    runs: number
    activeRuns: number
    pendingApprovals: number
    reflections: number
    evalSuites: number
    evalPassRate: number | null
    graphEdges: number
    sources: number
    secrets: number
    tokens: number
    dockerAvailable: boolean
  }
  recentRuns: AgentRunRecord[]
  pendingApprovals: ApprovalRequestRecord[]
  openTasks: TaskRecord[]
  recentReflections: ReflectionReport[]
}

export type CloudflareCredentialSource = 'env' | 'secret_store' | 'missing'

export interface CloudflareStatusView {
  configured: boolean
  tokenConfigured: boolean
  accountConfigured: boolean
  tokenSource: CloudflareCredentialSource
  accountSource: CloudflareCredentialSource
  verified: boolean
  verificationError: string | null
  projectsCount: number | null
  localDeploymentsCount: number
}

export interface CloudflareProjectSummary {
  id: string
  name: string
  subdomain: string | null
  productionUrl: string | null
  productionBranch: string
  domains: string[]
  createdOn: string | null
  latestDeploymentUrl: string | null
  latestDeploymentStatus: string | null
  latestDeploymentCreatedAt: string | null
}

export interface CloudflareDeploymentSummary {
  id: string
  shortId: string
  projectName: string
  environment: 'production' | 'preview'
  url: string | null
  aliases: string[]
  branch: string | null
  commitMessage: string | null
  status: string
  createdOn: string | null
  modifiedOn: string | null
  localRecordId: string | null
  buildRan: boolean
}

export interface PagesLocalDeploymentRecord {
  id: string
  cloudflareId: string | null
  projectName: string
  branch: string | null
  environment: 'production' | 'preview'
  url: string | null
  productionUrl: string | null
  sourceScope: 'workspace' | 'sandbox'
  sourcePath: string
  outputPath: string
  buildRan: boolean
  buildScript: string | null
  buildLogs: string
  filesUploaded: number
  totalBytes: number
  status: 'succeeded' | 'failed'
  error: string | null
  author: string
  createdAt: string
}

export interface CloudflareDeploymentLogsView {
  projectName: string
  deploymentId: string
  total: number
  lines: Array<{ ts: string; line: string }>
  localBuildLogs: string | null
  localRecord: PagesLocalDeploymentRecord | null
}

export interface CatalogToolItem {
  name: string
  title: string
  description: string
  inputSchema?: Record<string, unknown>
  annotations?: Record<string, unknown> | null
  policy?: { action: PolicyAction; riskLevel: RiskLevel }
  isBridgedNative?: boolean
  stats?: {
    calls: number
    errors: number
    p50Ms: number
    averageTokens: number
  } | null
}

export type BridgePinStatus = 'unpinned' | 'pinned' | 'drift_detected'

export interface BridgeToolDriftEvent {
  toolName: string
  kind: 'added' | 'removed' | 'modified'
  oldHash: string | null
  newHash: string | null
  oldDescription?: string | null
  newDescription?: string | null
  detectedAt: string
}

export interface BridgedToolMeta {
  name: string
  description: string
  inputSchema?: Record<string, unknown>
  schemaHash?: string
}

export interface BridgedServerRecord {
  id: string
  name: string
  transport: 'streamable-http' | 'sse' | 'stdio'
  url: string | null
  command: string | null
  args: string[]
  secretName: string | null
  authHeaderName: string
  authPrefix: string
  envVarName: string | null
  enabled: boolean
  exposeNativeTools?: boolean
  tools: BridgedToolMeta[]
  pinStatus?: BridgePinStatus
  pinnedFingerprint?: string | null
  pinnedAt?: string | null
  pinnedToolHashes?: Record<string, string>
  driftEvents?: BridgeToolDriftEvent[]
  lastSyncAt: string | null
  lastError: string | null
  createdAt: string
  updatedAt: string
}

export interface McpResourceItem {
  uri: string
  name: string
  title?: string
  description?: string
  mimeType?: string
}

export interface McpResourceTemplateItem {
  uriTemplate: string
  name: string
  title?: string
  description?: string
  mimeType?: string
}

export interface McpPromptItem {
  name: string
  title?: string
  description?: string
  arguments?: Array<{
    name: string
    description?: string
    required?: boolean
  }>
}

export interface GitFileStatus {
  path: string
  indexStatus: string
  worktreeStatus: string
}

export interface GitStatusView {
  isRepo: boolean
  branch: string | null
  upstream: string | null
  ahead: number
  behind: number
  clean: boolean
  staged: GitFileStatus[]
  unstaged: GitFileStatus[]
  untracked: string[]
}

export interface GitBranchEntry {
  name: string
  current: boolean
  commit: string
  subject: string
}

export interface GitCommitEntry {
  hash: string
  shortHash: string
  authorName: string
  authorEmail: string
  date: string
  subject: string
}

export interface SqliteDatabaseSummary {
  name: string
  bytes: number
  updatedAt: string
  tablesCount: number
}

export interface SqliteColumnInfo {
  cid: number
  name: string
  type: string
  notnull: boolean
  defaultValue: string | null
  pk: boolean
}

export interface SqliteTableSchema {
  name: string
  type: 'table' | 'view'
  sql: string
  rowCount: number | null
  columns: SqliteColumnInfo[]
}

export interface SqliteSchemaView {
  database: string
  bytes: number
  tables: SqliteTableSchema[]
  indexes: Array<{ name: string; tableName: string; sql: string }>
}

export interface SqliteQueryResult {
  database: string
  columns: string[]
  rows: Record<string, unknown>[]
  rowCount: number
  truncated: boolean
  durationMs: number
}

export interface CronJobRecord {
  id: string
  name: string
  intervalMinutes: number
  cronExpr: string | null
  actionType: 'agent_run' | 'mcp_tool'
  prompt: string | null
  toolName: string | null
  toolArgs: Record<string, unknown>
  allowedToolGroups: string[]
  enabled: boolean
  lastRunAt: string | null
  nextRunAt: string | null
  lastStatus: 'idle' | 'running' | 'ok' | 'error'
  lastOutput: string | null
  runCount: number
  author: string
  createdAt: string
  updatedAt: string
}

export interface WebhookRecord {
  id: string
  slug: string
  name: string
  actionType: 'agent_run' | 'mcp_tool'
  promptTemplate: string | null
  toolName: string | null
  toolArgs: Record<string, unknown>
  allowedToolGroups: string[]
  secretPrefix: string
  enabled: boolean
  triggerCount: number
  lastTriggeredAt: string | null
  lastStatus: 'idle' | 'ok' | 'error'
  lastError: string | null
  author: string
  createdAt: string
  updatedAt: string
}

export interface AutomationExecutionRecord {
  id: string
  sourceType: 'cron' | 'webhook'
  sourceId: string
  sourceName: string
  actionType: 'agent_run' | 'mcp_tool'
  status: 'ok' | 'error'
  runId: string | null
  summary: string
  durationMs: number
  createdAt: string
}

export interface BrowserSessionSummary {
  id: string
  url: string
  title: string
  width: number
  height: number
  createdAt: string
  lastActivityAt: string
}

export interface BrowserInspectResult {
  sessionId: string
  url: string
  title: string
  text: string
  truncated: boolean
  interactiveElements: Array<{
    tag: string
    type: string | null
    text: string
    name: string | null
    id: string | null
    href: string | null
    selector: string
  }>
}

export type InferenceApiFormat = 'gemini' | 'openai-compatible' | 'anthropic'

export interface InferenceProviderPreset {
  presetId: string
  name: string
  apiFormat: InferenceApiFormat
  baseUrl: string
  defaultModel: string
  suggestedModels: string[]
  defaultEnvVar: string
  defaultSecretName: string
  description: string
  docsHint: string
}

export interface InferenceProviderView {
  id: string
  presetId: string | null
  name: string
  apiFormat: InferenceApiFormat
  baseUrl: string
  defaultModel: string
  models: string[]
  secretName: string | null
  envVarName: string | null
  extraHeaders: Record<string, string>
  enabled: boolean
  builtin: boolean
  configured: boolean
  credentialSource: 'env' | 'secret_store' | 'missing'
  isDefault: boolean
  lastTestedAt: string | null
  lastTestOk: boolean | null
  lastTestError: string | null
  createdAt: string
  updatedAt: string
}

export interface InferenceProvidersResponse {
  providers: InferenceProviderView[]
  defaultProviderId: string
  anyConfigured: boolean
  presets: InferenceProviderPreset[]
  availableSecrets: string[]
}

export interface InferenceTestResult {
  ok: boolean
  providerId: string
  providerName: string
  model: string
  latencyMs: number
  replyExcerpt: string | null
  discoveredModelsCount: number | null
  error: string | null
}

export interface RagCollectionSummary {
  name: string
  documentsCount: number
  chunksCount: number
  totalChars: number
  updatedAt: string
}

export interface RagDocumentRecord {
  id: string
  collection: string
  title: string
  sourcePath: string | null
  tags: string[]
  contentHash: string
  chunkCount: number
  charCount: number
  createdAt: string
  updatedAt: string
}

export interface RagSearchHit {
  score: number
  docId: string
  collection: string
  title: string
  sourcePath: string | null
  chunkIndex: number
  startLine: number
  endLine: number
  excerpt: string
  tags: string[]
}

export type WorkflowStepKind = 'mcp_tool' | 'ai_prompt' | 'agent_run'

export interface WorkflowStepDefinition {
  id: string
  title: string
  kind: WorkflowStepKind
  toolName?: string | null
  toolArgs?: Record<string, unknown>
  prompt?: string | null
  systemPrompt?: string | null
  providerId?: string | null
  model?: string | null
  allowedToolGroups?: string[]
  skillSlug?: string | null
  maxSteps?: number
  waitForCompletion?: boolean
  continueOnError?: boolean
}

export interface WorkflowDefinition {
  id: string
  name: string
  description: string
  tags: string[]
  steps: WorkflowStepDefinition[]
  author: string
  createdAt: string
  updatedAt: string
}

export interface WorkflowStepOutcome {
  stepId: string
  title: string
  kind: WorkflowStepKind
  status: 'ok' | 'error' | 'skipped'
  output: string
  error: string | null
  durationMs: number
  providerId?: string | null
  model?: string | null
  runId?: string | null
}

export interface WorkflowRunRecord {
  id: string
  workflowId: string
  workflowName: string
  status: 'running' | 'succeeded' | 'failed'
  inputs: Record<string, string>
  stepResults: WorkflowStepOutcome[]
  triggeredBy: string
  startedAt: string
  finishedAt: string | null
  durationMs: number
}

export interface PromptArgumentSpec {
  name: string
  description: string
  required: boolean
  defaultValue?: string
}

export interface PromptTemplateRecord {
  slug: string
  title: string
  description: string
  category: string
  template: string
  arguments: PromptArgumentSpec[]
  builtin: boolean
  author: string
  createdAt: string
  updatedAt: string
}

export interface McpResourceCatalogItem {
  uri: string
  title: string
  mimeType: string
  group: string
}

export interface ManagedProcessSummary {
  id: string
  name: string
  command: string
  workdir: 'sandbox' | 'workspace'
  cwd: string
  pid: number | null
  status: 'running' | 'exited' | 'stopped' | 'error'
  exitCode: number | null
  signal: string | null
  startedAt: string
  endedAt: string | null
  logLinesCount: number
}

export type ProfilerPatternKind =
  | 'duplicate_call'
  | 'repeated_sequence'
  | 'retry_loop'
  | 'latency_bottleneck'

export type ProfilerSeverity = 'low' | 'medium' | 'high'

export interface ProfilerPattern {
  id: string
  kind: ProfilerPatternKind
  severity: ProfilerSeverity
  title: string
  description: string
  occurrences: number
  wastedTokens: number
  wastedDurationMs: number
  tools: string[]
  affectedRunIds: string[]
  affectedSessionIds: string[]
  evidenceSample: string
}

export type ProfilerSuggestionKind =
  | 'extract_skill'
  | 'refactor_skill'
  | 'cache_memory_rule'
  | 'retry_guard'

export interface ProfilerSuggestion {
  id: string
  kind: ProfilerSuggestionKind
  impact: ProfilerSeverity
  title: string
  rationale: string
  estimatedTokenSavings: number
  targetName: string
  proposedDescription: string
  proposedContent: string
  sourcePatternId: string
  alreadyExists: boolean
}

export interface ProfilerRunOption {
  id: string
  sessionId: string
  title: string
  status: string
  skillSlug: string | null
  stepsUsed: number
  tokensUsed: number
  createdAt: string
}

export interface AgentProfilerReport {
  generatedAt: string
  scope: {
    runId: string | null
    sessionId: string | null
  }
  summary: {
    runsAnalyzed: number
    sessionsAnalyzed: number
    totalToolCalls: number
    redundantCalls: number
    wastedTokens: number
    wastedDurationMs: number
    efficiencyScore: number | null
    repeatedSequencesCount: number
    retryLoopsCount: number
    activeRunsCount: number
  }
  patterns: ProfilerPattern[]
  suggestions: ProfilerSuggestion[]
  recentRuns: ProfilerRunOption[]
}

export interface SkillSemanticHit {
  slug: string
  name: string
  description: string
  latestVersion: string
  updatedAt: string
  similarity: number
  similarityPct: number
  matchedConcepts: string[]
  matchedTerms: string[]
  excerpt: string
  vectorSource: 'gemini-embedding-2' | 'local-vector-cosine'
}

export interface SkillSemanticSearchResponse {
  query: string
  engine: 'gemini-embedding-2' | 'local-vector-cosine'
  totalSkills: number
  indexedSkills: number
  hits: SkillSemanticHit[]
}

export interface PolicySimulationResponse {
  simulatedAt: string
  hypotheticalRulesCount: number
  scenarioOutcomes: Array<{
    index: number
    label: string
    tool: string
    target: string
    paramsHash: string
    live: { action: PolicyAction; riskLevel: RiskLevel; ruleId: string; ruleDescription: string }
    hypothetical: { action: PolicyAction; riskLevel: RiskLevel; ruleId: string; ruleDescription: string }
    changed: boolean
  }>
  historicalBacktest: {
    evaluatedCalls: number
    changedCallsCount: number
    newlyBlockedCount: number
    newlyRequiringApprovalCount: number
    newlyAllowedCount: number
    sampleChanges: Array<{
      traceId: string
      ts: string
      sessionId: string
      tool: string
      target: string
      liveAction: PolicyAction
      hypotheticalAction: PolicyAction
      matchedRuleId: string
    }>
  }
}

export interface CostEstimateTier {
  steps: number
  inputTokens: number
  outputTokens: number
  toolResultTokens: number
  redundancyOverheadTokens: number
  totalTokens: number
  estimatedCostUsd: number
  estimatedDurationMs: number
}

export interface TaskCostEstimateReport {
  generatedAt: string
  selectedPricing: {
    model: string
    label: string
    providerFamily: string
    inputUsdPer1M: number
    outputUsdPer1M: number
  }
  historicalBasis: {
    matchedRunsCount: number
    totalRunsCount: number
    historicalRedundancyRate: number
    avgToolTokensPerStep: number
    avgStepDurationMs: number
    confidence: 'low' | 'medium' | 'high'
  }
  staticContextBreakdown: {
    promptTokens: number
    skillTokens: number
    systemAndSchemaTokens: number
    perTurnBaseInputTokens: number
  }
  expected: CostEstimateTier
  conservativeP90: CostEstimateTier
  worstCaseCeiling: CostEstimateTier
  budgetAssessment: {
    maxTokenBudget: number
    fitsExpected: boolean
    fitsP90: boolean
    utilizationExpectedPct: number
  }
  modelComparison: Array<{
    model: string
    label: string
    inputUsdPer1M: number
    outputUsdPer1M: number
    expectedCostUsd: number
    p90CostUsd: number
  }>
  optimizationHints: string[]
}

export interface TimelineSessionSummary {
  sessionId: string
  runId: string | null
  title: string
  agent: string
  status: string
  skillSlug: string | null
  stepsCount: number
  toolCallsCount: number
  errorsCount: number
  reflectionsCount: number
  totalTokens: number
  startedAt: string
  endedAt: string | null
}

export interface TimelineMemoryEntrySnapshot {
  key: string
  valuePreview: string
  tags: string[]
  updatedAt: string
  source: 'trace_mutation' | 'persisted_store'
  changedInCurrentStep: boolean
  changeKind: 'set' | 'deleted' | 'unchanged'
}

export interface TimelineFrame {
  frameIndex: number
  ts: string
  elapsedMs: number
  kind:
    | 'session_start'
    | 'thought'
    | 'tool_call'
    | 'approval_wait'
    | 'tool_result'
    | 'error'
    | 'final_answer'
    | 'reflection'
    | 'session_end'
  title: string
  actor: string
  tool: string | null
  status: 'ok' | 'error' | 'pending'
  argsText: string | null
  outputText: string | null
  durationMs: number | null
  stepTokens: number
  cumulativeTokens: number
  cumulativeErrors: number
  traceId: string | null
  approvalId: string | null
  memorySnapshot: TimelineMemoryEntrySnapshot[]
  activeReflectionsCount: number
}

export interface AgentTimelineSessionDetail {
  sessionId: string
  run: AgentRunRecord | null
  agent: string
  startedAt: string
  endedAt: string | null
  totalFrames: number
  totalTokens: number
  totalDurationMs: number
  frames: TimelineFrame[]
  reflections: ReflectionReport[]
  approvals: ApprovalRequestRecord[]
}

export type CollaborationStatus =
  | 'queued'
  | 'running'
  | 'awaiting_approval'
  | 'cancelling'
  | 'succeeded'
  | 'failed'
  | 'cancelled'

export interface CollaborationAgentSpec {
  id: 'alpha' | 'beta'
  name: string
  role: string
  personaPrompt: string
  skillSlug: string | null
  providerId: string | null
  model: string | null
}

export interface CollaborationTurnEntry {
  index: number
  ts: string
  round: number
  speaker: 'alpha' | 'beta' | 'operator' | 'system'
  speakerName: string
  kind: 'reasoning' | 'tool_call' | 'tool_result' | 'approval_wait' | 'operator_note' | 'synthesis' | 'error'
  content: string
  tool?: string
  argsSummary?: string
  durationMs?: number
  tokens?: number
  approvalId?: string
}

export interface CollaborationSessionRecord {
  id: string
  sessionId: string
  title: string
  problemPrompt: string
  status: CollaborationStatus
  agentAlpha: CollaborationAgentSpec
  agentBeta: CollaborationAgentSpec
  allowedToolGroups: string[]
  maxRounds: number
  currentRound: number
  maxTokenBudget: number
  tokensUsed: number
  pendingApprovalId: string | null
  sharedSynthesis: string | null
  errorReason: string | null
  turns: CollaborationTurnEntry[]
  operatorQueue: string[]
  createdBy: string
  createdAt: string
  startedAt: string | null
  updatedAt: string
  finishedAt: string | null
}

export type AutoSnapshotMilestone =
  | 'dojo_run_succeeded'
  | 'eval_suite_passed'
  | 'skill_evolved'
  | 'collab_resolved'
  | 'manual_checkpoint'
  | 'pre_restore_safety'

export interface SnapshotAutoConfig {
  enabled: boolean
  triggers: AutoSnapshotMilestone[]
  maxRetained: number
  dedupeIdenticalState: boolean
  updatedAt: string
}

export interface SnapshotSignatureEnvelope {
  algorithm: 'Ed25519'
  hashAlgorithm: 'SHA-256'
  keyId: string
  publicKeyFingerprint: string
  publicKeyPem: string
  memoryDigest: string
  graphDigest: string
  skillsDigest: string
  stateRootHash: string
  previousSnapshotId: string | null
  previousStateRootHash: string | null
  signature: string
  signedAt: string
}

export interface WorkspaceSnapshotSummary {
  id: string
  label: string
  milestone: AutoSnapshotMilestone
  runId: string | null
  sessionId: string | null
  evalId: string | null
  skillSlug: string | null
  triggeredBy: string
  counts: {
    memories: number
    graphEdges: number
    skills: number
  }
  envelope: SnapshotSignatureEnvelope
  createdAt: string
}

export interface SnapshotVerificationResult {
  snapshotId: string
  valid: boolean
  signatureValid: boolean
  digestsValid: boolean
  chainValid: boolean
  checkedAt: string
  algorithm: 'Ed25519'
  publicKeyFingerprint: string
  computed: {
    memoryDigest: string
    graphDigest: string
    skillsDigest: string
    stateRootHash: string
  }
  recorded: {
    memoryDigest: string
    graphDigest: string
    skillsDigest: string
    stateRootHash: string
  }
  tamperedComponents: Array<'memory' | 'graph' | 'skills' | 'state_root' | 'signature' | 'chain'>
  reason: string
}

export interface SnapshotWorkspaceDiff {
  snapshotId: string
  identicalToLive: boolean
  memories: {
    addedInLive: string[]
    removedInLive: string[]
    modifiedInLive: string[]
  }
  skills: {
    addedInLive: string[]
    removedInLive: string[]
    modifiedInLive: string[]
  }
  graphEdges: {
    addedInLive: number
    removedInLive: number
  }
}

export interface WorkspaceSnapshotDetailResponse {
  snapshot: WorkspaceSnapshotSummary & {
    payload: {
      memories: Array<{ key: string; value: string; tags: string[]; updatedAt: string }>
      graphEdges: Array<{ id: string; fromKind: string; fromId: string; toKind: string; toId: string; relation: string }>
      skills: Array<{ slug: string; name: string; description: string; latestVersion: string; contentHash: string }>
    }
  }
  verification: SnapshotVerificationResult | null
  diff: SnapshotWorkspaceDiff | null
}

export type LogicFlowStageId =
  | 'orientation'
  | 'memory_graph'
  | 'exploration_io'
  | 'execution_mutation'
  | 'governance_evolution'

export interface LogicFlowStageMeta {
  id: LogicFlowStageId
  order: number
  shortLabel: string
  label: string
  description: string
  groups: string[]
}

export interface HeatmapTraceSample {
  traceId: string
  sessionId: string
  ts: string
  tool: string
  status: 'ok' | 'error'
  durationMs: number
  tokens: number
  excerpt: string
}

export interface HeatmapCellRecord {
  cellKey: string
  skillSlug: string
  skillName: string
  columnId: string
  columnLabel: string
  columnKind: 'stage' | 'tool'
  callCount: number
  okCount: number
  errorCount: number
  errorRate: number
  avgLatencyMs: number
  p50LatencyMs: number
  p95LatencyMs: number
  maxLatencyMs: number
  totalTokens: number
  hotspotScore: number
  topTools: Array<{ tool: string; calls: number; errors: number; avgLatencyMs: number; p95LatencyMs: number }>
  samples: HeatmapTraceSample[]
}

export interface HeatmapSkillSummary {
  skillSlug: string
  skillName: string
  isUnassigned: boolean
  runsCount: number
  sessionsCount: number
  totalCalls: number
  errorCount: number
  errorRate: number
  avgLatencyMs: number
  p50LatencyMs: number
  p95LatencyMs: number
  maxLatencyMs: number
  totalTokens: number
  hotspotScore: number
  dominantStageId: LogicFlowStageId | null
}

export interface LogicFlowTransitionHotspot {
  fromStageId: LogicFlowStageId
  fromStageLabel: string
  toStageId: LogicFlowStageId
  toStageLabel: string
  transitionCount: number
  errorAfterTransitionCount: number
  errorRate: number
  avgNextLatencyMs: number
  p95NextLatencyMs: number
}

export interface PerformanceHeatmapResponse {
  generatedAt: string
  days: number
  filterSkill: string | null
  totals: {
    skillsActive: number
    totalCalls: number
    totalErrors: number
    overallErrorRate: number
    avgLatencyMs: number
    p50LatencyMs: number
    p95LatencyMs: number
    totalTokens: number
  }
  stages: LogicFlowStageMeta[]
  topToolColumns: Array<{ id: string; label: string; group: string; totalCalls: number }>
  skills: HeatmapSkillSummary[]
  stageCells: HeatmapCellRecord[]
  toolCells: HeatmapCellRecord[]
  flowTransitions: LogicFlowTransitionHotspot[]
}

export type SandboxSecurityProfile = 'strict' | 'standard'
export type SandboxNetworkPolicy = 'isolated' | 'loopback-only'
export type SandboxExecutionMode = 'program-args' | 'js-vm' | 'guarded-shell'
export type SandboxExecutionStatus = 'succeeded' | 'failed' | 'blocked' | 'timed_out'

export interface SandboxInstanceRecord {
  id: string
  name: string
  description: string
  profile: SandboxSecurityProfile
  networkPolicy: SandboxNetworkPolicy
  scrubHostEnv: boolean
  allowedBinaries: string[]
  customEnv: Record<string, string>
  maxTimeoutMs: number
  maxMemoryMb: number
  maxOutputChars: number
  rootDir: string
  createdBy: string
  createdAt: string
  updatedAt: string
  lastExecutedAt: string | null
  executionCount: number
  blockedCount: number
}

export interface SandboxFileEntryRecord {
  path: string
  size: number
  sha256: string
  updatedAt: string
}

export interface SandboxExecutionRecord {
  id: string
  sandboxId: string
  sandboxName: string
  mode: SandboxExecutionMode
  status: SandboxExecutionStatus
  program: string
  args: string[]
  commandDisplay: string
  cwdRelative: string
  exitCode: number | null
  durationMs: number
  stdout: string
  stderr: string
  returnValue: string | null
  truncated: boolean
  blockedReason: string | null
  envScrubbed: boolean
  networkPolicy: SandboxNetworkPolicy
  outputSha256: string
  actor: string
  createdAt: string
}

export interface SandboxesListResponse {
  sandboxes: SandboxInstanceRecord[]
  executions: SandboxExecutionRecord[]
}

export interface SandboxDetailResponse {
  sandbox: SandboxInstanceRecord
  files: SandboxFileEntryRecord[]
  executions: SandboxExecutionRecord[]
}

export interface InferenceLatencySample {
  id: string
  ts: string
  providerId: string
  providerName: string
  apiFormat: InferenceApiFormat
  model: string
  endpointKey: string
  tokensPerSec: number
  latencyMs: number
  ttftMs: number
  promptTokens: number
  completionTokens: number
  totalTokens: number
  status: 'ok' | 'error'
  source: 'live_completion' | 'provider_test' | 'dojo_run' | 'active_probe' | 'baseline_telemetry'
  errorExcerpt: string | null
}

export interface EndpointLatencySeriesSummary {
  endpointKey: string
  providerId: string
  providerName: string
  apiFormat: InferenceApiFormat
  model: string
  configured: boolean
  color: string
  samplesCount: number
  successRatePct: number
  avgTokensPerSec: number
  peakTokensPerSec: number
  p50TokensPerSec: number
  p95TokensPerSec: number
  avgLatencyMs: number
  p50LatencyMs: number
  p95LatencyMs: number
  avgTtftMs: number
  lastSampleAt: string | null
  samples: InferenceLatencySample[]
}

export interface InferenceLatencyMonitorResponse {
  generatedAt: string
  totals: {
    endpointsCount: number
    totalSamples: number
    overallAvgTokensPerSec: number
    overallPeakTokensPerSec: number
    overallP50LatencyMs: number
    overallP95LatencyMs: number
    overallSuccessRatePct: number
  }
  endpoints: EndpointLatencySeriesSummary[]
  recentSamples: InferenceLatencySample[]
}

export type ParameterTweakKey =
  | 'maxSteps'
  | 'maxTokenBudget'
  | 'maxDurationMs'
  | 'allowedToolGroups'
  | 'skillVersion'
  | 'model'
  | 'providerId'

export interface ParameterTweakDiff {
  param: ParameterTweakKey
  label: string
  beforeValue: string
  afterValue: string
  deltaSummary: string
  rationale: string
}

export interface AgentParameterConfig {
  skillSlug: string
  skillVersion: string
  providerId: string
  model: string
  maxSteps: number
  maxTokenBudget: number
  maxDurationMs: number
  allowedToolGroups: string[]
}

export interface SkillEvolutionCheckpoint {
  id: string
  sessionId: string
  skillSlug: string
  skillName: string
  title: string
  failureCategory:
    | 'budget_steps_exceeded'
    | 'budget_tokens_exceeded'
    | 'timeout_exceeded'
    | 'missing_tool_group'
    | 'tool_argument_error'
    | 'hallucinated_path'
    | 'policy_rejection'
  failedRunId: string | null
  failedRunStatus: 'failed' | 'timed_out' | 'cancelled'
  failureSymptom: string
  rootCauseAnalysis: string
  recoveryRunId: string | null
  recoveryRunStatus: 'succeeded' | 'running' | 'queued' | 'pending_verification'
  fromSkillVersion: string
  toSkillVersion: string
  beforeParams: AgentParameterConfig
  afterParams: AgentParameterConfig
  parameterTweaks: ParameterTweakDiff[]
  reflectionId: string | null
  snapshotId: string | null
  metricsBefore: {
    successRatePct: number
    avgTokensUsed: number
    avgDurationMs: number
    toolErrorsCount: number
  }
  metricsAfter: {
    successRatePct: number
    avgTokensUsed: number
    avgDurationMs: number
    toolErrorsCount: number
  }
  successRateLiftPct: number
  tokenReductionPct: number
  author: string
  createdAt: string
}

export interface TrainingSessionSummary {
  skillSlug: string
  skillName: string
  checkpointsCount: number
  initialVersion: string
  latestVersion: string
  initialSuccessRatePct: number
  currentSuccessRatePct: number
  netSuccessRateLiftPct: number
  avgTokenReductionPct: number
  dominantFailureCategory: SkillEvolutionCheckpoint['failureCategory']
  tweakedParameters: ParameterTweakKey[]
  lastCheckpointAt: string
  checkpoints: SkillEvolutionCheckpoint[]
}

export interface TrainingSessionsOverviewResponse {
  generatedAt: string
  totals: {
    totalSessions: number
    totalCheckpoints: number
    avgSuccessRateLiftPct: number
    avgTokenReductionPct: number
    verifiedRecoveriesCount: number
    parameterTweakCounts: Record<ParameterTweakKey, number>
  }
  sessions: TrainingSessionSummary[]
  checkpoints: SkillEvolutionCheckpoint[]
}

export interface DojoReplaySimulatedStep {
  stepNumber: number
  frameIndex: number
  kind: 'thought' | 'tool_call' | 'tool_result' | 'final_answer'
  title: string
  tool: string | null
  status: 'ok' | 'error'
  argsSummary: string | null
  outputExcerpt: string
  durationMs: number
  tokens: number
}

export interface DojoReplayForkRecord {
  id: string
  parentSessionId: string
  parentRunId: string | null
  replaySessionId: string
  liveDojoRunId: string | null
  branchTitle: string
  forkFrameIndex: number
  forkFrameTitle: string
  forkFrameTool: string | null
  inheritedFramesCount: number
  inheritedTokensAtFork: number
  inheritedMemoryKeysCount: number
  inheritedMemoryKeys: string[]
  originalConfig: {
    prompt: string
    skillSlug: string | null
    skillVersion: string | null
    allowedToolGroups: string[]
    maxSteps: number
    maxTokenBudget: number
  }
  modifiedConfig: {
    prompt: string
    optimizedPromptUsed: string | null
    injectedContext: string | null
    overrideToolArgs: string | null
    skillSlug: string | null
    skillVersion: string | null
    allowedToolGroups: string[]
    maxSteps: number
    maxTokenBudget: number
    autoOptimizePrompt: boolean
  }
  originalBranchOutcome: {
    status: string
    remainingStepsCount: number
    totalStepsCount: number
    totalTokens: number
    totalDurationMs: number
    errorsCount: number
    finalSummary: string
  }
  replayBranchOutcome: {
    status: 'succeeded' | 'failed'
    simulatedStepsCount: number
    totalStepsCount: number
    totalTokens: number
    totalDurationMs: number
    errorsCount: number
    finalSummary: string
  }
  comparison: {
    outcomeChanged: boolean
    statusTransition: string
    tokenDelta: number
    tokenSavingsPct: number
    durationDeltaMs: number
    speedupPct: number
    errorsEliminated: number
    divergenceAnalysis: string
    parameterChangesSummary: string[]
  }
  simulatedSteps: DojoReplaySimulatedStep[]
  author: string
  createdAt: string
}

export interface MemoryFusionNamespaceMeta {
  id: string
  label: string
  agentRole: string
  color: string
  description: string
  memoriesCount: number
  crossPollinatedInCount: number
  crossPollinatedOutCount: number
  linkedSkills: string[]
}

export interface MemoryFusionNode {
  id: string
  key: string
  topicSlug: string
  label: string
  kind: 'memory' | 'skill' | 'reflection'
  namespace: string
  valuePreview: string
  tags: string[]
  author: string
  degree: number
  isCrossPollinated: boolean
  pollinatedFromNamespace: string | null
  pollinatedFromKey: string | null
  updatedAt: string
}

export interface MemoryFusionEdge {
  id: string
  source: string
  target: string
  relation: string
  isCrossNamespace: boolean
  isCrossPollinationBridge: boolean
  note: string | null
  author: string
  createdAt: string
}

export interface MemoryFusionEventRecord {
  id: string
  sourceKey: string
  sourceNamespace: string
  targetKey: string
  targetNamespace: string
  fusionMode: 'clone_and_link' | 'synthesize_rule' | 'move'
  note: string
  tagsAdded: string[]
  graphEdgeId: string
  estimatedTokenSavings: number
  author: string
  createdAt: string
}

export interface MemoryFusionOverviewResponse {
  generatedAt: string
  totals: {
    namespacesCount: number
    totalMemoryNodes: number
    totalSkillNodes: number
    totalEdges: number
    crossNamespaceBridgesCount: number
    totalCrossPollinationsCount: number
    estimatedTokensSavedByFusion: number
  }
  namespaces: MemoryFusionNamespaceMeta[]
  nodes: MemoryFusionNode[]
  edges: MemoryFusionEdge[]
  fusionHistory: MemoryFusionEventRecord[]
}

export type OptimizationDirectiveCategory =
  | 'deduplicate_tool_calls'
  | 'preinject_memory_context'
  | 'prune_tool_groups'
  | 'consolidate_lookup_sequence'
  | 'error_prevention_guard'
  | 'step_budget_discipline'

export interface LearnedPromptDirective {
  id: string
  category: OptimizationDirectiveCategory
  title: string
  ruleText: string
  rationale: string
  evidenceTracesCount: number
  evidenceTraceIds: string[]
  affectedTools: string[]
  estimatedTokenSavingsPerRun: number
  estimatedLatencySavingsMs: number
  confidencePct: number
  autoApplyByDefault: boolean
}

export interface PromptOptimizationHistoryEntry {
  id: string
  originalPrompt: string
  optimizedPrompt: string
  recommendedSkillSlug: string | null
  recommendedSkillVersion: string | null
  originalToolGroups: string[]
  recommendedToolGroups: string[]
  originalMaxSteps: number
  recommendedMaxSteps: number
  originalToolsCount?: number
  recommendedToolsCount?: number
  estimatedSchemaTokensBefore?: number
  estimatedSchemaTokensAfter?: number
  estimatedTokensBefore: number
  estimatedTokensAfter: number
  tokenSavingsPct: number
  estimatedDurationMsBefore: number
  estimatedDurationMsAfter: number
  speedupPct: number
  qualityGainSummary: string
  appliedDirectiveIds: string[]
  injectedMemoryKeys: string[]
  savedToTemplateSlug: string | null
  author: string
  createdAt: string
}

export interface TracePromptOptimizerReport {
  generatedAt: string
  telemetrySummary: {
    totalTraceEvents: number
    totalToolCalls: number
    totalErrors: number
    errorRatePct: number
    totalRunsAnalyzed: number
    totalMemoriesAvailable: number
    totalSkillsAvailable: number
    duplicateCallsDetected: number
    retryLoopsDetected: number
    repeatedSequencesDetected: number
    totalWastedTokensInTraces: number
    totalWastedDurationMsInTraces: number
    avgProjectedTokenReductionPct: number
    avgProjectedSpeedupPct: number
    optimizationsExecutedCount: number
  }
  learnedDirectives: LearnedPromptDirective[]
  topSlowOrNoisyTools: Array<{
    tool: string
    calls: number
    errors: number
    avgTokens: number
    p95Ms: number
    recommendation: string
  }>
  recentOptimizations: PromptOptimizationHistoryEntry[]
}

export interface OptimizePromptResult {
  optimization: PromptOptimizationHistoryEntry
  appliedDirectives: LearnedPromptDirective[]
  matchedMemories: Array<{ key: string; namespace: string; preview: string }>
  matchedSkill: { slug: string; name: string; version: string; similarityPct: number } | null
}

export interface DojoRunPrefillDraft {
  title: string
  prompt: string
  skillSlug?: string | null
  skillVersion?: string | null
  allowedToolGroups?: string[]
  maxSteps?: number
  maxTokenBudget?: number
  sourceLabel?: string
  sourceForkId?: string | null
}

export type ProjectMissionStatus = 'planning' | 'active' | 'paused' | 'completed'
export type WorkstreamStatus = 'idle' | 'running' | 'awaiting_handoff' | 'paused' | 'blocked' | 'done'
export type WorkstreamPriority = 'critical' | 'high' | 'normal' | 'low'
export type GovernorActionState = 'none' | 'throttled_low_priority' | 'paused_by_governor'
export type GovernorThrottleMode = 'lower_priority_first' | 'pause_immediately'
export type ResourcePressureLevel = 'nominal' | 'elevated' | 'constrained'
export type SharedContractKind = 'api_schema' | 'types_interface' | 'file_ready' | 'test_gate' | 'constraint'
export type SharedContractStatus = 'draft' | 'published' | 'verified' | 'needs_change'
export type OrchestratorMessageKind = 'handoff' | 'request_access' | 'blocker' | 'directive' | 'status_update'

export interface AgentWorkstream {
  id: string
  agentId: string
  agentName: string
  role: string
  goal: string
  status: WorkstreamStatus
  priority: WorkstreamPriority
  isCollaborativeWorkflow: boolean
  governorAction: GovernorActionState
  governorNote: string | null
  ownedPaths: string[]
  readOnlyPaths: string[]
  dependsOnWorkstreams: string[]
  skillSlug: string | null
  allowedToolGroups: string[]
  boundSessionId: string | null
  lastRunId: string | null
  progressNote: string
  deliverables: string[]
  updatedAt: string
}

export interface ProjectResourceBudget {
  maxTokenBudget: number
  maxMemoryBytes: number
  maxMemoryEntries: number
  reservePctForCollaborative: number
  autoThrottleNonCritical: boolean
  throttleMode: GovernorThrottleMode
}

export interface ResourceGovernorEvent {
  id: string
  ts: string
  projectId: string
  action: 'paused_workstream' | 'lowered_priority' | 'throttled_run' | 'restored_workstream' | 'budget_updated'
  targetWorkstreamId: string | null
  targetAgentId: string | null
  reason: string
  tokensUsedAtEvent: number
  memoryBytesAtEvent: number
}

export interface DependencyGraphEdge {
  id: string
  fromWorkstreamId: string
  fromAgentId: string
  toWorkstreamId: string
  toAgentId: string
  kind: 'explicit_dependency' | 'contract_flow' | 'active_blocker'
  label: string
  inCycle: boolean
  isBottleneckEdge: boolean
}

export interface DependencyCircularChain {
  workstreamIds: string[]
  agentIds: string[]
  description: string
}

export interface DependencyBottleneckInfo {
  workstreamId: string
  agentId: string
  agentName: string
  kind: 'fan_out_blocker' | 'stalled_critical_dependency' | 'high_contention_hub' | 'circular_member'
  severity: 'high' | 'medium'
  downstreamCount: number
  blockedAgents: string[]
  reason: string
}

export interface DependencyGraphAnalysis {
  hasCycles: boolean
  cycles: DependencyCircularChain[]
  bottlenecks: DependencyBottleneckInfo[]
  edges: DependencyGraphEdge[]
  nodeMetrics: Record<
    string,
    {
      inDegree: number
      outDegree: number
      downstreamReachCount: number
      waveIndex: number
      isBottleneck: boolean
      inCycle: boolean
    }
  >
  criticalPathIds: string[]
}

export interface SharedContract {
  id: string
  name: string
  kind: SharedContractKind
  ownerAgentId: string
  consumerAgentIds: string[]
  status: SharedContractStatus
  summary: string
  memoryKey: string | null
  version: number
  updatedAt: string
}

export interface OrchestratorMessage {
  id: string
  ts: string
  fromAgent: string
  toAgent: string
  kind: OrchestratorMessageKind
  content: string
  relatedPaths: string[]
  resolved: boolean
  resolvedNote: string | null
}

export interface LeaseCollisionEvent {
  id: string
  ts: string
  projectId: string
  actorAgent: string
  actorSessionId: string
  tool: string
  targetPath: string
  ownerAgentId: string
  ownerWorkstreamId: string
  blocked: boolean
  resolutionHint: string
}

export interface PathOverlapConflict {
  workstreamAId: string
  workstreamAAgent: string
  patternA: string
  workstreamBId: string
  workstreamBAgent: string
  patternB: string
}

export interface OrchestrationProjectView {
  id: string
  name: string
  goal: string
  repoRoot: string
  status: ProjectMissionStatus
  autoEnforceLeases: boolean
  resourceBudget: ProjectResourceBudget
  workstreams: AgentWorkstream[]
  contracts: SharedContract[]
  messages: OrchestratorMessage[]
  leaseViolations: LeaseCollisionEvent[]
  governorEvents: ResourceGovernorEvent[]
  overlaps: PathOverlapConflict[]
  dependencyAnalysis: DependencyGraphAnalysis
  createdBy: string
  createdAt: string
  updatedAt: string
}

export interface WorkstreamResourceUsage {
  workstreamId: string
  agentId: string
  agentName: string
  status: WorkstreamStatus
  priority: WorkstreamPriority
  isCollaborativeWorkflow: boolean
  governorAction: GovernorActionState
  governorNote: string | null
  tokensUsed: number
  activeRunId: string | null
  activeRunStatus: string | null
  memoryEntries: number
  memoryBytes: number
  largestMemoryKey: string | null
}

export interface ProjectResourceGovernorSnapshot {
  projectId: string
  projectName: string
  projectStatus: ProjectMissionStatus
  budget: ProjectResourceBudget
  pressureLevel: ResourcePressureLevel
  triggerThresholdPct: number
  throttlingRecommended: boolean
  throttlingActive: boolean
  activeCollaborativeCount: number
  activeDojoRunsCount: number
  totalTokensUsed: number
  collaborativeTokensUsed: number
  nonCriticalTokensUsed: number
  tokenUtilizationPct: number
  totalMemoryBytes: number
  totalMemoryEntries: number
  memoryBytesUtilizationPct: number
  memoryEntriesUtilizationPct: number
  effectiveUtilizationPct: number
  reservedCollaborativeTokens: number
  remainingCapacityTokens: number
  workstreams: WorkstreamResourceUsage[]
  recentEvents: ResourceGovernorEvent[]
}

export interface GlobalResourceGovernorReport {
  generatedAt: string
  totals: {
    projectsCount: number
    activeProjectsCount: number
    totalTokensUsed: number
    totalTokenBudget: number
    totalMemoryBytes: number
    totalMemoryEntries: number
    activeCollaborativeSessionsCount: number
    activeDojoRunsCount: number
    throttledWorkstreamsCount: number
    pausedByGovernorCount: number
    highestPressureLevel: ResourcePressureLevel
  }
  activeCollaborations: Array<{
    id: string
    sessionId: string
    title: string
    status: string
    tokensUsed: number
    maxTokenBudget: number
  }>
  projects: ProjectResourceGovernorSnapshot[]
}

export type InteractionLogKind =
  | 'task_partition'
  | 'reasoning'
  | 'handoff'
  | 'contract_publish'
  | 'tool_call'
  | 'tool_result'
  | 'memory_share'
  | 'approval_wait'
  | 'operator_note'
  | 'synthesis'
  | 'error'

export interface AgentInteractionEntry {
  id: string
  ts: string
  collaborationId: string | null
  sessionId: string | null
  projectId: string | null
  workstreamId: string | null
  round: number | null
  turnIndex: number | null
  fromAgent: string
  toAgent: string | null
  speakerRole: 'alpha' | 'beta' | 'operator' | 'system' | 'orchestrator_agent'
  kind: InteractionLogKind
  tool: string | null
  argsSummary: string | null
  sharedMemoryKeys: string[]
  partitionPaths: string[]
  content: string
  tokens: number
  durationMs: number | null
  source: 'collab_runner' | 'orchestrator' | 'manual_mcp' | 'collab_backfill'
}

export interface AgentPartitionBreakdown {
  agent: string
  turns: number
  toolCalls: number
  handoffs: number
  memoryShares: number
  errors: number
  tokens: number
}

export interface InteractionLogQueryResponse {
  entries: AgentInteractionEntry[]
  summary: {
    totalMatched: number
    totalTokens: number
    uniqueCollaborationsCount: number
    uniqueProjectsCount: number
    sharedMemoryKeys: string[]
    partitionPaths: string[]
    agentBreakdown: AgentPartitionBreakdown[]
  }
  collaborations: Array<{
    id: string
    sessionId: string
    title: string
    status: string
    agentAlphaName: string
    agentAlphaRole: string
    agentBetaName: string
    agentBetaRole: string
    currentRound: number
    maxRounds: number
    tokensUsed: number
    maxTokenBudget: number
    sharedSynthesis: string | null
    createdAt: string
  }>
  projects: Array<{
    id: string
    name: string
    status: string
  }>
}

export type DojoScheduleLastStatus =
  | 'idle'
  | 'running'
  | 'succeeded'
  | 'failed'
  | 'skipped_paused'
  | 'skipped_budget'

export interface DojoScheduledTaskRecord {
  id: string
  name: string
  description: string
  cronExpr: string | null
  intervalMinutes: number
  enabled: boolean
  prompt: string
  skillSlug: string | null
  allowedToolGroups: string[]
  maxSteps: number
  maxTokenBudget: number
  providerId: string | null
  model: string | null
  projectId: string | null
  workstreamId: string | null
  priority: WorkstreamPriority
  registeredByAgent: string
  catchUpMissedRuns: boolean
  lastRunAt: string | null
  nextRunAt: string | null
  lastRunId: string | null
  lastStatus: DojoScheduleLastStatus
  lastError: string | null
  consecutiveFailures: number
  runCount: number
  offlineRunCount: number
  createdAt: string
  updatedAt: string
}

export interface DojoScheduleExecutionRecord {
  id: string
  taskId: string
  taskName: string
  projectId: string | null
  workstreamId: string | null
  triggerSource: 'cron_tick' | 'orchestrator_offline' | 'manual_ui' | 'mcp_tool'
  offlineExecution: boolean
  status: 'started' | 'succeeded' | 'failed' | 'skipped_paused' | 'skipped_budget'
  runId: string | null
  summary: string
  durationMs: number
  createdAt: string
}

export interface DojoSchedulerListResponse {
  tasks: DojoScheduledTaskRecord[]
  executions: DojoScheduleExecutionRecord[]
  schedulerLoopActive: boolean
  activeUiClients: number
  orchestratorProjects: Array<{
    id: string
    name: string
    status: ProjectMissionStatus
    workstreams: Array<{ id: string; agentId: string; agentName: string }>
  }>
  skills: Array<{ slug: string; name: string }>
  providers: Array<{ id: string; name: string; defaultModel: string }>
}

export interface McpClientProfileSpec {
  id: 'gateway' | 'minimal' | 'coding' | 'orchestrator' | 'research' | 'ops' | 'full'
  name: string
  description: string
  recommendedFor: string
  groups: string[]
  toolCount: number
  estimatedSchemaTokensPerTurn: number
  cursorCompatible: boolean
  includesNativeBridgeTools: number
  httpUrl: string
  stdioSnippet: string
}

export interface McpProfilesResponse {
  profiles: McpClientProfileSpec[]
  toolGroups: Array<{ group: string; count: number; tools: string[] }>
  extraBridgeToolCount: number
  cursorToolLimit: number
  estimatedTokensPerToolSchema: number
  mcpHttpBaseUrl: string
  stdioEntryPath: string
}

export interface ExternalMcpSessionSummary {
  sessionId: string
  agent: string
  tokenId: string | null
  tokenLabel: string
  profileId: string
  clampedByToken: boolean
  toolCount: number
  estimatedSchemaTokens: number
  requestCount: number
  toolCallCount: number
  errorCount: number
  approvalWaitCount: number
  lastMethod: string | null
  lastTool: string | null
  firstSeenAt: string
  lastSeenAt: string
}

export interface ExternalMcpSessionsResponse {
  sessions: ExternalMcpSessionSummary[]
  summary: {
    totalSessions: number
    activeLast5m: number
    totalRequests: number
    totalToolCalls: number
    totalErrors: number
    totalApprovalWaits: number
    clampedSessions: number
  }
}

export type GoalStatus = 'active' | 'achieved' | 'blocked' | 'paused' | 'archived'
export type GoalPriority = 'low' | 'medium' | 'high' | 'critical'
export type GoalCriterionKind =
  | 'manual'
  | 'memory_key'
  | 'file_exists'
  | 'skill_exists'
  | 'task_done'
  | 'eval_passed'
export type GoalCriterionStatus = 'pending' | 'passed' | 'failed'

export interface GoalCriterion {
  id: string
  title: string
  kind: GoalCriterionKind
  target: string | null
  expectedText: string | null
  status: GoalCriterionStatus
  evidence: string | null
  checkedAt: string | null
}

export interface GoalCheckpoint {
  id: string
  kind: 'progress' | 'decision' | 'blocker' | 'verification'
  summary: string
  nextStep: string | null
  agent: string
  sessionId: string | null
  createdAt: string
}

export interface GoalRecord {
  id: string
  title: string
  objective: string
  status: GoalStatus
  priority: GoalPriority
  tags: string[]
  criteria: GoalCriterion[]
  progressPct: number
  linkedTaskIds: string[]
  linkedMemoryKeys: string[]
  linkedSkillSlugs: string[]
  checkpoints: GoalCheckpoint[]
  nextAction: string | null
  ownerAgent: string
  createdAt: string
  updatedAt: string
  achievedAt: string | null
}

export interface GoalCounts {
  total: number
  active: number
  achieved: number
  blocked: number
  paused: number
  archived: number
  avgProgressPct: number
}

export interface GoalResumeBrief {
  goal: {
    id: string
    title: string
    objective: string
    status: GoalStatus
    priority: GoalPriority
    progressPct: number
    tags: string[]
    nextAction: string | null
    updatedAt: string
    achievedAt: string | null
  }
  verification: {
    passedCount: number
    failedCount: number
    pendingCount: number
    totalCount: number
    allPassed: boolean
    recommendedNextAction: string | null
  }
  unmetCriteria: GoalCriterion[]
  passedCriteria: GoalCriterion[]
  linkedTasks: Array<{ id: string; title: string; status: string; note: string }>
  relevantMemories: Array<{ key: string; tags: string[]; excerpt: string; linked: boolean }>
  relevantSkills: Array<{ slug: string; name: string; description: string; linked: boolean }>
  recentCheckpoints: GoalCheckpoint[]
  renderedMarkdown: string
}

export interface ArtifactRecord {
  id: string
  sha256: string
  tool: string
  sessionId: string
  agent: string
  argsPreview: string
  totalChars: number
  totalBytes: number
  totalLines: number
  inlineCharsReturned: number
  savedChars: number
  savedEstimatedTokens: number
  previewHead: string
  previewTail: string
  createdAt: string
  lastAccessedAt: string
}

export interface ArtifactStoreStats {
  totalArtifacts: number
  totalBytesStored: number
  totalSavedChars: number
  totalSavedEstimatedTokens: number
}

export interface ArtifactReadResult {
  artifact: ArtifactRecord
  offsetLine: number
  limitLines: number
  returnedLines: number
  totalLines: number
  hasMore: boolean
  nextOffsetLine: number | null
  content: string
}

export interface ArtifactGrepMatch {
  lineNumber: number
  line: string
  before: string[]
  after: string[]
}

export interface ArtifactGrepResult {
  artifact: ArtifactRecord
  pattern: string
  regex: boolean
  matches: ArtifactGrepMatch[]
  totalMatches: number
  truncated: boolean
}

export interface ContextGuardConfig {
  enabled: boolean
  spillEnabled: boolean
  maxInlineOutputChars: number
  previewHeadChars: number
  previewTailChars: number
  loopBreakerEnabled: boolean
  loopBreakerThreshold: number
  readCacheEnabled: boolean
  readCacheTtlMs: number
}

export type ContextGuardEventKind = 'spill' | 'loop_break' | 'cache_hit' | 'duplicate_read_warning'

export interface ContextGuardEvent {
  id: string
  kind: ContextGuardEventKind
  sessionId: string
  agent: string
  tool: string
  detail: string
  artifactId?: string | null
  savedChars?: number
  savedEstimatedTokens?: number
  createdAt: string
}

export interface ContextGuardStatus {
  config: ContextGuardConfig
  telemetry: {
    spillsTriggered: number
    savedCharsTotal: number
    savedTokensTotal: number
    loopBreaksTriggered: number
    readCacheHits: number
    duplicateReadWarnings: number
    activeSessions: number
  }
  artifactStats: ArtifactStoreStats
  recentEvents: ContextGuardEvent[]
}

export interface MacroToolStepSpec {
  stepIndex: number
  toolName: string
  argsTemplate: Record<string, unknown>
  description: string
}

export interface MacroToolParamSpec {
  name: string
  type: 'string' | 'number' | 'boolean'
  required: boolean
  description: string
  defaultValue?: string | number | boolean
}

export interface ProposedMacroToolSpec {
  macroName: string
  title: string
  description: string
  steps: MacroToolStepSpec[]
  parameters: MacroToolParamSpec[]
}

export interface DetectedToolSequencePattern {
  id: string
  sequence: string[]
  signature: string
  occurrences: number
  affectedSessionIds: string[]
  avgSequentialLatencyMs: number
  estimatedMacroLatencyMs: number
  latencyReductionMs: number
  latencyReductionPct: number
  estimatedTokenSavingsPerCall: number
  inefficiencyReason: string
  proposedMacro: ProposedMacroToolSpec
  alreadyPromotedMacroId: string | null
}

export interface MacroToolRecord {
  id: string
  macroName: string
  title: string
  description: string
  sourcePatternId: string | null
  sequence: string[]
  steps: MacroToolStepSpec[]
  parameters: MacroToolParamSpec[]
  latencyBeforeMs: number
  latencyAfterMs: number
  latencyReductionPct: number
  tokenSavingsPerCall: number
  invocationsCount: number
  lastInvokedAt: string | null
  linkedWorkflowId: string | null
  author: string
  createdAt: string
  updatedAt: string
}

export interface MacroToolExecutionOutcome {
  macroId: string
  macroName: string
  status: 'ok' | 'partial_error' | 'error'
  totalDurationMs: number
  estimatedSequentialLatencyMs: number
  latencySavedMs: number
  stepResults: Array<{
    stepIndex: number
    toolName: string
    status: 'ok' | 'error'
    durationMs: number
    outputExcerpt: string
  }>
  executedAt: string
}

export interface PatternAnalyzerReport {
  analyzedAt: string
  totalTracesScanned: number
  totalSessionsScanned: number
  patternsDetected: number
  activeMacrosCount: number
  totalEstimatedLatencySavingsMs: number
  patterns: DetectedToolSequencePattern[]
  macros: MacroToolRecord[]
}

export interface RoiFinancialConfig {
  teamSizeSeats: number
  engineerHourlyRateUsd: number
  monthlyLicenseCostUsd: number
  blendedTokenCostPer1MUsd: number
  cacheTtlSeconds: number
  semanticMatchThreshold: number
}

export interface SemanticToolCacheEntry {
  id: string
  toolName: string
  canonicalArgsHash: string
  argsPreview: string
  semanticTokens: string[]
  output: string
  outputHash: string
  producerAgent: string
  sessionId: string
  estimatedTokensSavedPerHit: number
  estimatedLatencySavedMsPerHit: number
  hitCount: number
  totalSavedTokens: number
  totalSavedLatencyMs: number
  consumers: string[]
  tags: string[]
  createdAt: string
  lastHitAt: string | null
  expiresAt: string
}

export interface RoiValuePillar {
  id:
    | 'gateway_schema_savings'
    | 'context_guard_spillover'
    | 'macro_tool_consolidation'
    | 'cross_agent_tool_cache'
    | 'autonomous_engineering_velocity'
  title: string
  category: 'token_savings' | 'latency_reduction' | 'engineering_time' | 'reliability_security'
  evidenceSummary: string
  observedEventsCount: number
  tokensSaved: number
  latencySavedMs: number
  engineeringHoursSaved: number
  monthlyProjectedUsd: number
}

export interface RoiBusinessCaseReport {
  generatedAt: string
  config: RoiFinancialConfig
  observedMetrics: {
    totalTracesAnalyzed: number
    totalDojoRuns: number
    succeededDojoRuns: number
    verifiedGoalsCount: number
    spilledArtifactsCount: number
    activeMacroToolsCount: number
    macroInvocationsCount: number
    cacheEntriesCount: number
    cacheHitsCount: number
    totalObservedTokensSaved: number
    totalObservedLatencySavedMs: number
    totalObservedEngineeringHoursSaved: number
  }
  monthlyProjection: {
    projectedMonthlyTokenSavings: number
    projectedMonthlyApiSavingsUsd: number
    projectedMonthlyEngineeringHoursSaved: number
    projectedMonthlyEngineeringValueUsd: number
    monthlyGrossValueUsd: number
    monthlyLicenseCostUsd: number
    monthlyNetValueUsd: number
    roiMultiplier: number
    paybackPeriodDays: number
    costPerSeatUsd: number
    valuePerSeatUsd: number
  }
  pillars: RoiValuePillar[]
  cacheEntries: SemanticToolCacheEntry[]
  justificationMarkdown: string
}

export interface RoiBudgetGuardResult {
  decision: 'approved' | 'optimize_recommended' | 'budget_exceeded'
  estimatedTokens: number
  estimatedCostUsd: number
  maxBudgetUsd: number
  recommendedProfile: 'gateway' | 'coding' | 'research' | 'ops' | 'minimal'
  matchingCacheHits: Array<{
    id: string
    toolName: string
    similarity: number
    savedTokens: number
    outputExcerpt: string
  }>
  matchingMacros: Array<{
    id: string
    macroName: string
    sequence: string[]
    latencyReductionPct: number
  }>
  actionableAdvice: string[]
}

export type SkillProficiencyLevel = 'untrained' | 'training' | 'competent' | 'expert'

export interface AgentSkillProficiency {
  skillSlug: string
  proficiencyLevel: SkillProficiencyLevel
  proficiencyScore: number
  verifiedRunsCount: number
  lastTrainedAt: string | null
  trainingCheckpointId: string | null
  assignedVersion: string
}

export interface TeamAgentProfile {
  agentId: string
  agentName: string
  role: string
  primaryToolGroups: string[]
  activeWorkstreamId: string | null
  skillProficiencies: Record<string, AgentSkillProficiency>
  updatedAt: string
}

export type RequirementPriority = 'critical' | 'high' | 'normal' | 'low'

export interface ProjectSkillRequirement {
  id: string
  projectTitle: string
  requirementTitle: string
  priority: RequirementPriority
  requiredSkillSlug: string
  requiredSkillName: string
  requiredToolGroups: string[]
  minProficiencyScore: number
  targetAgentId: string | null
  sourceKind: 'orchestrator_project' | 'workspace_goal' | 'operator_requirement'
  createdAt: string
}

export type KnowledgeGapSeverity =
  | 'critical_unowned'
  | 'under_proficiency'
  | 'single_point_of_failure'
  | 'covered'

export interface SkillKnowledgeGap {
  id: string
  requirementId: string
  projectTitle: string
  requirementTitle: string
  priority: RequirementPriority
  requiredSkillSlug: string
  requiredSkillName: string
  requiredToolGroups: string[]
  minProficiencyScore: number
  severity: KnowledgeGapSeverity
  isGap: boolean
  recommendedAgentId: string
  recommendedAgentName: string
  recommendedAgentRole: string
  currentProficiencyLevel: SkillProficiencyLevel
  currentProficiencyScore: number
  scoreDeficit: number
  missingToolGroups: string[]
  teamCoverageCount: number
  rationale: string
}

export interface AutoAssignedTrainingRecord {
  id: string
  agentId: string
  agentName: string
  skillSlug: string
  skillName: string
  requirementId: string | null
  previousScore: number
  newScore: number
  previousLevel: SkillProficiencyLevel
  newLevel: SkillProficiencyLevel
  addedToolGroups: string[]
  trainingCheckpointId: string | null
  dojoRunId: string | null
  status: 'completed' | 'in_progress'
  summary: string
  assignedAt: string
}

export interface TeamSkillMatrixReport {
  evaluatedAt: string
  summary: {
    totalAgents: number
    totalSkillsMapped: number
    totalRequirements: number
    knowledgeGapsCount: number
    criticalGapsCount: number
    teamCoveragePct: number
    completedTrainingsCount: number
  }
  agents: TeamAgentProfile[]
  skillsCatalog: Array<{
    slug: string
    name: string
    description: string
    latestVersion: string
    requiredToolGroups: string[]
    competentAgentsCount: number
  }>
  requirements: ProjectSkillRequirement[]
  knowledgeGaps: SkillKnowledgeGap[]
  recentTrainings: AutoAssignedTrainingRecord[]
}

export type ToolSmellKind =
  | 'missing_when_to_use'
  | 'missing_failure_guidance'
  | 'ambiguous_param_schema'
  | 'excessive_token_footprint'
  | 'unbounded_output_risk'

export interface HealedToolDocstringRecord {
  toolName: string
  group: string
  originalDescription: string
  enrichedDescription: string
  whenToUse: string
  parameterRules: string
  recoveryHint: string
  clarityScoreBefore: number
  clarityScoreAfter: number
  healedAt: string
  healedBy: string
}

export interface ToolQualityAuditItem {
  toolName: string
  group: string
  description: string
  enrichedDescription: string | null
  isHealed: boolean
  estimatedSchemaTokens: number
  clarityScore: number
  smells: ToolSmellKind[]
  recommendedFix: string
}

export type ErrorRecoveryCategory =
  | 'permission_or_approval'
  | 'path_or_lease_conflict'
  | 'syntax_or_schema_mismatch'
  | 'loop_breaker_tripped'
  | 'database_or_query_guard'
  | 'transient_or_network'

export interface ErrorRecoveryDiagnosisRecord {
  id: string
  toolName: string
  rawError: string
  failedArgs: Record<string, unknown>
  category: ErrorRecoveryCategory
  severity: 'critical' | 'warning' | 'recoverable'
  rootCauseSummary: string
  avoidRetryWithSameArgs: boolean
  suggestedNextTool: string
  correctedArgsTemplate: Record<string, unknown>
  recoveryPlaybookSteps: string[]
  estimatedTurnsSaved: number
  diagnosedAt: string
}

export interface WorkspaceFilePreImage {
  relativePath: string
  existedBefore: boolean
  sha256Before: string | null
  contentBefore: string | null
  sha256After?: string | null
  restored?: boolean
}

export interface WorkspaceTransactionRecord {
  id: string
  label: string
  agent: string
  sessionId: string
  status: 'active' | 'committed' | 'rolled_back'
  files: WorkspaceFilePreImage[]
  createdAt: string
  resolvedAt: string | null
  resolutionSummary: string | null
}

export interface CompactedSessionPacket {
  id: string
  sessionId: string
  tokensBefore: number
  tokensAfter: number
  tokensSaved: number
  compressionRatioPct: number
  verifiedFacts: string[]
  completedMutations: string[]
  openErrorsAndBlockers: string[]
  pendingGoalCriteria: string[]
  artifactPointers: Array<{ id: string; toolName: string; summary: string }>
  nextRecommendedAction: string
  compactBriefMarkdown: string
  createdAt: string
}

export interface BatchPipelineExecutionRecord {
  id: string
  title: string
  sessionId: string
  stepsCount: number
  succeededStepsCount: number
  status: 'ok' | 'partial_error' | 'error'
  totalDurationMs: number
  llmTurnsAvoided: number
  estimatedTokensSaved: number
  estimatedLatencySavedMs: number
  stepOutputs: Array<{
    stepIndex: number
    toolName: string
    status: 'ok' | 'error'
    durationMs: number
    distilledOutput: string
    truncated: boolean
  }>
  executedAt: string
}

export type InjectionThreatKind =
  | 'instruction_override'
  | 'lethal_trifecta_exfiltration'
  | 'zero_width_steganography'
  | 'tool_hijack_directive'
  | 'shell_command_injection'

export interface InjectionFirewallScanRecord {
  id: string
  sourceTool: string
  verdict: 'clean' | 'sanitized' | 'blocked_critical'
  threatScore: number
  detectedThreats: InjectionThreatKind[]
  originalLength: number
  sanitizedPayload: string
  redactedSpansCount: number
  lethalTrifectaDetected: boolean
  scannedAt: string
}

export interface BlastRadiusAnalysisRecord {
  id: string
  targetPaths: string[]
  riskTier: 'low' | 'medium' | 'high' | 'critical'
  blastScore: number
  dependentModules: string[]
  affectedWorkstreams: Array<{ workstreamId: string; agentId: string; ownedOverlap: string[] }>
  affectedContracts: string[]
  recommendedVerificationCommands: string[]
  recommendTransactionGuard: boolean
  analyzedAt: string
}

export interface SemanticRouteDecisionRecord {
  id: string
  taskPrompt: string
  recommendedModelTier: 'fast_flash' | 'balanced_pro' | 'deep_reasoning'
  recommendedMcpProfile: 'gateway' | 'minimal' | 'coding' | 'orchestrator' | 'research' | 'ops' | 'full'
  recommendedGroups: string[]
  clampedForbiddenGroups: string[]
  lethalTrifectaPrevented: boolean
  estimatedSchemaTokensBefore: number
  estimatedSchemaTokensAfter: number
  estimatedSavingsPct: number
  rationale: string
  routedAt: string
}

export interface DeadlockWatchdogScanRecord {
  id: string
  projectsScanned: number
  circularDeadlocksDetected: Array<{
    projectId: string
    projectName: string
    cycleAgentIds: string[]
    brokenEdgeDescription: string
  }>
  stalledLeasesReleased: Array<{
    projectId: string
    workstreamId: string
    agentId: string
    stalledMinutes: number
    pathsReleased: string[]
  }>
  autoHealedCount: number
  status: 'healthy' | 'deadlocks_healed'
  scannedAt: string
}

export interface ContractIntegrityCheckRecord {
  id: string
  totalContractsChecked: number
  verifiedCount: number
  driftedCount: number
  findings: Array<{
    source: 'orchestrator_contract' | 'mcp_bridge_pin' | 'goal_criterion'
    name: string
    status: 'verified' | 'drift_detected' | 'missing_artifact'
    detail: string
    remediationHint: string
  }>
  checkedAt: string
}

export interface McpValueBoosterReport {
  evaluatedAt: string
  summary: {
    totalToolsAudited: number
    healedToolsCount: number
    avgToolClarityScorePct: number
    toolsWithSmellsCount: number
    errorDiagnosesCount: number
    totalTurnsSavedByRecovery: number
    activeTransactionsCount: number
    rolledBackTransactionsCount: number
    committedTransactionsCount: number
    compactedSessionsCount: number
    totalCompactionTokensSaved: number
    batchPipelinesExecutedCount: number
    totalPipelineTokensSaved: number
    injectionScansCount: number
    injectionThreatsBlockedCount: number
    blastRadiusAnalysesCount: number
    highRiskBlastCount: number
    semanticRoutesCount: number
    lethalTrifectaClampsCount: number
    watchdogScansCount: number
    deadlocksAutoHealedCount: number
    contractChecksCount: number
    contractDriftsDetectedCount: number
  }
  toolAudit: ToolQualityAuditItem[]
  healedDocstrings: HealedToolDocstringRecord[]
  recentDiagnoses: ErrorRecoveryDiagnosisRecord[]
  transactions: WorkspaceTransactionRecord[]
  compactedPackets: CompactedSessionPacket[]
  batchPipelines: BatchPipelineExecutionRecord[]
  injectionScans: InjectionFirewallScanRecord[]
  blastRadiusAnalyses: BlastRadiusAnalysisRecord[]
  semanticRoutes: SemanticRouteDecisionRecord[]
  watchdogScans: DeadlockWatchdogScanRecord[]
  contractChecks: ContractIntegrityCheckRecord[]
}



