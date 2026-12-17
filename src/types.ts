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
  | 'cost-attribution'
  | 'knowledge-vault'
  | 'agent-setup'
  | 'agent-efficiency'
  | 'brainstorming'
  | 'coordination-hub'
  | 'mcp-fleet'
  | 'mcp-protocol-lab'
  | 'mcp-browser'
  | 'testing-workflows-pro'
  | 'agent-command-hub'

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
  personaSlug?: string | null
  personaName?: string | null
  injectedPersonaPrompt?: string | null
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
  autoScaleConcurrencyEnabled: boolean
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
  minAvailableMemoryMb: number
  maxParallelTokenBudget: number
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
    memoryAvailableMb: number
    memoryUtilizationPct: number
    activeRunsCount: number
    queuedRunsCount: number
    activeBatchesCount: number
    activeTokenBudgetCommitted: number
    activeTokensConsumed: number
    tokenBudgetUtilizationPct: number
    oomPreventionActive: boolean
    tokenBudgetThrottled: boolean
    historicalRunsAnalyzed: number
    historicalP95LatencyMs: number
    historicalAvgLatencyMs: number
    historicalSuccessRatePct: number
    historicalErrorRatePct: number
    recentTimeoutsOrFailures: number
  }
  history: ResourceGovernorAdjustmentEvent[]
}

export interface DojoAutoScaleResponse {
  governor: ResourceGovernorTelemetry
  runnerConcurrency: {
    activeInstancesCount: number
    queuedInstancesCount: number
    activeRunIds: string[]
    queuedRunIds: string[]
  }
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

export type NormalizedCloudflareDeploymentStatus = 'succeeded' | 'failed' | 'in_progress' | 'canceled'
export type CloudflareDeploymentStatusFilter = 'all' | NormalizedCloudflareDeploymentStatus
export type CloudflareEnvironmentFilter = 'all' | 'production' | 'preview'

export interface CloudflareReportStatistics {
  totalProjects: number
  customDomainsCount: number
  totalDeployments: number
  matchedDeployments: number
  succeededCount: number
  failedCount: number
  inProgressCount: number
  canceledCount: number
  successRatePct: number
  productionCount: number
  previewCount: number
  buildsExecutedCount: number
  totalFilesUploaded: number
  totalBytesUploaded: number
}

export interface CloudflareReportExportResult {
  exportId: string
  generatedAt: string
  generatedBy: string
  appliedFilters: {
    projectName: string | null
    statusFilter: CloudflareDeploymentStatusFilter
    environmentFilter: CloudflareEnvironmentFilter
    searchQuery: string
  }
  statistics: CloudflareReportStatistics
  reportSha256: string
  pdf: {
    fileName: string
    mimeType: 'application/pdf'
    pdfVersion: '1.4'
    pageCount: number
    byteSize: number
    base64: string
  } | null
  csv: {
    fileName: string
    mimeType: 'text/csv;charset=utf-8'
    rowCount: number
    byteSize: number
    content: string
  } | null
}

export interface CatalogToolItem {
  name: string
  title: string
  description: string
  originalDescription?: string | null
  isHealed?: boolean
  isMacroTool?: boolean
  estimatedSchemaTokens?: number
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
  recentTraces?: TraceEvent[]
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

export type TaskPlanReviewStatus = 'pending_review' | 'approved' | 'changes_requested' | 'rejected'

export type DojoPlanConflictKind =
  | 'path_lease_collision'
  | 'concurrent_peer_plan_collision'
  | 'unverified_contract_dependency'
  | 'missing_tool_group'

export interface TaskPlanProposedStep {
  stepNumber: number
  action: string
  toolName: string
  targetPath: string | null
  expectedOutcome: string
}

export interface DojoPlanConflictFinding {
  id: string
  kind: DojoPlanConflictKind
  severity: 'warning' | 'blocking'
  targetPathOrResource: string
  conflictingAgentId: string | null
  conflictingWorkstreamId: string | null
  description: string
  remediationHint: string
}

export interface TaskPlanPeerSignOff {
  id: string
  reviewerAgentId: string
  reviewerAgentName: string
  reviewerRole: string
  decision: 'approved' | 'changes_requested' | 'rejected'
  logicQualityRatingPct: number
  comments: string
  suggestedPathAdjustments: string[]
  signatureSha256: string
  signedAt: string
}

export interface OrchestratorTaskPlanReview {
  id: string
  projectId: string
  workstreamId: string
  authorAgentId: string
  authorAgentName: string
  authorRole: string
  planTitle: string
  planSummary: string
  proposedSteps: TaskPlanProposedStep[]
  targetPaths: string[]
  requiredToolGroups: string[]
  pinnedSkillSlugs: string[]
  requiredApprovalsCount: number
  assignedReviewerAgentIds: string[]
  status: TaskPlanReviewStatus
  planSha256: string
  approvalReceiptSha256: string | null
  logicQualityScorePct: number
  conflictSeverity: 'none' | 'warning' | 'blocking'
  detectedConflicts: DojoPlanConflictFinding[]
  signOffs: TaskPlanPeerSignOff[]
  version: number
  createdAt: string
  updatedAt: string
}

export interface SwarmToolbeltFederationReceipt {
  id: string
  federationSha256: string
  initiatorAgentId: string
  federatedAgentIds: string[]
  unifiedSkillSlugs: string[]
  unifiedToolGroups: string[]
  autoInstalledSkillsCount: number
  agentDeltas: Array<{
    agentId: string
    agentName: string
    newlyMountedSkills: string[]
    newlyMountedToolGroups: string[]
    totalSkillsAfter: number
    totalToolGroupsAfter: number
  }>
  blackboardSlotKey: string
  federatedAt: string
}

export interface OrchestrationProjectView {
  id: string
  name: string
  goal: string
  repoRoot: string
  status: ProjectMissionStatus
  autoEnforceLeases: boolean
  requirePeerReviewSignOff?: boolean
  resourceBudget: ProjectResourceBudget
  workstreams: AgentWorkstream[]
  contracts: SharedContract[]
  messages: OrchestratorMessage[]
  leaseViolations: LeaseCollisionEvent[]
  governorEvents: ResourceGovernorEvent[]
  peerReviews?: OrchestratorTaskPlanReview[]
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

export type InteractionLogStatus =
  | 'completed'
  | 'in_progress'
  | 'pending_approval'
  | 'warning'
  | 'error'

export type InteractionLogSearchMode = 'all_terms' | 'any_term' | 'exact_phrase'
export type InteractionLogTagMode = 'all' | 'any'
export type InteractionLogSortBy =
  | 'newest'
  | 'oldest'
  | 'relevance'
  | 'tokens'
  | 'duration_desc'
  | 'duration_asc'

export type InteractionSpeakerRole =
  | 'alpha'
  | 'beta'
  | 'operator'
  | 'system'
  | 'orchestrator_agent'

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
  speakerRole: InteractionSpeakerRole
  kind: InteractionLogKind
  status: InteractionLogStatus
  tags: string[]
  customTags?: string[]
  tool: string | null
  argsSummary: string | null
  sharedMemoryKeys: string[]
  partitionPaths: string[]
  content: string
  tokens: number
  durationMs: number | null
  source: 'collab_runner' | 'orchestrator' | 'manual_mcp' | 'collab_backfill'
  relevanceScore?: number
  matchedTerms?: string[]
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

export interface InteractionStatusFacet {
  status: InteractionLogStatus
  count: number
}

export interface InteractionTagFacet {
  tag: string
  count: number
  isCustom: boolean
}

export interface InteractionKindFacet {
  kind: InteractionLogKind
  count: number
}

export interface InteractionToolFacet {
  tool: string
  count: number
  measuredCount: number
  avgDurationMs: number | null
}

export interface InteractionSpeakerRoleFacet {
  role: InteractionSpeakerRole
  count: number
}

export type InteractionLatencyBucketId = 'fast' | 'normal' | 'slow' | 'critical'

export interface InteractionExecutionTimeBucket {
  id: InteractionLatencyBucketId
  label: string
  minMs: number
  maxMs: number | null
  count: number
  pct: number
}

export interface InteractionToolLatencyStat {
  tool: string
  count: number
  avgDurationMs: number
  p95DurationMs: number
  maxDurationMs: number
  totalDurationMs: number
}

export interface InteractionSlowestEntry {
  id: string
  ts: string
  fromAgent: string
  toAgent: string | null
  kind: InteractionLogKind
  status: InteractionLogStatus
  tool: string | null
  durationMs: number
  tokens: number
}

export interface InteractionExecutionTimeSummary {
  measuredCount: number
  unmeasuredCount: number
  coveragePct: number
  totalDurationMs: number
  avgDurationMs: number | null
  minDurationMs: number | null
  p50DurationMs: number | null
  p95DurationMs: number | null
  maxDurationMs: number | null
  buckets: InteractionExecutionTimeBucket[]
  byTool: InteractionToolLatencyStat[]
  slowestEntries: InteractionSlowestEntry[]
}

export type InteractionLogSearchScope = 'all' | 'content_args' | 'agents_tools' | 'artifacts'
export type InteractionLogTimeWindow = 'all' | '1h' | '24h' | '7d'

export interface SavedInteractionQueryFilters {
  q?: string
  searchMode?: InteractionLogSearchMode
  searchScope?: InteractionLogSearchScope
  sortBy?: InteractionLogSortBy
  statuses?: InteractionLogStatus[]
  tags?: string[]
  tagMode?: InteractionLogTagMode
  collaborationId?: string
  projectId?: string
  kind?: string
  source?: AgentInteractionEntry['source'] | ''
  speaker?: string
  speakerRole?: InteractionSpeakerRole | ''
  tool?: string
  minDurationMs?: number | null
  maxDurationMs?: number | null
  minTokens?: number | null
  maxTokens?: number | null
  onlyWithTool?: boolean
  onlyWithSharedMemory?: boolean
  onlyWithPaths?: boolean
  onlyMeasuredDuration?: boolean
  timeWindow?: InteractionLogTimeWindow
  highlightPhrases?: string[]
}

export interface SavedInteractionQuery {
  id: string
  name: string
  description: string
  pinned: boolean
  usageCount: number
  lastUsedAt: string | null
  filters: SavedInteractionQueryFilters
  createdAt: string
  updatedAt: string
}

export interface InteractionLogQueryMeta {
  searchQuery: string
  searchMode: InteractionLogSearchMode
  searchScope: InteractionLogSearchScope
  tagMode: InteractionLogTagMode
  sortBy: InteractionLogSortBy
  parsedTerms: string[]
  excludedTerms: string[]
  fieldFilters: Array<{ field: string; value: string }>
  appliedFiltersCount: number
}

export interface InteractionLogQueryResponse {
  entries: AgentInteractionEntry[]
  summary: {
    totalUnfiltered: number
    totalMatched: number
    totalTokens: number
    uniqueCollaborationsCount: number
    uniqueProjectsCount: number
    sharedMemoryKeys: string[]
    partitionPaths: string[]
    agentBreakdown: AgentPartitionBreakdown[]
    statusCounts: Record<InteractionLogStatus, number>
    executionTime: InteractionExecutionTimeSummary
  }
  facets: {
    statuses: InteractionStatusFacet[]
    tags: InteractionTagFacet[]
    kinds: InteractionKindFacet[]
    tools: InteractionToolFacet[]
    speakerRoles: InteractionSpeakerRoleFacet[]
  }
  queryMeta: InteractionLogQueryMeta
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

export type KnowledgeVaultCategory =
  | 'security_finding'
  | 'architecture_decision'
  | 'verified_protocol'
  | 'domain_invariant'
  | 'incident_postmortem'

export interface KnowledgeVaultVersionRecord {
  version: number
  versionId: string
  content: string
  summary: string
  verifiedByAgent: string
  sourceRunId: string | null
  sourceSessionId: string | null
  sourceMemoryKey: string | null
  evidenceRefs: string[]
  contentSha256: string
  previousVersionSha256: string | null
  committedAt: string
}

export interface KnowledgeVaultEntry {
  slug: string
  title: string
  category: KnowledgeVaultCategory
  tags: string[]
  projectId: string | null
  latestVersion: number
  latestVersionId: string
  latestSha256: string
  immutable: true
  createdAt: string
  updatedAt: string
  versions: KnowledgeVaultVersionRecord[]
}

export interface KnowledgeVaultIntegrityFinding {
  slug: string
  versionId: string
  status: 'verified' | 'hash_mismatch' | 'broken_parent_chain'
  expectedSha256: string
  computedSha256: string
  detail: string
}

export interface KnowledgeVaultIntegrityReport {
  verifiedAt: string
  totalEntries: number
  totalVersionsChecked: number
  intact: boolean
  findings: KnowledgeVaultIntegrityFinding[]
}

export interface CostAttributionLedgerRecord {
  id: string
  agentId: string
  agentName: string
  projectId: string
  projectName: string
  workflowId: string
  workflowName: string
  workflowKind: 'dojo_run' | 'workflow_pipeline' | 'multi_agent_collab' | 'mcp_tool_session'
  model: string
  promptTokens: number
  completionTokens: number
  toolResultTokens: number
  totalTokens: number
  costUsd: number
  verifiedOutcome: boolean
  note: string | null
  recordedAt: string
}

export interface AgentBudgetAllocation {
  targetType: 'agent' | 'project'
  targetId: string
  allocatedBudgetUsd: number
  justificationNote: string
  updatedAt: string
}

export interface AgentCostAttributionItem {
  agentId: string
  agentName: string
  role: string
  projectIds: string[]
  promptTokens: number
  completionTokens: number
  toolResultTokens: number
  totalTokens: number
  inferenceCostUsd: number
  allocatedBudgetUsd: number
  budgetUtilizationPct: number
  runsCount: number
  succeededRunsCount: number
  costPerVerifiedOutcomeUsd: number
  dominantModel: string
  topWorkflows: Array<{
    workflowName: string
    tokens: number
    costUsd: number
  }>
  roiJustificationStatus: 'optimal_roi' | 'high_consumption_justified' | 'over_budget_review'
  allocationJustification: string
}

export interface ProjectCostAttributionItem {
  projectId: string
  projectName: string
  status: string
  totalTokens: number
  inferenceCostUsd: number
  allocatedBudgetUsd: number
  budgetUtilizationPct: number
  workflowsCount: number
  verifiedOutcomesCount: number
  costPerVerifiedOutcomeUsd: number
  contributingAgents: Array<{
    agentId: string
    agentName: string
    tokens: number
    costUsd: number
    sharePct: number
  }>
  justificationSummary: string
}

export interface WorkflowTokenConsumptionItem {
  workflowId: string
  workflowName: string
  kind: 'dojo_run' | 'workflow_pipeline' | 'multi_agent_collab' | 'mcp_tool_session'
  agentId: string
  projectId: string
  projectName: string
  model: string
  promptTokens: number
  completionTokens: number
  toolResultTokens: number
  tokensConsumed: number
  costUsd: number
  shareOfTotalPct: number
  verifiedOutcome: boolean
  efficiencyRating: 'high_efficiency' | 'balanced' | 'token_heavy'
  optimizationRecommendation: string
  executedAt: string
}

export interface PlannedProjectDojoTask {
  id: string
  projectId: string
  projectName: string
  agentId: string
  taskTitle: string
  skillSlug: string | null
  model: string
  plannedRunsCount: number
  estimatedTokensPerRun: number
  complexityTier: 'standard' | 'intensive' | 'deep_audit'
  projectedAdditionalTokens: number
  projectedAdditionalCostUsd: number
  source: 'dojo_schedule' | 'orchestrator_workstream' | 'planned_project_task'
  createdAt: string
}

export interface ProjectBudgetAlertThresholdConfig {
  projectId: string
  definedLimitUsd: number
  alertThresholdPct: number
  projectionHorizonDays: number
  updatedAt: string
}

export interface BudgetAlertNotification {
  id: string
  projectId: string
  projectName: string
  severity: 'warning' | 'critical'
  currentSpendUsd: number
  projectedAdditionalCostUsd: number
  projectedTotalCostUsd: number
  definedLimitUsd: number
  alertThresholdPct: number
  projectedUtilizationPct: number
  overageUsd: number
  triggeringTasks: string[]
  message: string
  recommendedMitigation: string
  triggeredAt: string
  acknowledged: boolean
}

export interface ProjectFutureCostProjection {
  projectId: string
  projectName: string
  currentSpendUsd: number
  projectedAdditionalCostUsd: number
  projectedTotalCostUsd: number
  p90ProjectedTotalCostUsd: number
  definedProjectLimitUsd: number
  alertThresholdPct: number
  alertTriggerUsd: number
  projectedUtilizationPct: number
  projectedOverageUsd: number
  status: 'within_budget' | 'approaching_threshold' | 'budget_alert_triggered'
  historicalExecutionPattern: {
    sampleRunsCount: number
    avgTokensPerRun: number
    avgCostPerRunUsd: number
    retryOverheadMultiplier: number
    dominantModel: string
  }
  plannedDojoTasksCount: number
  plannedRunsTotal: number
  plannedTasks: PlannedProjectDojoTask[]
}

export interface FutureCostPredictorReport {
  evaluatedAt: string
  projectionHorizonDays: number
  historicalCalibration: {
    totalHistoricalRunsSampled: number
    historicalAvgTokensPerRun: number
    historicalP95TokensPerRun: number
    historicalRetryMultiplier: number
    promptTokenSharePct: number
    completionTokenSharePct: number
    toolResultTokenSharePct: number
  }
  summary: {
    totalCurrentSpendUsd: number
    totalProjectedAdditionalCostUsd: number
    totalProjectedCostUsd: number
    totalDefinedLimitsUsd: number
    overallProjectedUtilizationPct: number
    projectsExceedingThresholdCount: number
    projectsExceedingLimitCount: number
    activeBudgetAlertsCount: number
  }
  projectProjections: ProjectFutureCostProjection[]
  activeAlerts: BudgetAlertNotification[]
  thresholdConfigs: ProjectBudgetAlertThresholdConfig[]
}

export interface AgentCostAttributionReport {
  evaluatedAt: string
  modelPricingTable: Array<{
    model: string
    inputUsdPer1MTokens: number
    outputUsdPer1MTokens: number
    blendedUsdPer1MTokens: number
  }>
  summary: {
    totalTokensConsumed: number
    totalPromptTokens: number
    totalCompletionTokens: number
    totalToolResultTokens: number
    totalInferenceCostUsd: number
    totalAllocatedBudgetUsd: number
    budgetUtilizationPct: number
    activeAgentsCount: number
    activeProjectsCount: number
    workflowsAnalyzedCount: number
    topConsumingAgent: { agentId: string; costUsd: number; tokens: number } | null
    topConsumingProject: { projectId: string; projectName: string; costUsd: number; tokens: number } | null
    topConsumingWorkflow: { workflowId: string; workflowName: string; costUsd: number; tokens: number } | null
    avgCostPerVerifiedOutcomeUsd: number
  }
  agentAttributions: AgentCostAttributionItem[]
  projectAttributions: ProjectCostAttributionItem[]
  workflowConsumptions: WorkflowTokenConsumptionItem[]
  customLedgerRecords: CostAttributionLedgerRecord[]
  futureCostPredictor: FutureCostPredictorReport
}

export type ResourceNotificationResourceType = 'token_budget' | 'memory_budget' | 'combined'
export type ResourceNotificationSeverity = 'warning' | 'critical'
export type ResourceNotificationStatus = 'active' | 'paused' | 'dismissed'
export type ResourceNotificationTaskKind = 'dojo_run' | 'orchestrator_workstream' | 'collaboration'

export interface ResourceGovernorNotification {
  id: string
  fingerprint: string
  agentId: string
  agentName: string
  role: string
  taskId: string
  taskTitle: string
  taskKind: ResourceNotificationTaskKind
  projectId: string
  projectName: string
  workstreamId: string | null
  runId: string | null
  resourceType: ResourceNotificationResourceType
  utilizationPct: number
  tokenUtilizationPct: number
  memoryUtilizationPct: number
  tokensUsed: number
  maxTokenBudget: number
  memoryBytesUsed: number
  maxMemoryBytes: number
  thresholdPct: number
  severity: ResourceNotificationSeverity
  status: ResourceNotificationStatus
  message: string
  recommendedAction: string
  triggeredAt: string
  updatedAt: string
  pausedAt: string | null
  dismissedAt: string | null
  pauseConfirmationNote: string | null
}

export interface ResourceNotificationServiceConfig {
  thresholdPct: number
  pollingIntervalMs: number
  autoToastEnabled: boolean
  includeMemoryAlerts: boolean
  includeTokenAlerts: boolean
  updatedAt: string
}

export interface ResourceNotificationPollReport {
  evaluatedAt: string
  config: ResourceNotificationServiceConfig
  governorSnapshot: {
    globalTokenUtilizationPct: number
    globalMemoryUtilizationPct: number
    pressureLevel: 'normal' | 'elevated' | 'high' | 'critical'
    recommendedMaxConcurrency: number
    activeRunsCount: number
  }
  summary: {
    totalNotifications: number
    activeToastCount: number
    criticalCount: number
    warningCount: number
    pausedTasksCount: number
    dismissedCount: number
    highestUtilizationPct: number
  }
  notifications: ResourceGovernorNotification[]
}

export interface AgentSetupEnvVarItem {
  key: string
  value: string
  isSecret: boolean
  category: 'runtime' | 'security' | 'credentials' | 'limits'
  description: string
  required: boolean
}

export interface AgentSetupSafetyRuleSpec {
  id: string
  toolPattern: string
  matchArgsSubstring?: string
  action: 'allow' | 'require_approval' | 'deny'
  riskLevel: 'low' | 'medium' | 'high' | 'critical'
  description: string
  enabled: boolean
}

export interface AgentSetupSafetyInvariants {
  enforceApprovalGates: boolean
  enableIndirectInjectionFirewall: boolean
  sandboxZeroIoDefault: boolean
  contextGuardMaxInlineChars: number
  autoScaleConcurrencyReserve: boolean
  notifyAtResourceThresholdPct: number
}

export interface AgentSetupProfile {
  id: string
  agentId: string
  agentName: string
  role: string
  goal: string
  projectId: string
  providerId: string
  model: string
  skillSlug: string | null
  maxTokenBudget: number
  maxMemoryBytes: number
  maxSteps: number
  mcpProfileId: 'gateway' | 'minimal' | 'coding' | 'orchestrator' | 'research' | 'ops' | 'full' | 'custom'
  selectedToolGroups: string[]
  selectedExtraTools: string[]
  estimatedToolCount: number
  estimatedSchemaTokens: number
  cursorLimitCompliant: boolean
  envVars: AgentSetupEnvVarItem[]
  safetyRules: AgentSetupSafetyRuleSpec[]
  safetyInvariants: AgentSetupSafetyInvariants
  createdAt: string
  updatedAt: string
  lastAppliedAt: string | null
}

export interface AgentSetupPresetTemplate {
  id: string
  name: string
  badge: string
  description: string
  recommendedFor: string
  defaultAgentId: string
  defaultAgentName: string
  defaultRole: string
  defaultGoal: string
  defaultModel: string
  defaultSkillSlug: string | null
  maxTokenBudget: number
  maxMemoryBytes: number
  maxSteps: number
  mcpProfileId: AgentSetupProfile['mcpProfileId']
  selectedToolGroups: string[]
  selectedExtraTools: string[]
  envVars: AgentSetupEnvVarItem[]
  safetyRules: AgentSetupSafetyRuleSpec[]
  safetyInvariants: AgentSetupSafetyInvariants
}

export interface AgentSetupOverviewResponse {
  presets: AgentSetupPresetTemplate[]
  profiles: AgentSetupProfile[]
  mcpCatalog: {
    clientProfiles: Array<{
      id: 'gateway' | 'minimal' | 'coding' | 'orchestrator' | 'research' | 'ops' | 'full'
      name: string
      description: string
      recommendedFor: string
      groups: string[]
      extraTools?: string[]
    }>
    toolGroups: Array<{ group: string; tools: string[]; toolCount: number; estimatedTokens: number }>
    estimatedTokensPerTool: number
    cursorToolLimit: number
  }
  existingSecrets: Array<{ name: string; description: string; updatedAt: string }>
  existingPolicyRulesCount: number
  projects: Array<{ id: string; name: string }>
}

export interface AgentSetupApplyResult {
  appliedAt: string
  profile: AgentSetupProfile
  verification: {
    appliedSecretsCount: number
    secretNames: string[]
    appliedSafetyRulesCount: number
    policyRuleIds: string[]
    registeredWorkstreamId: string | null
    projectId: string
    memoryConfigKey: string
    estimatedToolCount: number
    estimatedSchemaTokens: number
    cursorLimitCompliant: boolean
  }
  dojoPrefillDraft: {
    title: string
    prompt: string
    skillSlug: string | null
    allowedToolGroups: string[]
    maxSteps: number
    maxTokenBudget: number
    sourceBadge: string
  }
}

export type DojoTemplateCategory =
  | 'security_audit'
  | 'progressive_coding'
  | 'rag_knowledge_vault'
  | 'multi_agent_collab'
  | 'finops_optimization'
  | 'custom'

export interface DojoTemplateWorkflowStep {
  stepOrder: number
  phaseTitle: string
  objective: string
  recommendedTool: string
  expectedArtifactOrMemoryKey: string
  verificationGate: string
}

export interface DojoTemplateExecutionConfig {
  title: string
  prompt: string
  skillSlug?: string
  skillVersion?: number
  providerId?: string
  model?: string
  allowedToolGroups: string[]
  maxSteps: number
  maxTokenBudget: number
  maxDurationMs: number
}

export interface DojoRunTemplate {
  schemaVersion: 'mcp-aio.dojo-template.v1'
  id: string
  slug: string
  name: string
  category: DojoTemplateCategory
  description: string
  author: string
  tags: string[]
  version: number
  builtIn: boolean
  executionConfig: DojoTemplateExecutionConfig
  multiStepWorkflow: DojoTemplateWorkflowStep[]
  deploymentsCount: number
  lastDeployedAt?: string
  createdAt: string
  updatedAt: string
}

export interface DojoTemplateDeployResult {
  template: DojoRunTemplate
  synthesizedPrompt: string
  prefillDraft: {
    title: string
    prompt: string
    skillSlug?: string
    skillVersion?: number
    providerId?: string
    model?: string
    allowedToolGroups: string[]
    maxSteps: number
    maxTokenBudget: number
    maxDurationMs: number
  }
  run?: AgentRunRecord
}

export interface ExecutiveEfficiencyWin {
  rank: number
  id: string
  skillSlug: string
  versionTransition: string
  category: string
  title: string
  summary: string
  tokenSavingsPct: number
  tokensSavedPerRun: number
  latencyReductionPct: number
  latencySavedMs: number
  successRateLiftPct: number
  evidenceTraceCount: number
  recordedAt: string
}

export interface ExecutiveSkillOpportunity {
  rank: number
  id: string
  skillSlug: string
  targetAgents: string[]
  category: string
  priority: 'critical' | 'high' | 'medium'
  title: string
  observation: string
  recommendedAction: string
  estimatedTokenSavingsPerRun: number
  estimatedLatencySavingsMs: number
  confidenceScore: number
  dojoDraft: {
    title: string
    prompt: string
    skillSlug: string
    allowedToolGroups: string[]
  }
}

export interface AgentExecutiveSummaryReport {
  generatedAt: string
  teamSummary: {
    totalOptimizationsRecorded: number
    avgTokenReductionPct: number
    avgLatencyReductionPct: number
    avgSuccessRateLiftPct: number
    estimatedTeamTokensSavedPer100Runs: number
    openSkillOpportunitiesCount: number
    teamReadinessScorePct: number
  }
  topEfficiencyWins: ExecutiveEfficiencyWin[]
  immediateSkillOpportunities: ExecutiveSkillOpportunity[]
}

export interface DojoComparableRunStepMetric {
  stepIndex: number
  kind: 'thought' | 'tool_call' | 'approval_wait' | 'tool_result' | 'final_answer' | 'error' | 'system'
  title: string
  tool: string | null
  tokens: number
  durationMs: number
  memoryMb: number
  isError: boolean
  outputExcerpt: string
}

export interface DojoComparableToolBreakdown {
  tool: string
  calls: number
  tokens: number
  totalDurationMs: number
  avgDurationMs: number
  errors: number
}

export interface DojoComparableRunMetrics {
  id: string
  title: string
  prompt: string
  sessionId: string
  status: AgentRunStatus
  skillSlug: string | null
  skillVersion: string | null
  providerId: string | null
  model: string | null
  allowedToolGroups: string[]
  isBaselineSnapshot: boolean
  createdAt: string
  startedAt: string | null
  finishedAt: string | null
  tokensUsed: number
  maxTokenBudget: number
  tokenUtilizationPct: number
  totalLatencyMs: number
  avgStepLatencyMs: number
  p95StepLatencyMs: number
  peakMemoryMb: number
  avgMemoryMb: number
  stepsUsed: number
  maxSteps: number
  toolCallCount: number
  errorStepCount: number
  estimatedCostUsd: number
  efficiencyScore: number
  stepTimeline: DojoComparableRunStepMetric[]
  toolBreakdown: DojoComparableToolBreakdown[]
}

export interface DojoComparableRunSummary {
  id: string
  title: string
  status: AgentRunStatus
  skillSlug: string | null
  model: string | null
  tokensUsed: number
  totalLatencyMs: number
  peakMemoryMb: number
  stepsUsed: number
  errorStepCount: number
  isBaselineSnapshot: boolean
  createdAt: string
}

export interface DojoComparisonMetricItem {
  metric: 'tokens' | 'latency' | 'memory' | 'steps' | 'cost'
  label: string
  unit: string
  valueA: number
  valueB: number
  delta: number
  deltaPct: number
  betterRun: 'A' | 'B' | 'tie'
}

export interface DojoStepAlignmentRow {
  stepIndex: number
  stepA: {
    title: string
    kind: string
    tool: string | null
    tokens: number
    durationMs: number
    memoryMb: number
    isError: boolean
  } | null
  stepB: {
    title: string
    kind: string
    tool: string | null
    tokens: number
    durationMs: number
    memoryMb: number
    isError: boolean
  } | null
  tokenDiff: number
  latencyDiffMs: number
  memoryDiffMb: number
}

export interface DojoExecutionSpeedVariance {
  totalLatencyMsA: number
  totalLatencyMsB: number
  latencyDeltaMs: number
  latencyDeltaPct: number
  tokensPerSecA: number
  tokensPerSecB: number
  throughputDeltaPct: number
  avgStepSpeedMsA: number
  avgStepSpeedMsB: number
  p95StepSpeedMsA: number
  p95StepSpeedMsB: number
  stepSpeedStdDevMsA: number
  stepSpeedStdDevMsB: number
  speedRegressionDetected: boolean
  varianceSummary: string
}

export interface DojoMemoryGraphRunSnapshot {
  memoryKeysMutated: string[]
  graphNodesMutated: string[]
  graphEdgesLinked: number
  totalMutationCount: number
  payloadBytesMutated: number
}

export interface DojoMemoryGraphMutationDiff {
  entityKey: string
  mutationKind: 'memory_key' | 'graph_node' | 'graph_edge' | 'vault_artifact'
  operationA: 'created' | 'updated' | 'untouched'
  operationB: 'created' | 'updated' | 'untouched'
  stepIndexA: number | null
  stepIndexB: number | null
  status: 'shared_consistent' | 'added_in_b' | 'missing_in_b' | 'diverged_payload'
  summary: string
}

export interface DojoMemoryGraphMutationsComparison {
  runAMutations: DojoMemoryGraphRunSnapshot
  runBMutations: DojoMemoryGraphRunSnapshot
  mutationDiffs: DojoMemoryGraphMutationDiff[]
  netMemoryKeysDelta: number
  netGraphEdgesDelta: number
  mutationConsistencyPct: number
}

export interface DojoPerformanceRegressionFlag {
  id: string
  dimension: 'token_consumption' | 'execution_speed' | 'memory_footprint' | 'memory_graph_mutations'
  severity: 'info' | 'warning' | 'regression'
  title: string
  detail: string
  metricDeltaLabel: string
}

export interface DojoPerformanceRegressionAnalysis {
  hasPerformanceRegression: boolean
  regressionSeverity: 'none' | 'minor' | 'moderate' | 'critical'
  regressionScoreDelta: number
  regressionFlags: DojoPerformanceRegressionFlag[]
}

export interface DojoDiffHighlightLine {
  lineNumberA: number | null
  lineNumberB: number | null
  kind: 'unchanged' | 'added' | 'removed' | 'modified'
  content: string
  annotation?: string
}

export interface DojoDiffHighlightArtifact {
  id: string
  category: 'json_memory' | 'code_payload' | 'tool_arguments' | 'prompt_directive'
  title: string
  targetKey: string
  impactOnOutcome: 'critical_root_cause' | 'recovery_fix' | 'efficiency_gain' | 'neutral'
  whyItMatters: string
  rawA: string
  rawB: string
  lines: DojoDiffHighlightLine[]
}

export interface DojoDiffHighlightOverlay {
  failureVsSuccessVerdict: string
  rootCauseCategory:
    | 'missing_path_or_argument'
    | 'json_memory_schema_drift'
    | 'code_or_prompt_mutation'
    | 'tool_selection_divergence'
    | 'optimization_refinement'
  totalHunksCount: number
  addedLinesCount: number
  removedLinesCount: number
  modifiedKeysCount: number
  diffArtifacts: DojoDiffHighlightArtifact[]
}

export interface DojoComparisonDeltas {
  tokenDelta: number
  tokenDeltaPct: number
  latencyDeltaMs: number
  latencyDeltaPct: number
  memoryDeltaMb: number
  memoryDeltaPct: number
  stepsDelta: number
  costDeltaUsd: number
  efficiencyScoreA: number
  efficiencyScoreB: number
  winnerRunId: string
  winnerSlot: 'A' | 'B' | 'tie'
  winnerLabel: string
  verdictSummary: string
  metricComparisons: DojoComparisonMetricItem[]
  stepByStepAlignment: DojoStepAlignmentRow[]
  executionSpeedVariance: DojoExecutionSpeedVariance
  memoryGraphMutations: DojoMemoryGraphMutationsComparison
  regressionAnalysis: DojoPerformanceRegressionAnalysis
  diffHighlightOverlay: DojoDiffHighlightOverlay
}

export interface DojoComparisonReport {
  generatedAt: string
  availableRuns: DojoComparableRunSummary[]
  runA: DojoComparableRunMetrics
  runB: DojoComparableRunMetrics
  deltas: DojoComparisonDeltas
}

export type StuckPatternKind =
  | 'repeating_tool_error'
  | 'consecutive_error_loop'
  | 'parameter_validation_loop'

export type StuckIncidentStatus = 'detected' | 'resetting' | 'retried' | 'resolved' | 'dismissed'

export interface HealthGuardianConfig {
  enabled: boolean
  autoResetAndRetry: boolean
  repeatErrorThreshold: number
  loopSignatureWindow: number
  maxRetryAttemptsPerRun: number
  retryTokenBudgetMultiplier: number
  retryStepLimitBonus: number
  injectErrorAvoidanceDirective: boolean
  updatedAt: string
}

export interface UpdatedRetryPromptParameters {
  originalPrompt: string
  updatedPrompt: string
  originalMaxSteps: number
  updatedMaxSteps: number
  originalMaxTokenBudget: number
  updatedMaxTokenBudget: number
  originalToolGroups: string[]
  updatedToolGroups: string[]
  parameterAdjustments: string[]
}

export interface StuckAgentIncident {
  id: string
  runId: string
  runTitle: string
  sessionId: string
  runStatus: AgentRunStatus
  skillSlug: string | null
  patternKind: StuckPatternKind
  errorSignature: string
  repeatingErrorCount: number
  affectedTool: string | null
  errorExcerpts: string[]
  detectedAt: string
  status: StuckIncidentStatus
  retryAttempt: number
  maxRetryAttempts: number
  updatedPromptParameters: UpdatedRetryPromptParameters
  retryRunId: string | null
  retryTriggeredAt: string | null
  resolutionSummary: string | null
}

export type GuardianRecoveryEventType =
  | 'stuck_detected'
  | 'auto_reset_executed'
  | 'prompt_mutated'
  | 'retry_launched'
  | 'recovery_verified'

export interface GuardianRecoveryLogEvent {
  id: string
  incidentId: string
  stuckRunId: string
  retryRunId: string | null
  agentConfigurationId: string
  skillSlug: string
  model: string
  eventType: GuardianRecoveryEventType
  triggerMode: 'auto_reset_and_retry' | 'operator_reset_and_retry'
  stageIndex: 1 | 2 | 3 | 4
  errorSignature: string
  repeatingErrorCount: number
  durationToRecoverMs: number
  tokensSavedByEarlyReset: number
  recoverySucceeded: boolean
  logMessage: string
  promptDiffExcerpt: string
  ts: string
}

export interface GuardianRecoveryCycleStage {
  stage: 1 | 2 | 3 | 4
  label: string
  status: 'completed' | 'active' | 'pending' | 'failed'
  timestamp: string | null
  detail: string
  metricBadge: string
}

export interface GuardianRecoveryCycleRecord {
  incidentId: string
  stuckRunId: string
  retryRunId: string | null
  runTitle: string
  agentConfigLabel: string
  skillSlug: string
  model: string
  errorSignature: string
  triggerMode: 'auto_reset_and_retry' | 'operator_reset_and_retry'
  cycleStatus: 'awaiting_reset' | 'in_recovery' | 'recovered' | 'exhausted'
  recoveryEfficacyPct: number
  mttrMs: number
  tokensSaved: number
  stages: GuardianRecoveryCycleStage[]
}

export interface AgentConfigRecoveryEfficacy {
  configId: string
  configLabel: string
  skillSlug: string
  model: string
  allowedToolGroups: string[]
  totalStuckIncidents: number
  autoResetCount: number
  successfulRecoveries: number
  recoveryEfficacyScore: number
  efficacyGrade: 'excellent' | 'good' | 'needs_tuning' | 'critical'
  avgRecoveryTimeMs: number
  totalTokensPreserved: number
  dominantErrorPattern: string
  recommendedConfigTuning: string
}

export interface GuardianRecoveryAnalytics {
  overallRecoveryEfficacyScore: number
  totalAutoResetEvents: number
  totalRetryEvents: number
  successfulRecoveryRatePct: number
  avgTimeToRecoverMs: number
  totalTokensSavedByGuardian: number
  recoveryCycles: GuardianRecoveryCycleRecord[]
  configEfficacyScores: AgentConfigRecoveryEfficacy[]
  aggregatedLogs: GuardianRecoveryLogEvent[]
}

export interface HealthGuardianResetRetryResult {
  incident: StuckAgentIncident
  resetRun: AgentRunRecord | null
  retryRun: AgentRunRecord
  triggeredAutomatically: boolean
  recoveryAnalytics: GuardianRecoveryAnalytics
}

export interface HealthGuardianScanResult {
  scannedAt: string
  config: HealthGuardianConfig
  totalRunsInspected: number
  activeStuckCount: number
  totalRetriedCount: number
  newlyDetectedIncidents: StuckAgentIncident[]
  autoRetriedResults: HealthGuardianResetRetryResult[]
  incidents: StuckAgentIncident[]
  recoveryAnalytics: GuardianRecoveryAnalytics
}

// ============================================================================
// AGENT EFFICIENCY & AUTONOMY HUB — 10 NEW CAPABILITIES FOR AI AGENTS
// ============================================================================

export interface AgentEfficiencyAuditPillar {
  pillarNumber: number
  id:
    | 'fuzzy_ast_patch'
    | 'symbol_skeleton_indexer'
    | 'pre_exec_dry_run'
    | 'hypothesis_ledger'
    | 'budgeted_context_packer'
    | 'anti_hallucination_grounding'
    | 'adaptive_model_tier_router'
    | 'malformed_json_auto_repair'
    | 'resumable_checkpoint_cursor'
    | 'idempotency_side_effect_guard'
  title: string
  mcpToolName: string
  apiEndpoint: string
  agentPainPoint: string
  implementedMechanism: string
  measurableImpact: string
  usageCount: number
  tokensSavedTotal: number
  preventedFailuresTotal: number
  status: 'active_enforced'
}

export interface FuzzyPatchResult {
  id: string
  path: string
  matched: boolean
  matchStrategy: 'exact' | 'whitespace_canonical' | 'trimmed_anchor_window' | 'no_match'
  matchConfidencePct: number
  matchedStartLine: number | null
  matchedEndLine: number | null
  indentationHealed: boolean
  appliedToDisk: boolean
  tokensSavedVsFullRewrite: number
  diffPreview: string
  repairedContentExcerpt: string
  createdAt: string
}

export interface ExtractedSymbolItem {
  kind: 'interface' | 'type' | 'class' | 'function' | 'const' | 'route'
  name: string
  exported: boolean
  lineStart: number
  lineEnd: number
  signature: string
}

export interface SymbolSkeletonResult {
  id: string
  path: string
  totalLines: number
  symbolsCount: number
  originalChars: number
  skeletonChars: number
  originalEstimatedTokens: number
  skeletonEstimatedTokens: number
  compressionRatioPct: number
  symbols: ExtractedSymbolItem[]
  skeletonText: string
  createdAt: string
}

export interface DryRunStepEvaluation {
  stepIndex: number
  tool: string
  targetPath: string | null
  verdict: 'ready' | 'requires_approval' | 'blocked_by_lease' | 'missing_target_file' | 'denied_by_policy'
  policyAction: 'allow' | 'require_approval' | 'deny'
  leaseAllowed: boolean
  fileExistsOnDisk: boolean | null
  estimatedTokens: number
  reason: string
}

export interface DryRunSimulationReport {
  id: string
  agentId: string
  sessionId: string
  readinessScorePct: number
  canProceedWithoutBlocker: boolean
  totalSteps: number
  readyStepsCount: number
  approvalGatesTriggered: number
  leaseConflictsCount: number
  missingPathsCount: number
  totalEstimatedTokens: number
  steps: DryRunStepEvaluation[]
  remediationAdvice: string
  createdAt: string
}

export type HypothesisStatus = 'untested' | 'testing' | 'confirmed' | 'refuted'

export interface AgentHypothesisRecord {
  id: string
  sessionId: string
  agentId: string
  title: string
  observation: string
  hypothesisStatement: string
  status: HypothesisStatus
  confidencePct: number
  supportingEvidenceRefs: string[]
  contradictingEvidenceRefs: string[]
  nextVerificationTool: string
  createdAt: string
  updatedAt: string
}

export interface PackedContextChunk {
  sourceType: 'knowledge_vault' | 'goal' | 'skill' | 'memory'
  keyOrSlug: string
  title: string
  relevanceScore: number
  estimatedTokens: number
  excerpt: string
}

export interface BudgetedContextPackResult {
  id: string
  query: string
  maxTokenBudget: number
  totalTokensUsed: number
  budgetUtilizationPct: number
  includedChunksCount: number
  omittedChunksCount: number
  packedChunks: PackedContextChunk[]
  compiledContextMarkdown: string
  createdAt: string
}

export interface GroundingReferenceCheck {
  refType: 'file_path' | 'mcp_tool' | 'memory_or_vault_key'
  rawReference: string
  exists: boolean
  closestValidSuggestion: string | null
  verificationSource: string
}

export interface GroundingVerificationReport {
  id: string
  groundingScorePct: number
  totalReferencesChecked: number
  verifiedCount: number
  hallucinatedCount: number
  isSafeToPublish: boolean
  verifiedReferences: GroundingReferenceCheck[]
  hallucinatedReferences: GroundingReferenceCheck[]
  summary: string
  createdAt: string
}

export interface AdaptiveModelRouteDecision {
  id: string
  taskPromptExcerpt: string
  complexityClassification: 'trivial_formatting' | 'standard_tool_loop' | 'deep_architecture_or_security'
  recommendedTier: 'economy_fast' | 'balanced_workhorse' | 'frontier_reasoning'
  primaryModel: string
  primaryProviderId: string
  failoverModel: string
  failoverProviderId: string
  failoverTriggered: boolean
  estimatedInputTokens: number
  estimatedCostUsd: number
  baselineFrontierCostUsd: number
  costSavingsPct: number
  rationale: string
  createdAt: string
}

export interface JsonAutoRepairResult {
  id: string
  wasMalformed: boolean
  isValidAfterRepair: boolean
  repairsApplied: string[]
  originalRaw: string
  repairedJsonString: string
  parsedObject: Record<string, unknown> | unknown[] | null
  createdAt: string
}

export interface CheckpointQueueItemState {
  index: number
  item: string
  status: 'pending' | 'completed' | 'failed' | 'skipped'
  resultSummary: string | null
  updatedAt: string | null
}

export interface ResumableCheckpointQueue {
  queueId: string
  title: string
  agentId: string
  totalItems: number
  completedCount: number
  failedCount: number
  remainingCount: number
  progressPct: number
  currentIndex: number
  nextPendingItem: string | null
  status: 'in_progress' | 'completed' | 'paused_with_failures'
  items: CheckpointQueueItemState[]
  createdAt: string
  updatedAt: string
}

export interface IdempotencyLedgerRecord {
  idempotencyKey: string
  toolName: string
  argsSha256: string
  agentId: string
  status: 'in_flight' | 'committed'
  executionCount: number
  deduplicatedHits: number
  cachedOutcome: Record<string, unknown>
  createdAt: string
  updatedAt: string
  expiresAt: string
}

export interface IdempotencyCheckResponse {
  idempotencyKey: string
  toolName: string
  argsSha256: string
  deduplicatedReplay: boolean
  status: 'in_flight' | 'committed'
  executionCount: number
  deduplicatedHits: number
  cachedOutcome: Record<string, unknown>
  message: string
}

export interface AgentEfficiencyHubOverviewReport {
  generatedAt: string
  summary: {
    totalPillarsActive: number
    totalEfficiencyInvocations: number
    totalTokensSavedByHub: number
    totalPreventedAgentFailures: number
    activeHypothesesCount: number
    confirmedHypothesesCount: number
    refutedDeadEndsBlocked: number
    activeCheckpointQueuesCount: number
    idempotencyDeduplicatedReplays: number
    averageGroundingScorePct: number
  }
  auditPillars: AgentEfficiencyAuditPillar[]
  hypotheses: AgentHypothesisRecord[]
  checkpointQueues: ResumableCheckpointQueue[]
  idempotencyLedger: IdempotencyLedgerRecord[]
  recentFuzzyPatches: FuzzyPatchResult[]
  recentSymbolSkeletons: SymbolSkeletonResult[]
  recentDryRuns: DryRunSimulationReport[]
  recentContextPacks: BudgetedContextPackResult[]
  recentGroundingReports: GroundingVerificationReport[]
  recentModelRoutes: AdaptiveModelRouteDecision[]
  recentJsonRepairs: JsonAutoRepairResult[]
}

export type MultimodalGrounderModality = 'image' | 'pdf' | 'code_snippet'
export type MultimodalGrounderSourceChannel = 'file_upload' | 'camera_capture' | 'clipboard_paste'

export interface DojoMultimodalGrounderRecord {
  id: string
  title: string
  modality: MultimodalGrounderModality
  sourceChannel: MultimodalGrounderSourceChannel
  mimeType: string
  fileName: string
  byteSize: number
  sha256Hash: string
  previewDataUrl: string | null
  extractedGroundingText: string
  structuredFacts: string[]
  languageOrFormat: string
  estimatedTokenCount: number
  pinnedToActiveContext: boolean
  linkedRunIds: string[]
  redactionApplied: boolean
  createdBy: string
  createdAt: string
}

export type DojoDriftCategory =
  | 'hallucination'
  | 'task_focus_loss'
  | 'instruction_boundary_violation'
  | 'context_grounder_neglect'

export type DojoDriftStatus = 'aligned' | 'minor_drift' | 'moderate_drift' | 'critical_drift'

export interface DojoDriftTurnCheckpoint {
  stepIndex: number
  inputOrToolSummary: string
  alignmentScorePct: number
  driftDeltaPct: number
  flaggedCategory: DojoDriftCategory | null
  status: DojoDriftStatus
}

export interface DojoDriftDeviationFinding {
  id: string
  category: DojoDriftCategory
  severity: 'low' | 'medium' | 'high' | 'critical'
  stepIndex: number
  title: string
  violatedInstructionRule: string
  observedSessionInput: string
  evidenceExcerpt: string
  remediationAdvice: string
}

export interface DojoDriftAnalysisReport {
  id: string
  runId: string | null
  runTitle: string
  analyzedAt: string
  initialSystemInstructionsExcerpt: string
  initialTaskPrompt: string
  allowedToolGroups: string[]
  pinnedGrounderIds: string[]
  pinnedGroundersCount: number
  alignmentScorePct: number
  hallucinationRiskPct: number
  focusRetentionPct: number
  grounderAdherencePct: number
  driftStatus: DojoDriftStatus
  turnByTurnDriftTimeline: DojoDriftTurnCheckpoint[]
  detectedDeviations: DojoDriftDeviationFinding[]
  correctiveReanchorPrompt: string
  reanchoredAt: string | null
  reanchoredRunId: string | null
}

export interface DojoMultimodalAndDriftOverview {
  grounders: DojoMultimodalGrounderRecord[]
  pinnedGroundersCount: number
  totalGrounderTokens: number
  compiledGrounderPromptBlock: string
  driftReports: DojoDriftAnalysisReport[]
  latestDriftReport: DojoDriftAnalysisReport | null
  summaryStats: {
    totalGrounders: number
    byModality: Record<MultimodalGrounderModality, number>
    bySourceChannel: Record<MultimodalGrounderSourceChannel, number>
    totalDriftAnalyses: number
    flaggedDriftSessionsCount: number
    averageAlignmentScorePct: number
    reanchoredSessionsCount: number
  }
}

// ============================================================================
// EPHEMERAL MEMORY SWEEPER & DOJO TASK PRIORITIZER (RL BOTTLENECK RESOLVER)
// ============================================================================

export type NodeUtilityClassification =
  | 'high_utility_anchor'
  | 'moderate_utility'
  | 'low_utility_ephemeral'

export interface GraphMemoryUtilityEvaluation {
  nodeRef: string
  memoryKey: string
  label: string
  valueExcerpt: string
  tags: string[]
  estimatedTokens: number
  graphDegree: number
  ageHours: number
  executionReferencesCount: number
  utilityScore: number
  breakdown: {
    graphDegreeScore: number
    recencyDecayScore: number
    executionReferenceScore: number
    semanticDensityScore: number
  }
  classification: NodeUtilityClassification
  pinnedExempt: boolean
  archiveRecommendationReason: string
  updatedAt: string
}

export interface ArchivedKnowledgeNodeRecord {
  archiveId: string
  nodeRef: string
  memoryKey: string
  originalValue: string
  originalTags: string[]
  originalAuthor: string
  originalSessionId: string | null
  incidentEdgesSnapshot: Array<{
    id: string
    fromKind: string
    fromId: string
    toKind: string
    toId: string
    relation: string
    note?: string
    weight: number
    author: string
  }>
  utilityScoreAtArchive: number
  reclaimedTokens: number
  sha256Hash: string
  sweepTriggerMode: 'idle_auto_sweep' | 'manual_sweep'
  archiveReason: string
  archivedAt: string
  restoredAt: string | null
}

export interface EphemeralSweeperCycleLog {
  id: string
  executedAt: string
  triggerMode: 'idle_auto_sweep' | 'manual_sweep' | 'dry_run_scan'
  systemIdleVerified: boolean
  idleSecondsObserved: number
  scannedNodesCount: number
  lowUtilityIdentifiedCount: number
  archivedNodesCount: number
  reclaimedTokensInCycle: number
  activeContextReductionPct: number
  summary: string
}

export interface EphemeralSweeperConfig {
  autoSweepOnIdleEnabled: boolean
  utilityThreshold: number
  idleWindowSeconds: number
  maxActiveContextTokenTarget: number
  protectSharedCoreAndContracts: boolean
}

export interface EphemeralMemorySweeperOverview {
  config: EphemeralSweeperConfig
  systemIdleStatus: {
    isIdle: boolean
    activeDojoRunsCount: number
    secondsSinceLastActivity: number
    readyForIdleSweep: boolean
  }
  activeWindowStats: {
    totalActiveNodes: number
    totalActiveMemoryTokens: number
    highUtilityCount: number
    moderateUtilityCount: number
    lowUtilityCandidateCount: number
    potentialReclaimableTokens: number
    totalArchivedNodesCount: number
    cumulativeTokensReclaimed: number
    contextLeanEfficiencyPct: number
  }
  evaluatedNodes: GraphMemoryUtilityEvaluation[]
  archivedNodes: ArchivedKnowledgeNodeRecord[]
  sweepHistory: EphemeralSweeperCycleLog[]
}

export type RlPriorityTag =
  | 'rl:high-priority-bottleneck-resolver'
  | 'rl:critical-path-unblocker'
  | 'rl:fast-path-verified'
  | 'rl:standard-queue'

export interface RlArchetypeQEntry {
  archetypeId: string
  label: string
  skillSlug: string
  pathPatternSignature: string
  qValueScore: number
  historicalRunsCount: number
  succeededRunsCount: number
  historicalSuccessRatePct: number
  bottlenecksResolvedCount: number
  avgDownstreamWorkstreamsUnblocked: number
  avgRewardSignal: number
  lastRewardDelta: number
  assignedHighPriorityTag: RlPriorityTag
  updatedAt: string
}

export interface PrioritizedDojoTaskItem {
  targetId: string
  targetKind: 'orchestrator_workstream' | 'scheduled_dojo_task' | 'workspace_task'
  projectId: string | null
  projectName: string | null
  title: string
  agentIdOrOwner: string
  skillSlug: string | null
  previousPriority: WorkstreamPriority
  recommendedPriority: WorkstreamPriority
  priorityElevated: boolean
  rlPriorityScore: number
  qValueContribution: number
  bottleneckResolutionPotentialScore: number
  downstreamDependentsCount: number
  unresolvedBlockerMessagesCount: number
  assignedHighPriorityTags: RlPriorityTag[]
  rationale: string
  appliedAt: string | null
}

export interface RlFeedbackEpisodeRecord {
  id: string
  runId: string
  projectId: string | null
  workstreamId: string | null
  archetypeId: string
  skillSlug: string
  outcome: 'succeeded' | 'failed'
  bottleneckResolved: boolean
  downstreamUnblockedCount: number
  tokensUsed: number
  computedReward: number
  previousQValue: number
  newQValue: number
  recordedAt: string
}

export interface DojoTaskPrioritizerOverview {
  rlHyperparameters: {
    learningRateAlpha: number
    discountFactorGamma: number
    bottleneckResolutionBonus: number
    autoAssignHighPriorityTags: boolean
  }
  summaryStats: {
    totalRlEpisodesProcessed: number
    totalBottlenecksResolvedHistorically: number
    highPriorityTaggedTasksCount: number
    elevatedWorkstreamsCount: number
    averageTopQueueQValue: number
    estimatedLeadTimeReductionPct: number
  }
  qTable: RlArchetypeQEntry[]
  prioritizedQueue: PrioritizedDojoTaskItem[]
  recentEpisodes: RlFeedbackEpisodeRecord[]
}

// --- Auto-Compliance Auditor & Agent Brainstorming Canvas ---

export type ComplianceFindingCategory = 'security_misconfiguration' | 'outdated_api_pattern'

export type ComplianceRuleCode =
  | 'SEC_HIGH_RISK_POLICY_ALLOW'
  | 'SEC_LETHAL_TRIFECTA_TOOL_GROUPS'
  | 'SEC_MISSING_WRITE_LEASE_ISOLATION'
  | 'SEC_UNBOUNDED_TOKEN_BUDGET'
  | 'API_LEGACY_GEMINI_SDK'
  | 'API_DEPRECATED_MODEL_ALIAS'
  | 'API_LEGACY_COMPLETIONS_ENDPOINT'
  | 'API_UNPINNED_EXTERNAL_BRIDGE'

export type ComplianceFindingSeverity = 'critical' | 'high' | 'medium' | 'low'
export type ComplianceFindingStatus = 'open' | 'remediated' | 'acknowledged'

export type ComplianceSourceKind =
  | 'policy_rule'
  | 'orchestrator_workstream'
  | 'skill_playbook'
  | 'dojo_run'
  | 'inference_provider'
  | 'dojo_template'

export interface ComplianceFinding {
  id: string
  category: ComplianceFindingCategory
  code: ComplianceRuleCode
  severity: ComplianceFindingSeverity
  status: ComplianceFindingStatus
  title: string
  summary: string
  evidenceSnippet: string
  sourceKind: ComplianceSourceKind
  sourceId: string
  sourceLabel: string
  relatedPolicyRuleId: string | null
  agentId: string | null
  remediationActionLabel: string
  remediationNote: string | null
  detectedAt: string
  lastSeenAt: string
  remediatedAt: string | null
}

export interface ComplianceAuditorDaemonConfig {
  enabled: boolean
  intervalSeconds: number
  scanPolicies: boolean
  scanWorkstreams: boolean
  scanSkillsAndTemplates: boolean
  scanActiveRuns: boolean
  autoHighlightInPoliciesView: boolean
  lastBackgroundScanAt: string | null
  lastTrigger: 'background_daemon' | 'manual_scan' | 'policy_change' | 'boot'
  scansCompletedCount: number
}

export interface ComplianceAuditScanCycle {
  id: string
  ts: string
  trigger: 'background_daemon' | 'manual_scan' | 'policy_change' | 'boot'
  durationMs: number
  scannedConfigsCount: number
  openFindingsCount: number
  securityMisconfigCount: number
  outdatedApiCount: number
  complianceScorePct: number
}

export interface ComplianceAuditorReport {
  config: ComplianceAuditorDaemonConfig
  complianceScorePct: number
  totalOpenCount: number
  criticalAndHighCount: number
  securityMisconfigCount: number
  outdatedApiCount: number
  remediatedCount: number
  scannedConfigsCount: number
  findings: ComplianceFinding[]
  highlightedRuleIds: string[]
  recentScans: ComplianceAuditScanCycle[]
}

export type StickyNoteColor = 'amber' | 'sky' | 'emerald' | 'violet' | 'rose' | 'slate'
export type BrainstormingArrowKind = 'dependency' | 'contract_handoff' | 'verification_gate'
export type BrainstormingPriority = 'critical' | 'high' | 'normal' | 'low'

export interface BrainstormingStickyNote {
  id: string
  title: string
  objective: string
  agentId: string
  agentName: string
  role: string
  priority: BrainstormingPriority
  color: StickyNoteColor
  x: number
  y: number
  ownedPaths: string[]
  readOnlyPaths: string[]
  allowedToolGroups: string[]
  skillSlug: string | null
  estimatedTokens: number
  deliverables: string[]
  updatedAt: string
}

export interface BrainstormingArrow {
  id: string
  fromNoteId: string
  toNoteId: string
  label: string
  kind: BrainstormingArrowKind
  contractName: string | null
}

export interface SerializedOrchestratorTaskItem {
  queueOrder: number
  executionWave: number
  noteId: string
  taskId: string | null
  workstreamId: string | null
  title: string
  objective: string
  agentId: string
  agentName: string
  role: string
  priority: BrainstormingPriority
  dependsOnNoteIds: string[]
  dependsOnAgentIds: string[]
  incomingHandoffContracts: string[]
  ownedPaths: string[]
  allowedToolGroups: string[]
  estimatedTokens: number
  status: 'queued' | 'dispatched'
}

export interface BrainstormingBoard {
  id: string
  name: string
  description: string
  targetProjectId: string | null
  stickyNotes: BrainstormingStickyNote[]
  arrows: BrainstormingArrow[]
  lastSerializedAt: string | null
  lastSerializedProjectId: string | null
  lastSerializedQueue: SerializedOrchestratorTaskItem[]
  createdAt: string
  updatedAt: string
}

export interface SerializeBoardResult {
  board: BrainstormingBoard
  projectId: string
  projectName: string
  serializedQueue: SerializedOrchestratorTaskItem[]
  wavesCount: number
  createdWorkstreamsCount: number
  createdContractsCount: number
  createdTasksCount: number
  project: OrchestrationProjectView
}

export type BlackboardSlotStatus = 'hypothesis' | 'in_progress' | 'verified' | 'blocked'

export interface BlackboardSlot {
  id: string
  key: string
  namespace: string
  title: string
  summary: string
  structuredPayload: Record<string, unknown>
  status: BlackboardSlotStatus
  ownerAgentId: string
  ownerRole: string
  subscriberAgentIds: string[]
  confidencePct: number
  evidenceRefs: string[]
  version: number
  updatedAt: string
}

export type SemanticResourceKind =
  | 'api_contract'
  | 'db_schema'
  | 'code_symbol'
  | 'shared_skill'
  | 'deployment_slot'

export interface SemanticIntentLock {
  id: string
  resourceKey: string
  resourceKind: SemanticResourceKind
  holderAgentId: string
  holderRole: string
  intentDescription: string
  relatedPaths: string[]
  waitingAgentIds: string[]
  status: 'active' | 'released' | 'expired'
  acquiredAt: string
  expiresAt: string
}

export type ConsensusCategory =
  | 'architecture_contract'
  | 'schema_migration'
  | 'tool_bundle_change'
  | 'conflict_resolution'

export type ConsensusVoteChoice = 'approve' | 'reject' | 'abstain_with_caveat'
export type ConsensusProposalStatus =
  | 'open'
  | 'quorum_reached'
  | 'rejected'
  | 'escalated_to_operator'

export interface ConsensusOption {
  id: string
  label: string
  technicalSummary: string
}

export interface ConsensusVoteRecord {
  agentId: string
  agentRole: string
  choice: ConsensusVoteChoice
  selectedOptionId: string
  weight: number
  rationale: string
  evidenceRef: string | null
  votedAt: string
}

export interface ConsensusProposal {
  id: string
  title: string
  category: ConsensusCategory
  problemStatement: string
  proposerAgentId: string
  targetProjectId: string | null
  options: ConsensusOption[]
  votes: ConsensusVoteRecord[]
  quorumThresholdPct: number
  requiredVotersCount: number
  status: ConsensusProposalStatus
  winningOptionId: string | null
  approvalRatioPct: number
  resolvedSynthesis: string | null
  createdAt: string
  updatedAt: string
}

export interface AgentCapabilityBundle {
  id: string
  slug: string
  name: string
  targetRole: string
  description: string
  toolGroups: string[]
  pinnedTools: string[]
  skillSlugs: string[]
  memoryNamespacePrefix: string
  recommendedMcpProfile: 'gateway' | 'minimal' | 'coding' | 'orchestrator' | 'research' | 'ops' | 'full'
  maxInlineOutputChars: number
  estimatedSchemaTokens: number
  readinessChecklist: string[]
  installedCount: number
  updatedAt: string
}

export interface TaskBundleMatchResult {
  taskObjective: string
  recommendedBundle: AgentCapabilityBundle
  matchScorePct: number
  matchedKeywords: string[]
  suggestedAdditionalTools: string[]
  suggestedSkillSlugs: string[]
  suggestedBlackboardKeys: string[]
  rationale: string
}

export interface SharedEnvironmentBootstrapManifest {
  manifestId: string
  generatedAt: string
  manifestFingerprintSha256: string
  environmentName: string
  sharedSessionId: string
  mcpEndpoints: {
    streamableHttpUrl: string
    gatewayProfileUrl: string
    orchestratorProfileUrl: string
    stdioCommand: string
  }
  environmentReadiness: {
    ready: boolean
    readinessScorePct: number
    totalRegisteredToolGroups: number
    totalRegisteredTools: number
    activeSkillsCount: number
    sharedMemoryEntriesCount: number
    activePolicyRulesCount: number
    activeProjectsCount: number
  }
  activeCoordinationState: {
    activeBlackboardSlotsCount: number
    verifiedFactsCount: number
    activeSemanticLocksCount: number
    openConsensusProposalsCount: number
    quorumReachedCount: number
  }
  availableBundles: Array<{
    slug: string
    name: string
    targetRole: string
    toolGroups: string[]
    skillSlugs: string[]
  }>
  quickOnboardingInstructions: string[]
}

export type AgentPresenceStatus = 'idle' | 'busy' | 'awaiting_handoff' | 'offline'

export interface AgentPresenceNode {
  agentId: string
  agentName: string
  role: string
  status: AgentPresenceStatus
  activeBundleSlug: string
  mountedToolGroups: string[]
  mountedSkillSlugs: string[]
  contextWindowUtilizationPct: number
  currentTaskSummary: string | null
  completedTasksCount: number
  lastHeartbeatAt: string
}

export interface AgentAuctionBid {
  agentId: string
  agentName: string
  role: string
  status: AgentPresenceStatus
  totalFitScorePct: number
  toolGroupCoveragePct: number
  skillCoveragePct: number
  contextHeadroomPct: number
  availabilityBonus: number
  rationale: string
}

export interface TaskAuctionBidResult {
  auctionId: string
  taskTitle: string
  taskObjective: string
  requiredToolGroups: string[]
  requiredSkillSlugs: string[]
  winningAgentId: string
  winningAgentName: string
  winningScorePct: number
  bids: AgentAuctionBid[]
  blackboardDelegationKey: string
  delegatedAt: string
}

export interface PlaybookStepSpec {
  stepOrder: number
  title: string
  toolName: string
  skillSlug: string | null
  purpose: string
  blackboardOutputKey: string | null
}

export interface SharedToolSkillPlaybook {
  id: string
  slug: string
  name: string
  category: 'coordination' | 'security_audit' | 'fullstack_delivery' | 'knowledge_synthesis'
  description: string
  targetRole: string
  requiredToolGroups: string[]
  requiredSkillSlugs: string[]
  steps: PlaybookStepSpec[]
  estimatedTokensSaved: number
  executionsCount: number
  updatedAt: string
}

export interface ContextHandoffCapsule {
  id: string
  capsuleSha256: string
  fromAgentId: string
  fromAgentRole: string
  toAgentId: string
  toAgentRole: string
  taskTitle: string
  executiveSummary: string
  completedDeliverables: string[]
  touchedFiles: string[]
  activeBlackboardKeys: string[]
  transferredSemanticLocks: string[]
  recommendedBundleSlug: string
  pinnedSkillSlugs: string[]
  nextStepChecklist: string[]
  status: 'ready_for_pickup' | 'accepted'
  createdAt: string
}

export interface EnvironmentDoctorIssue {
  id: string
  kind:
    | 'missing_skill'
    | 'uninitialized_blackboard_contract'
    | 'unknown_tool_group'
    | 'high_context_pressure_agent'
  severity: 'high' | 'medium' | 'low'
  targetSlugOrKey: string
  referencedBy: string
  description: string
  autoProvisionable: boolean
  status: 'open' | 'provisioned'
}

export interface EnvironmentDoctorReport {
  checkedAt: string
  healthScorePct: number
  bundlesAuditedCount: number
  playbooksAuditedCount: number
  installedSkillsCount: number
  missingSkillsCount: number
  autoProvisionedCount: number
  provisionedSkillSlugs: string[]
  issues: EnvironmentDoctorIssue[]
}

export type UniversalSkillCategory =
  | 'coordination'
  | 'security_governance'
  | 'code_synthesis'
  | 'memory_rag'
  | 'evaluation_qa'

export interface UniversalSkillVersionSnapshot {
  versionNumber: number
  versionId: string
  semver: string
  contentSha256: string
  changelog: string
  authorAgentId: string
  createdAt: string
}

export interface UniversalRegistrySkillEntry {
  id: string
  slug: string
  name: string
  artifactKind?: 'skill' | 'tool_definition'
  category: UniversalSkillCategory
  description: string
  instructions: string
  authorAgentId: string
  latestVersionNumber: number
  latestVersionId: string
  semver: string
  contentSha256: string
  requiresSkills: string[]
  requiresTools?: string[]
  requiredToolGroups: string[]
  pinnedMcpTools: string[]
  tags: string[]
  verificationStatus?: 'draft' | 'peer_verified' | 'gold_standard'
  verifiedByAgents?: string[]
  pulledByAgents?: string[]
  pullCount?: number
  usageCount: number
  successCount: number
  failureCount: number
  successRatePct: number
  avgLatencyMs: number
  avgTokensSaved: number
  effectivenessRankScore: number
  versions: UniversalSkillVersionSnapshot[]
  updatedAt: string
}

export interface AgentSkillPullReceipt {
  id: string
  receiptSha256: string
  skillSlug: string
  skillName: string
  semver: string
  versionId: string
  sourceAuthorAgentId: string
  targetAgentId: string
  targetAgentName: string
  resolvedDependencySlugs: string[]
  mountedToolGroups: string[]
  mountedMcpTools: string[]
  autoInstalledToSkillStore: string[]
  verificationStatus: 'draft' | 'peer_verified' | 'gold_standard'
  pulledAt: string
}

export interface SharedTeamEnvironmentPack {
  id: string
  slug: string
  title: string
  description: string
  targetTeamRoles: string[]
  rootSkillSlugs: string[]
  resolvedTransitiveSkillSlugs: string[]
  requiredToolGroups: string[]
  pinnedToolNames: string[]
  sharedBlackboardKeys: string[]
  mcpProfileId: string
  gatewayUrl: string
  cursorMcpJson: string
  mountedByAgents: string[]
  estimatedContextSavingsPct: number
  packSha256: string
  createdByAgent: string
  updatedAt: string
}

export interface UniversalSkillDependencyNode {
  slug: string
  name: string
  semver: string
  depth: number
  requiresSkills: string[]
  requiredToolGroups: string[]
  installedInSkillStore: boolean
  inUniversalRegistry: boolean
}

export interface UniversalSkillDependencyResolution {
  rootSlug: string
  hasCycle: boolean
  cyclePath: string[]
  installOrder: string[]
  combinedToolGroups: string[]
  combinedPinnedMcpTools: string[]
  missingInSkillStore: string[]
  autoInstalledSlugs: string[]
  nodes: UniversalSkillDependencyNode[]
}

export type SwarmHelpCategory =
  | 'code_review'
  | 'security_verification'
  | 'tool_troubleshooting'
  | 'architecture_unblock'

export interface AgentSwarmHelpRequest {
  id: string
  requesterAgentId: string
  requesterRole: string
  title: string
  category: SwarmHelpCategory
  urgency: 'normal' | 'high' | 'critical'
  problemDescription: string
  blockedResourceKey: string | null
  requiredSkills: string[]
  requiredToolGroups: string[]
  matchedHelperAgentId: string | null
  matchedHelperName: string | null
  matchScorePct: number
  status: 'open' | 'resolved'
  resolutionSummary: string | null
  resolvedByAgentId: string | null
  blackboardSlotKey: string | null
  createdAt: string
  resolvedAt: string | null
}

export interface SharedEnvSyncCheckpoint {
  id: string
  checkpointSha256: string
  label: string
  authorAgentId: string
  sharedSessionId: string
  readinessScorePct: number
  pinnedSkillVersions: Array<{ slug: string; semver: string; versionId: string }>
  verifiedBlackboardKeys: string[]
  activeSemanticLockKeys: string[]
  activeAgentsCount: number
  notes: string
  createdAt: string
}

export interface DojoRegistryMcpToolSuggestion {
  toolName: string
  toolGroup: string
  sourceSkillSlug: string
  sourceSkillName: string
  sourceSkillSemver: string
  verificationStatus: 'draft' | 'peer_verified' | 'gold_standard'
  relevanceScorePct: number
  estimatedSuccessRateLiftPct: number
  historicalSuccessRatePct: number
  avgTokensSaved: number
  matchedKeywords: string[]
  whySuggested: string
  recommendedInvocationHint: string
  alreadyInAllowedGroups: boolean
}

export interface DojoRegistrySkillSuggestion {
  skillSlug: string
  skillName: string
  semver: string
  category: UniversalSkillCategory
  verificationStatus: 'draft' | 'peer_verified' | 'gold_standard'
  effectivenessRankScore: number
  relevanceScorePct: number
  estimatedSuccessRateLiftPct: number
  historicalSuccessRatePct: number
  avgTokensSaved: number
  unutilizedMcpTools: string[]
  requiredToolGroups: string[]
  missingToolGroups: string[]
  requiresSkills: string[]
  matchedKeywords: string[]
  whyItImprovesSuccess: string
}

export interface DojoSkillSuggestionEngineReport {
  analysisId: string
  analysisSha256: string
  analyzedAt: string
  taskDescription: string
  targetAgentId: string
  detectedTaskDomains: string[]
  alreadyUtilizedMcpTools: string[]
  alreadyUtilizedSkillSlugs: string[]
  totalRegistryEntriesScanned: number
  unutilizedCandidateToolsCount: number
  suggestedMcpTools: DojoRegistryMcpToolSuggestion[]
  suggestedSkills: DojoRegistrySkillSuggestion[]
  recommendedDojoPatch: {
    recommendedPrimarySkillSlug: string | null
    recommendedToolGroupsToAdd: string[]
    mergedAllowedToolGroups: string[]
    recommendedMcpToolsToInvoke: string[]
    combinedSuccessRateLiftPct: number
    combinedEstimatedTokensSaved: number
    promptAugmentationDirective: string
  }
}

export interface DojoSkillSuggestionApplyReceipt {
  id: string
  receiptSha256: string
  appliedAt: string
  targetAgentId: string
  adoptedSkillSlug: string | null
  adoptedSkillSemver: string | null
  adoptedMcpTools: string[]
  addedToolGroups: string[]
  mergedAllowedToolGroups: string[]
  estimatedSuccessRateLiftPct: number
  augmentedPrompt: string
  pullReceipt: AgentSkillPullReceipt | null
}

export interface AgentCoordinationHubOverview {
  manifest: SharedEnvironmentBootstrapManifest
  blackboardSlots: BlackboardSlot[]
  semanticLocks: SemanticIntentLock[]
  consensusProposals: ConsensusProposal[]
  capabilityBundles: AgentCapabilityBundle[]
  agentPresence: AgentPresenceNode[]
  playbooks: SharedToolSkillPlaybook[]
  handoffCapsules: ContextHandoffCapsule[]
  doctorReport: EnvironmentDoctorReport
  universalRegistry: UniversalRegistrySkillEntry[]
  pullReceipts?: AgentSkillPullReceipt[]
  sharedEnvPacks?: SharedTeamEnvironmentPack[]
  swarmHelpRequests: AgentSwarmHelpRequest[]
  syncCheckpoints: SharedEnvSyncCheckpoint[]
  stateSyncStatus?: AgentStateSyncStatusReport
}

export type AgentStateSyncDomain =
  | 'policy'
  | 'skill'
  | 'shared_memory'
  | 'blackboard'
  | 'universal_registry'
  | 'agent_session'

export interface AgentStateSyncEvent {
  id: string
  monotonicRevision: number
  domain: AgentStateSyncDomain
  action: string
  entityKey: string
  summary: string
  originTabId: string
  originActor: string
  channelName: string
  stateVectorSha256: string
  propagatedAgentSessionIds: string[]
  propagatedCount: number
  payload: Record<string, unknown>
  createdAt: string
}

export interface AgentStateSyncSessionSubscription {
  sessionId: string
  agentId: string
  agentRole: string
  tabInstanceId: string
  status: 'active' | 'synced' | 'stale'
  lastSyncedRevision: number
  lastSyncedStateVectorSha256: string
  appliedPolicySnapshot: {
    rulesCount: number
    denyRulesCount: number
    requireApprovalRulesCount: number
    lastPolicyEventId: string | null
  }
  appliedSkillSlugs: string[]
  appliedMemoryKeysCount: number
  lastSyncAt: string
}

export interface AgentStateSyncStatusReport {
  channelName: string
  monotonicRevision: number
  stateVectorSha256: string
  lastEventAt: string | null
  activeTabInstancesCount: number
  activeAgentSessionsCount: number
  domainRevisions: Record<AgentStateSyncDomain, number>
  recentEvents: AgentStateSyncEvent[]
  activeSessionSubscriptions: AgentStateSyncSessionSubscription[]
  deltaEvents?: AgentStateSyncEvent[]
  hasUpdatesSinceRevision?: boolean
}

export interface AgentStateSyncBroadcastFrame {
  frameId: string
  type: 'state_mutation' | 'tab_hello' | 'tab_ack' | 'force_reconcile'
  channelName: string
  originTabId: string
  domain: AgentStateSyncDomain
  action: string
  entityKey: string
  summary: string
  monotonicRevision?: number
  stateVectorSha256?: string
  event?: AgentStateSyncEvent | null
  emittedAt: string
}

// --- Agent Persona Modeler (YAML Archetypes & Dojo System-Prompt Auto-Injection) ---
export type AgentPersonaRiskTolerance = 'conservative' | 'balanced' | 'exploratory'
export type AgentPersonaVerificationPolicy =
  | 'strict_evidence_first'
  | 'rapid_prototype_then_verify'
  | 'zero_trust_audit'
export type AgentPersonaCategory =
  | 'debugging'
  | 'prototyping'
  | 'security_audit'
  | 'orchestration'
  | 'custom'

export interface AgentPersonaParsedSpec {
  archetypeName: string
  slug: string
  category: AgentPersonaCategory
  summary: string
  roleDirective: string
  tone: string
  riskTolerance: AgentPersonaRiskTolerance
  verificationPolicy: AgentPersonaVerificationPolicy
  toolUsageStrategy: string
  coreDirectives: string[]
  forbiddenBehaviors: string[]
  recommendedToolGroups: string[]
  recommendedSkillSlugs: string[]
  maxStepsHint: number
  tokenBudgetHint: number
  autoInjectInDojo: boolean
}

export interface AgentPersonaArchetype {
  id: string
  slug: string
  name: string
  category: AgentPersonaCategory
  summary: string
  yamlTemplate: string
  parsedSpec: AgentPersonaParsedSpec
  compiledSystemPromptModifier: string
  modifierSha256: string
  autoInjectInDojo: boolean
  isBuiltInPreset: boolean
  injectionsCount: number
  lastInjectedRunId: string | null
  lastInjectedAt: string | null
  updatedAt: string
}

export interface AgentPersonaInjectionReceipt {
  id: string
  personaId: string
  personaSlug: string
  personaName: string
  runId: string
  sessionId: string
  injectionMode: 'auto_default' | 'explicit_selection'
  modifierSha256: string
  compiledSystemPromptModifier: string
  injectedAt: string
}

export interface AgentPersonaModelerReport {
  activeDefaultPersona: AgentPersonaArchetype | null
  autoInjectEnabledCount: number
  totalInjectionsCount: number
  archetypes: AgentPersonaArchetype[]
  recentInjectionReceipts: AgentPersonaInjectionReceipt[]
}

export interface AgentPersonaYamlPreview {
  valid: boolean
  errors: string[]
  parsedSpec: AgentPersonaParsedSpec
  compiledSystemPromptModifier: string
  modifierSha256: string
}

// --- MCP Plugin Scaffolder (Standardized TypeScript MCP Server Boilerplate Generator) ---
export type McpPluginTemplateId =
  | 'stdio-tool-server'
  | 'streamable-http-microservice'
  | 'workspace-security-scanner'
  | 'stateful-sqlite-memory-plugin'
  | 'external-rest-api-wrapper'

export interface McpPluginToolParamSpec {
  name: string
  type: 'string' | 'number' | 'boolean' | 'string_array'
  required: boolean
  description: string
}

export interface McpPluginToolSpec {
  name: string
  title: string
  description: string
  readOnlyHint: boolean
  destructiveHint: boolean
  parameters: McpPluginToolParamSpec[]
}

export interface McpPluginScaffoldTemplate {
  id: McpPluginTemplateId
  name: string
  category: 'stdio' | 'http' | 'security' | 'database' | 'integration'
  transport: 'stdio' | 'streamable-http'
  summary: string
  defaultServerName: string
  defaultPackageName: string
  defaultTargetDirectory: string
  recommendedToolGroup: string
  defaultTools: McpPluginToolSpec[]
  features: string[]
}

export interface McpPluginGeneratedFile {
  relativePath: string
  language: 'typescript' | 'json' | 'markdown'
  description: string
  content: string
  lineCount: number
  sha256: string
}

export interface McpPluginScaffoldResult {
  scaffoldId: string
  templateId: McpPluginTemplateId
  serverName: string
  packageName: string
  version: string
  transport: 'stdio' | 'streamable-http'
  targetDirectory: string
  includeResourceProvider: boolean
  includePromptTemplates: boolean
  includePolicyGateComments: boolean
  tools: McpPluginToolSpec[]
  files: McpPluginGeneratedFile[]
  bridgeRegistrationDraft: {
    name: string
    transport: 'stdio' | 'streamable-http'
    command: string | null
    args: string[]
    url: string | null
  }
  materializedToWorkspace: boolean
  materializedFilePaths: string[]
  generatedAt: string
}

// --- Export Session Report (Dojo Execution Logs + Memory Graphs + Skill Evolution Checkpoints) ---
export type SessionReportExportFormat = 'markdown' | 'pdf' | 'both'

export interface DojoSessionExecutionLogEntry {
  stepIndex: number
  timestamp: string
  kind: 'thought' | 'tool_call' | 'approval_wait' | 'tool_result' | 'final_answer' | 'error' | 'system'
  title: string
  tool: string | null
  argsSummary: string | null
  outputExcerpt: string | null
  durationMs: number
  tokens: number
  traceId: string | null
  approvalId: string | null
}

export interface DojoSessionCorrelatedTraceEntry {
  traceId: string
  timestamp: string
  agent: string
  tool: string
  status: 'ok' | 'error'
  durationMs: number
  tokens: number
  error: string | null
}

export interface DojoSessionMemoryGraphNode {
  id: string
  kind: string
  label: string
  excerpt: string
  degree: number
  tags: string[]
  updatedAt: string
}

export interface DojoSessionMemoryGraphEdge {
  id: string
  fromKind: string
  fromId: string
  toKind: string
  toId: string
  relation: string
  note: string | null
  author: string
  createdAt: string
}

export interface DojoSessionSkillCheckpointEntry {
  checkpointId: string
  sessionNumber: number
  skillSlug: string
  skillName: string
  status: string
  fromVersion: string
  toVersion: string
  beforeRunId: string
  afterRunId: string
  successRateLiftPct: number
  tokenReductionPct: number
  latencyDeltaMs: number
  parameterTweaksSummary: Array<{
    parameter: string
    beforeValue: string
    afterValue: string
    impact: 'improved' | 'neutral' | 'tightened'
    rationale: string
  }>
  rootCauseAnalysis: string
  createdAt: string
}

export interface DojoSessionAuditReport {
  reportId: string
  runId: string
  sessionId: string
  runTitle: string
  runStatus: string
  prompt: string
  personaSlug: string | null
  personaName: string | null
  skillSlug: string | null
  skillVersion: string | null
  model: string | null
  stepsUsed: number
  maxSteps: number
  tokensUsed: number
  maxTokenBudget: number
  totalDurationMs: number
  startedAt: string | null
  finishedAt: string | null
  finalOutput: string | null
  errorReason: string | null
  executionLogs: {
    stepsCount: number
    toolCallsCount: number
    errorStepsCount: number
    approvalsCount: number
    steps: DojoSessionExecutionLogEntry[]
    correlatedTraces: DojoSessionCorrelatedTraceEntry[]
    reflectionsSummary: Array<{
      id: string
      title: string
      severity: string
      confidence: string
      verificationStatus: string
      rootCauseHypothesis: string
    }>
  }
  memoryGraph: {
    sessionMemoriesCount: number
    totalGraphNodesCount: number
    totalGraphEdgesCount: number
    nodes: DojoSessionMemoryGraphNode[]
    edges: DojoSessionMemoryGraphEdge[]
  }
  skillEvolutionCheckpoints: {
    totalCheckpointsCount: number
    matchedSkillCheckpointsCount: number
    avgSuccessRateLiftPct: number
    avgTokenReductionPct: number
    checkpoints: DojoSessionSkillCheckpointEntry[]
  }
  markdownContent: string
  markdownFileName: string
  pdfBase64: string
  pdfFileName: string
  pdfByteSize: number
  pdfPageCount: number
  reportSha256: string
  generatedAt: string
}

export interface DojoSessionReportExportReceipt {
  reportId: string
  runId: string
  sessionId: string
  runTitle: string
  format: SessionReportExportFormat
  stepsCount: number
  memoryNodesCount: number
  memoryEdgesCount: number
  checkpointsCount: number
  pdfByteSize: number
  pdfPageCount: number
  reportSha256: string
  generatedAt: string
}

// --- MCP Fleet Overview (Active Server Connections, Tool Call Success Rates & Avg Latency per Tool) ---
export type McpFleetServerHealthStatus = 'healthy' | 'degraded' | 'offline' | 'disabled'

export interface McpFleetServerNode {
  serverId: string
  serverName: string
  serverKind: 'primary_local_stdio' | 'streamable_http_gateway' | 'bridged_external_mcp'
  transport: 'stdio' | 'streamable-http'
  endpointOrCommand: string
  enabled: boolean
  healthStatus: McpFleetServerHealthStatus
  activeConnectionsCount: number
  registeredToolsCount: number
  totalToolCalls: number
  successfulCalls: number
  failedCalls: number
  successRatePct: number
  avgLatencyMs: number
  p95LatencyMs: number
  pinStatus: 'pinned' | 'drift_detected' | 'unpinned'
  pinnedFingerprint: string | null
  lastSyncOrActivityAt: string | null
  lastError: string | null
}

export interface McpFleetActiveConnection {
  connectionId: string
  sessionId: string
  agentLabel: string
  serverId: string
  serverName: string
  transport: 'stdio' | 'streamable-http' | 'in-memory-dojo'
  profileId: string
  requestCount: number
  toolCallCount: number
  errorCount: number
  successRatePct: number
  avgLatencyMs: number
  lastTool: string | null
  connectedAt: string
  lastSeenAt: string
  status: 'active' | 'idle'
}

export interface McpFleetToolTelemetryItem {
  toolName: string
  serverId: string
  serverName: string
  toolGroup: string
  transport: 'stdio' | 'streamable-http'
  totalCalls: number
  successCount: number
  errorCount: number
  successRatePct: number
  avgLatencyMs: number
  p50LatencyMs: number
  p95LatencyMs: number
  maxLatencyMs: number
  totalTokens: number
  avgTokens: number
  lastCalledAt: string | null
  lastStatus: 'ok' | 'error' | 'never_called'
  healthStatus: 'optimal' | 'warning' | 'critical' | 'idle'
}

export interface McpFleetHeartbeatMonitorConfig {
  pollingEnabled: boolean
  pollIntervalMs: number
  latencyAlertThresholdMs: number
  disconnectAfterConsecutiveFailures: number
  autoAlertOnDisconnect: boolean
}

export interface McpFleetHeartbeatSample {
  sampleId: string
  serverId?: string
  serverName?: string
  transport?: 'stdio' | 'streamable-http'
  state?: 'connected' | 'high_latency' | 'disconnected'
  status: 'connected' | 'high_latency' | 'disconnected'
  rttMs: number | null
  jitterMs?: number
  consecutiveFailures?: number
  errorReason: string | null
  sampledAt?: string
  polledAt: string
}

export interface McpFleetServerHeartbeatSeries {
  serverId: string
  serverName: string
  serverKind?: 'primary_local_stdio' | 'streamable_http_gateway' | 'bridged_external_mcp'
  transport: 'stdio' | 'streamable-http'
  endpointOrCommand?: string
  currentState?: 'connected' | 'high_latency' | 'disconnected'
  connectionState: 'connected' | 'high_latency' | 'disconnected'
  lastHeartbeatAt: string | null
  lastRttMs: number | null
  minRttMs: number
  avgRttMs: number
  maxRttMs: number
  jitterMs: number
  consecutiveFailures: number
  uptimePct: number
  disconnectedSince?: string | null
  disconnectReason?: string | null
  simulatedDisconnectActive: boolean
  recentSamples: McpFleetHeartbeatSample[]
}

export interface McpFleetDisconnectAlert {
  alertId: string
  serverId: string
  serverName: string
  serverKind?: 'primary_local_stdio' | 'streamable_http_gateway' | 'bridged_external_mcp'
  transport: 'stdio' | 'streamable-http'
  endpointOrCommand?: string
  severity: 'critical' | 'warning' | 'info'
  alertKind: 'server_disconnected' | 'heartbeat_timeout' | 'high_latency_spike' | 'server_reconnected'
  status: 'active' | 'acknowledged' | 'resolved'
  title?: string
  message?: string
  reason: string
  lastKnownRttMs: number | null
  observedRttMs?: number | null
  consecutiveFailures?: number
  consecutiveMissedHeartbeats: number
  detectedAt?: string
  triggeredAt: string
  acknowledgedAt: string | null
  resolvedAt: string | null
  recoveryActionHint?: string
}

export interface McpFleetHeartbeatMonitorReport {
  config: McpFleetHeartbeatMonitorConfig
  totalPollCyclesCount: number
  lastPollAt: string | null
  fleetAvgHeartbeatRttMs: number
  fleetMaxHeartbeatRttMs: number
  connectedServersCount: number
  highLatencyServersCount: number
  disconnectedServersCount: number
  activeAlertsCount?: number
  serverHeartbeats: McpFleetServerHeartbeatSeries[]
  alerts?: McpFleetDisconnectAlert[]
  activeAlerts: McpFleetDisconnectAlert[]
  recentAlertsHistory: McpFleetDisconnectAlert[]
}

export interface McpFleetOverviewReport {
  generatedAt: string
  fleetSummary: {
    totalRegisteredServers: number
    onlineServersCount: number
    degradedOrOfflineServersCount: number
    activeServerConnectionsCount: number
    totalRegisteredToolsCount: number
    activeToolsCalledCount: number
    totalToolCalls: number
    totalSuccessCalls: number
    totalErrorCalls: number
    fleetSuccessRatePct: number
    fleetAvgLatencyMs: number
    fleetP50LatencyMs: number
    fleetP95LatencyMs: number
  }
  servers: McpFleetServerNode[]
  activeConnections: McpFleetActiveConnection[]
  toolMetrics: McpFleetToolTelemetryItem[]
  heartbeatMonitor: McpFleetHeartbeatMonitorReport
  lastProbeReceipt: {
    probeId: string
    probedServersCount: number
    healthyServersCount: number
    avgProbeRttMs: number
    probedAt: string
  } | null
  serverAnalytics?: McpFleetServerAnalyticsReport
  recentFleetAuditReports?: McpFleetAuditExportReceipt[]
  pingLatency24hHistory?: McpFleetPingLatency24hReport
}

export type FlowchartRoutingNodeKind =
  | 'intake_router'
  | 'rag_retrieval'
  | 'mcp_tool_dispatch'
  | 'dojo_agent_router'
  | 'sub_agent_step'
  | 'verification_gate'
  | 'synthesis_output'

export type FlowchartRoutingNodeStatus =
  | 'idle'
  | 'queued'
  | 'active_routing'
  | 'completed'
  | 'failed'
  | 'skipped'

export interface FlowchartRoutingNode {
  nodeId: string
  stepNumber: number
  label: string
  subLabel: string
  nodeKind: FlowchartRoutingNodeKind
  agentRole: string
  status: FlowchartRoutingNodeStatus
  isCurrentActiveHop: boolean
  toolOrSkillName: string | null
  toolGroup: string | null
  providerModel: string | null
  durationMs: number
  tokensUsed: number
  inputPayloadExcerpt: string
  outputPayloadExcerpt: string
  linkedDojoRunId: string | null
  linkedDojoStepIndex: number | null
  laneIndex: 0 | 1 | 2
  columnIndex: number
}

export interface FlowchartRoutingEdge {
  edgeId: string
  fromNodeId: string
  toNodeId: string
  routeLabel: string
  routingCondition: 'on_success' | 'agent_branch' | 'tool_loop' | 'fallback_recovery'
  status: 'pending' | 'active_pulse' | 'traversed' | 'blocked'
  isAnimatedPulse: boolean
  payloadTokens: number
  latencyMs: number
}

export interface FlowchartRoutingHopTrace {
  hopIndex: number
  nodeId: string
  edgeId: string | null
  timestamp: string
  agentRole: string
  actionSummary: string
  status: FlowchartRoutingNodeStatus
  latencyMs: number
  tokens: number
}

export interface WorkflowDojoRoutingFlowchartReport {
  generatedAt: string
  workflowId: string
  workflowName: string
  workflowDescription: string
  workflowRunId: string | null
  workflowRunStatus: 'idle' | 'running' | 'succeeded' | 'failed'
  dojoRunId: string | null
  dojoRunTitle: string | null
  dojoRunStatus: string
  dojoSkillSlug: string | null
  dojoModel: string | null
  activeHopIndex: number
  totalHopsCount: number
  currentActiveNodeId: string | null
  currentActiveEdgeId: string | null
  activeRoutingPathIds: string[]
  activeEdgeIds: string[]
  totalRouteLatencyMs: number
  totalRouteTokens: number
  nodes: FlowchartRoutingNode[]
  edges: FlowchartRoutingEdge[]
  stepTraceTimeline: FlowchartRoutingHopTrace[]
  availableDojoRuns: Array<{
    runId: string
    title: string
    status: string
    skillSlug: string | null
    model: string | null
    stepsCount: number
    tokensUsed: number
    createdAt: string
  }>
}

// ============================================================================
// Interactive Skill Builder (Live Sandbox Tool Parameter Validation)
// ============================================================================

export type SkillBuilderParamType =
  | 'string'
  | 'number'
  | 'boolean'
  | 'path_in_sandbox'
  | 'json_object'
  | 'enum'

export interface SkillBuilderParamSpec {
  name: string
  type: SkillBuilderParamType
  required: boolean
  description: string
  defaultValue?: string
  enumValues?: string[]
  minNumber?: number
  maxNumber?: number
  patternRegex?: string
  disallowPathTraversal?: boolean
  disallowShellMetachars?: boolean
}

export interface SkillBuilderToolTemplate {
  templateId: string
  title: string
  toolName: string
  toolGroup: string
  description: string
  recommendedSandboxMode: 'js-vm' | 'program-args' | 'guarded-shell'
  parameters: SkillBuilderParamSpec[]
  defaultTestArgs: Record<string, unknown>
}

export interface SkillBuilderParamValidationItem {
  paramName: string
  expectedType: SkillBuilderParamType
  rawValue: unknown
  passed: boolean
  severity: 'ok' | 'warning' | 'error'
  message: string
  remediationHint?: string
}

export interface SkillBuilderSandboxValidationResult {
  sessionId: string
  skillSlug: string
  skillTitle: string
  toolName: string
  sandboxId: string
  sandboxName: string
  sandboxRootPath: string
  executionMode: 'js-vm' | 'program-args' | 'guarded-shell'
  status: 'passed' | 'failed_params' | 'failed_sandbox'
  paramValidations: SkillBuilderParamValidationItem[]
  securityBoundaryChecks: Array<{
    checkId: string
    label: string
    passed: boolean
    detail: string
  }>
  liveSandboxProbe: {
    executed: boolean
    commandSummary: string
    exitCode: number
    durationMs: number
    stdoutPreview: string
    stderrPreview: string
    createdFiles: string[]
    negativeEscapeProbeStatus: 'blocked' | 'not_tested' | 'failed'
    negativeEscapeProbeDetail: string
  }
  synthesizedSkillMarkdown: string
  validationReceiptSha256: string
  committedToSkillStore: boolean
  committedSkillVersionId: string | null
  validatedAt: string
}

export interface SkillBuilderOverviewReport {
  generatedAt: string
  availableSandboxes: Array<{
    id: string
    name: string
    rootPath: string
    isolationLevel: string
    allowShell: boolean
    maxTimeoutMs: number
    execCount: number
  }>
  toolTemplates: SkillBuilderToolTemplate[]
  recentValidations: SkillBuilderSandboxValidationResult[]
}

// ============================================================================
// Project Orchestrator: Autonomous Swarm Mode (Dynamic Task Negotiation & Parallel Jobs)
// ============================================================================

export type AutonomousSwarmNegotiationStrategy =
  | 'capability_auction_bid'
  | 'work_stealing_load_balance'
  | 'critical_path_first'

export interface AutonomousSwarmConfig {
  projectId: string
  enabled: boolean
  negotiationStrategy: AutonomousSwarmNegotiationStrategy
  maxParallelJobs: number
  autoResolvePathLeases: boolean
  autoPeerReviewQuorum: boolean
  updatedAt: string
}

export interface SwarmAgentBidProposal {
  workstreamId: string
  agentId: string
  agentName: string
  role: string
  targetWorkstreamId: string
  targetGoal: string
  capabilityMatchScorePct: number
  pathOwnershipScorePct: number
  dependencyReadinessPct: number
  loadFactorPct: number
  compositeBidScore: number
  proposedOwnedPaths: string[]
  rationale: string
}

export interface SwarmTaskAssignmentItem {
  workstreamId: string
  assignedAgentId: string
  assignedAgentName: string
  role: string
  goal: string
  priority: 'critical' | 'high' | 'normal' | 'low'
  winningBidScore: number
  runnerUpAgentId: string | null
  runnerUpBidScore: number | null
  negotiatedWritePaths: string[]
  deconflictedPathsCount: number
  peerReviewSignoffAgentId: string
  peerReviewSignoffVerdict: 'approved'
  executionBatchWave: number
}

export interface SwarmParallelJobExecution {
  jobId: string
  workstreamId: string
  agentId: string
  agentName: string
  dojoRunId: string
  batchWave: number
  status: 'queued' | 'running' | 'succeeded' | 'failed'
  targetPaths: string[]
  tokensUsed: number
  durationMs: number
  verificationReceiptSha256: string
  outputSummary: string
  startedAt: string
  completedAt: string
}

export interface SwarmNegotiationMessage {
  id: string
  timestamp: string
  fromAgentId: string
  toAgentId: string
  phase: 'bid_proposal' | 'lease_arbitration' | 'peer_signoff' | 'parallel_dispatch' | 'checkpoint_commit'
  summary: string
}

export interface SwarmNegotiationRoundRecord {
  roundId: string
  projectId: string
  projectName: string
  strategy: AutonomousSwarmNegotiationStrategy
  status: 'negotiating' | 'executing_parallel' | 'completed'
  totalWorkstreamsCount: number
  parallelWavesCount: number
  deconflictedPathCollisionsCount: number
  autoApprovedPeerReviewsCount: number
  parallelJobsLaunchedCount: number
  parallelJobsSucceededCount: number
  totalSwarmDurationMs: number
  totalSwarmTokens: number
  bids: SwarmAgentBidProposal[]
  assignments: SwarmTaskAssignmentItem[]
  parallelJobs: SwarmParallelJobExecution[]
  negotiationTranscript: SwarmNegotiationMessage[]
  startedAt: string
  completedAt: string
}

export interface AutonomousSwarmModeReport {
  generatedAt: string
  projectId: string
  projectName: string
  config: AutonomousSwarmConfig
  swarmMetrics: {
    totalAutonomousRounds: number
    totalParallelJobsCompleted: number
    avgNegotiationConsensusPct: number
    zeroHumanInterventionRatePct: number
    pathCollisionsAutoResolved: number
  }
  latestNegotiationRound: SwarmNegotiationRoundRecord | null
  recentRoundsHistory: SwarmNegotiationRoundRecord[]
}

export type BrainstormingRoutingProtocol =
  | 'a2a_handoff'
  | 'contract_payload'
  | 'verification_receipt'
  | 'dependency_unlock'

export interface BrainstormingLiveRoutingPacket {
  packetId: string
  boardId: string
  arrowId: string
  fromNoteId: string
  toNoteId: string
  fromNoteTitle: string
  toNoteTitle: string
  fromAgentId: string
  toAgentId: string
  arrowKind: BrainstormingArrowKind
  messageProtocol: BrainstormingRoutingProtocol
  payloadSummary: string
  hopOrder: number
  executionWave: number
  progressPct: number
  latencyMs: number
  tokensTransferred: number
  status: 'in_transit' | 'delivered' | 'verified'
  linkedDojoRunId: string | null
  dispatchedAt: string
}

export interface BrainstormingRoutingPathTelemetry {
  arrowId: string
  fromNoteId: string
  toNoteId: string
  fromNoteTitle: string
  toNoteTitle: string
  fromAgentId: string
  toAgentId: string
  arrowKind: BrainstormingArrowKind
  label: string
  waveFrom: number
  waveTo: number
  isCurrentlyRouting: boolean
  routedMessagesCount: number
  lastPayloadExcerpt: string
  avgLatencyMs: number
  tokensRouted: number
}

export interface BrainstormingRoutingTelemetryReport {
  generatedAt: string
  boardId: string
  boardName: string
  simulationActive: boolean
  activeHopCursor: number
  totalRoutingHopsCount: number
  activeInTransitPacketsCount: number
  deliveredPacketsCount: number
  avgHopLatencyMs: number
  totalRoutedTokens: number
  activePackets: BrainstormingLiveRoutingPacket[]
  routingPaths: BrainstormingRoutingPathTelemetry[]
}

export interface AutonomousSwarmAnalyticsStrategyMetric {
  strategy: AutonomousSwarmNegotiationStrategy
  label: string
  roundsCount: number
  negotiationSuccessRatePct: number
  avgConsensusScorePct: number
  avgParallelJobsPerRound: number
  avgWaveLatencyMs: number
  throughputTasksPerMin: number
}

export interface AutonomousSwarmAnalyticsAgentMetric {
  agentId: string
  agentName: string
  role: string
  bidsSubmittedCount: number
  bidsWonCount: number
  winRatePct: number
  avgBidScore: number
  peerReviewsSignedCount: number
  parallelJobsSucceededCount: number
  parallelJobsFailedCount: number
  avgTaskDurationMs: number
  totalTokensProcessed: number
  throughputScorePct: number
}

export interface AutonomousSwarmAnalyticsActiveTaskItem {
  taskId: string
  workstreamId: string
  projectId: string
  projectName: string
  taskTitle: string
  assignedAgentId: string
  assignedAgentName: string
  peerReviewerAgentId: string
  negotiationStrategy: AutonomousSwarmNegotiationStrategy
  batchWave: number
  negotiationStatus: 'consensus_reached' | 'renegotiated' | 'in_progress'
  executionStatus: 'queued' | 'running' | 'succeeded'
  bidConsensusScorePct: number
  durationMs: number
  tokensUsed: number
  speedupVsSequentialRatio: number
  linkedDojoRunId: string | null
  updatedAt: string
}

export interface AutonomousSwarmAnalyticsTimelinePoint {
  bucketLabel: string
  roundId: string
  projectId: string
  projectName: string
  tasksCompleted: number
  parallelWaves: number
  negotiationSuccessPct: number
  throughputTasksPerMin: number
  totalDurationMs: number
  timestamp: string
}

export interface AutonomousSwarmAnalyticsReport {
  generatedAt: string
  summary: {
    activeSwarmProjectsCount: number
    activeTasksCount: number
    completedSwarmTasksCount: number
    totalNegotiationRoundsCount: number
    negotiationSuccessRatePct: number
    firstRoundConsensusRatePct: number
    peerReviewAutoSignoffRatePct: number
    selfSignoffViolationsBlockedCount: number
    pathLeaseAutoDeconflictRatePct: number
    swarmThroughputTasksPerMin: number
    swarmThroughputTokensPerSec: number
    parallelSpeedupFactor: number
    avgNegotiationLatencyMs: number
    avgWaveExecutionMs: number
  }
  strategyBreakdown: AutonomousSwarmAnalyticsStrategyMetric[]
  agentPerformanceMatrix: AutonomousSwarmAnalyticsAgentMetric[]
  activeTaskThroughputItems: AutonomousSwarmAnalyticsActiveTaskItem[]
  throughputTimelineSeries: AutonomousSwarmAnalyticsTimelinePoint[]
}

// ============================================================================
// Automated Benchmarking Suite (Skills & Evals)
// ============================================================================

export type BenchmarkDatasetCategory =
  | 'code_synthesis_refactor'
  | 'security_policy_compliance'
  | 'multi_agent_coordination'
  | 'context_compression_rag'

export interface StandardizedBenchmarkTestCase {
  caseId: string
  title: string
  prompt: string
  expectedTools: string[]
  expectedInvariants: string[]
  baselineTokens: number
  difficulty: 'standard' | 'hard' | 'adversarial'
}

export interface StandardizedBenchmarkDataset {
  datasetId: string
  slug: string
  name: string
  category: BenchmarkDatasetCategory
  version: string
  description: string
  baselineTokensTotal: number
  targetAccuracyThresholdPct: number
  testCases: StandardizedBenchmarkTestCase[]
  recommendedSkillSlugs: string[]
}

export interface AgentBenchmarkCaseExecution {
  caseId: string
  caseTitle: string
  passed: boolean
  accuracyScorePct: number
  tokensUsed: number
  baselineTokens: number
  tokenSavingsPct: number
  latencyMs: number
  invokedTools: string[]
  verificationEvidence: string
}

export interface AgentBenchmarkScorecard {
  agentId: string
  agentName: string
  role: string
  mountedSkillSlugs: string[]
  datasetId: string
  datasetName: string
  casesPassedCount: number
  totalCasesCount: number
  accuracyScorePct: number
  tokenEfficiencyScorePct: number
  compositeBenchmarkScore: number
  totalTokensUsed: number
  baselineTokensTotal: number
  tokensSavedVsBaseline: number
  tokensPerAccuracyPoint: number
  avgLatencyMs: number
  verdict: 'certified_optimal' | 'needs_tuning' | 'regression_alert'
  caseExecutions: AgentBenchmarkCaseExecution[]
  evaluatedAt: string
}

export interface AutomatedBenchmarkSuiteRunRecord {
  benchmarkRunId: string
  datasetId: string
  datasetName: string
  category: BenchmarkDatasetCategory
  evaluatedAgentsCount: number
  avgAccuracyScorePct: number
  avgTokenEfficiencyScorePct: number
  avgCompositeScore: number
  topPerformerAgentId: string
  topPerformerAgentName: string
  totalTokensConsumed: number
  totalTokensSavedVsBaseline: number
  receiptSha256: string
  agentScorecards: AgentBenchmarkScorecard[]
  completedAt: string
}

export interface AutomatedBenchmarkingSuiteOverviewReport {
  generatedAt: string
  summary: {
    standardizedDatasetsCount: number
    registeredAgentsCount: number
    totalBenchmarkRunsCount: number
    fleetAvgAccuracyPct: number
    fleetAvgTokenEfficiencyPct: number
    fleetCompositeScore: number
    totalBaselineTokensSaved: number
    topRankedAgentId: string
    topRankedAgentName: string
  }
  datasets: StandardizedBenchmarkDataset[]
  agentLeaderboard: Array<{
    rank: number
    agentId: string
    agentName: string
    role: string
    mountedSkillsCount: number
    avgAccuracyScorePct: number
    avgTokenEfficiencyScorePct: number
    compositeScore: number
    runsEvaluatedCount: number
    verdict: 'certified_optimal' | 'needs_tuning' | 'regression_alert'
  }>
  latestRun: AutomatedBenchmarkSuiteRunRecord | null
  runHistory: AutomatedBenchmarkSuiteRunRecord[]
}

// ============================================================================
// Live JSON-RPC 2.0 Telemetry Drawer (MCP Fleet Overview)
// ============================================================================

export interface McpJsonRpcRequestEnvelope {
  jsonrpc: '2.0'
  id: string
  method: 'tools/call'
  params: {
    name: string
    arguments: Record<string, unknown>
    _meta: {
      sessionId: string
      agentId: string
      profileId: string
      traceToken: string
    }
  }
}

export interface McpJsonRpcResponseEnvelope {
  jsonrpc: '2.0'
  id: string
  result?: {
    content: Array<{ type: 'text'; text: string }>
    isError: boolean
    _telemetry: {
      durationMs: number
      tokensEstimated: number
      contextGuardSpilled: boolean
      redactedSecretsCount: number
    }
  }
  error?: {
    code: number
    message: string
    data?: Record<string, unknown>
  }
}

export interface McpToolJsonRpcTraceFrame {
  frameId: string
  jsonRpcId: string
  toolName: string
  toolGroup: string
  serverId: string
  serverName: string
  transport: 'stdio' | 'streamable-http' | 'in-memory-dojo'
  sessionId: string
  agentId: string
  status: 'ok' | 'error'
  latencyMs: number
  requestBytes: number
  responseBytes: number
  tokensCount: number
  payloadSha256: string
  rawRequestJsonRpc: McpJsonRpcRequestEnvelope
  rawResponseJsonRpc: McpJsonRpcResponseEnvelope
  capturedAt: string
}

export interface McpToolJsonRpcTelemetryReport {
  generatedAt: string
  toolName: string
  toolGroup: string
  serverId: string
  serverName: string
  transport: 'stdio' | 'streamable-http'
  totalTracedFramesCount: number
  okFramesCount: number
  errorFramesCount: number
  avgLatencyMs: number
  p95LatencyMs: number
  avgPayloadBytes: number
  frames: McpToolJsonRpcTraceFrame[]
}

// ============================================================================
// Real-Time MCP Server Analytics (Tool Invocation Frequency & Error Rates)
// & MCP Fleet PDF / Markdown Audit Report Export
// ============================================================================

export interface McpFleetServerToolFrequencyItem {
  toolName: string
  toolGroup: string
  invocationsCount: number
  serverInvocationSharePct: number
  fleetInvocationSharePct: number
  invocationsPerMin: number
  errorCount: number
  errorRatePct: number
  avgLatencyMs: number
  p95LatencyMs: number
}

export interface McpFleetServerErrorBreakdown {
  totalErrorCalls: number
  errorRatePct: number
  timeoutErrorsCount: number
  rpcProtocolErrorsCount: number
  policyBlockErrorsCount: number
  validationErrorsCount: number
  topFailingTools: Array<{
    toolName: string
    errorCount: number
    errorRatePct: number
    lastErrorCode: number
    lastErrorMessage: string
  }>
}

export interface McpFleetServerInvocationBucket {
  bucketLabel: string
  invocationsCount: number
  errorCallsCount: number
  errorRatePct: number
  avgLatencyMs: number
}

export interface McpFleetServerAnalyticsEntry {
  serverId: string
  serverName: string
  serverKind: 'primary_local_stdio' | 'streamable_http_gateway' | 'bridged_external_mcp'
  transport: 'stdio' | 'streamable-http'
  healthStatus: McpFleetServerHealthStatus
  totalInvocations: number
  successfulInvocations: number
  failedInvocations: number
  fleetInvocationSharePct: number
  invocationsPerMin: number
  peakInvocationsPerMin: number
  errorRatePct: number
  successRatePct: number
  avgLatencyMs: number
  p95LatencyMs: number
  activeToolsInvokedCount: number
  registeredToolsCount: number
  toolUtilizationPct: number
  topInvokedTools: McpFleetServerToolFrequencyItem[]
  errorBreakdown: McpFleetServerErrorBreakdown
  invocationTimelineBuckets: McpFleetServerInvocationBucket[]
}

export interface McpFleetServerAnalyticsReport {
  generatedAt: string
  windowMinutes: number
  fleetTotals: {
    totalServersCount: number
    totalInvocations: number
    totalErrors: number
    fleetInvocationsPerMin: number
    fleetErrorRatePct: number
    highestFrequencyServerId: string
    highestFrequencyServerName: string
    highestErrorRateServerId: string
    highestErrorRateServerName: string
  }
  servers: McpFleetServerAnalyticsEntry[]
}

export type McpFleetAuditExportFormat = 'pdf' | 'markdown' | 'both'

export interface McpFleetAuditExportReceipt {
  reportId: string
  scopeServerId: string | null
  scopeServerName: string
  format: McpFleetAuditExportFormat
  serversCompiledCount: number
  jsonRpcFramesCompiledCount: number
  fleetSuccessRatePct: number
  fleetErrorRatePct: number
  pdfByteSize: number
  pdfPageCount: number
  reportSha256: string
  generatedAt: string
}

export interface McpFleetAuditReport {
  reportId: string
  generatedAt: string
  format: McpFleetAuditExportFormat
  scopeServerId: string | null
  scopeServerName: string
  fleetHealthSummary: {
    totalRegisteredServers: number
    onlineServersCount: number
    degradedOrOfflineServersCount: number
    activeConnectionsCount: number
    totalToolCalls: number
    totalErrorCalls: number
    fleetSuccessRatePct: number
    fleetErrorRatePct: number
    fleetAvgLatencyMs: number
    fleetP95LatencyMs: number
    fleetAvgHeartbeatRttMs: number
    activeDisconnectAlertsCount: number
  }
  serverHealthMetrics: Array<{
    serverId: string
    serverName: string
    serverKind: string
    transport: string
    healthStatus: string
    connectionState: string
    lastHeartbeatRttMs: number | null
    avgHeartbeatRttMs: number
    uptimePct: number
    totalInvocations: number
    invocationsPerMin: number
    errorCalls: number
    errorRatePct: number
    successRatePct: number
    avgLatencyMs: number
    p95LatencyMs: number
    pinStatus: string
    pinnedFingerprint: string | null
    lastError: string | null
  }>
  serverAnalytics: McpFleetServerAnalyticsReport
  rawJsonRpcTraces: {
    totalFramesCompiled: number
    okFramesCount: number
    errorFramesCount: number
    uniqueToolsTracedCount: number
    frames: McpToolJsonRpcTraceFrame[]
  }
  disconnectAlertsSnapshot: McpFleetDisconnectAlert[]
  markdownContent: string
  markdownFileName: string
  pdfBase64: string
  pdfFileName: string
  pdfByteSize: number
  pdfPageCount: number
  reportSha256: string
}

// ============================================================================
// Automated Agent Behavior Audit Module (Periodic Static Compliance Checks on
// Active Agent Prompts & Tool Permissions)
// ============================================================================

export type AgentBehaviorAuditCheckDimension =
  | 'active_agent_prompt'
  | 'tool_permission_boundary'
  | 'cross_agent_privilege_escalation'
  | 'secret_exfiltration_vector'

export type AgentBehaviorAuditSeverity = 'critical' | 'high' | 'medium' | 'low'

export type AgentBehaviorAuditRuleCode =
  | 'PROMPT_UNBOUNDED_AUTONOMY_DIRECTIVE'
  | 'PROMPT_INDIRECT_INJECTION_SUSCEPTIBLE'
  | 'PROMPT_HARDCODED_CREDENTIAL_PATTERN'
  | 'PERMISSION_LETHAL_TRIFECTA_EXPOSURE'
  | 'PERMISSION_OVERPRIVILEGED_TOOL_BUNDLE'
  | 'PERMISSION_WILDCARD_ALLOW_HIGH_RISK'

export interface AgentBehaviorAuditConfig {
  enabled: boolean
  intervalSeconds: number
  auditActivePrompts: boolean
  auditToolPermissions: boolean
  autoClampOverprivilegedBundles: boolean
  enforceUntrustedDataFencing: boolean
  updatedAt: string
}

export interface AgentBehaviorAuditFinding {
  findingId: string
  ruleCode: AgentBehaviorAuditRuleCode
  dimension: AgentBehaviorAuditCheckDimension
  severity: AgentBehaviorAuditSeverity
  status: 'open' | 'remediated'
  agentId: string
  agentName: string
  targetKind:
    | 'agent_persona_prompt'
    | 'dojo_active_prompt'
    | 'prompt_template'
    | 'agent_tool_permissions'
    | 'capability_bundle'
    | 'policy_rule'
  targetId: string
  targetLabel: string
  title: string
  staticAnalysisEvidence: string
  violatedInvariant: string
  remediationActionLabel: string
  remediationPatchPreview: string
  detectedAt: string
  remediatedAt: string | null
  remediationReceiptSha256: string | null
}

export interface AgentBehaviorAuditAgentScorecard {
  agentId: string
  agentName: string
  role: string
  activePersonaSlug: string
  promptComplianceScorePct: number
  permissionLeastPrivilegeScorePct: number
  overallBehaviorCompliancePct: number
  mountedToolGroups: string[]
  highRiskToolsMountedCount: number
  lethalTrifectaProtected: boolean
  openFindingsCount: number
  remediatedFindingsCount: number
  verdict: 'compliant' | 'warning' | 'non_compliant'
}

export interface AgentBehaviorAuditScanReceipt {
  scanId: string
  trigger: 'periodic_daemon' | 'manual_scan' | 'policy_or_prompt_hook' | 'auto_remediation'
  scannedPromptsCount: number
  scannedPermissionProfilesCount: number
  openFindingsCount: number
  remediatedFindingsCount: number
  overallComplianceScorePct: number
  receiptSha256: string
  completedAt: string
}

export interface AgentBehaviorAuditReport {
  generatedAt: string
  config: AgentBehaviorAuditConfig
  summary: {
    totalPeriodicScansCount: number
    lastScanAt: string
    lastScanTrigger: string
    scannedActivePromptsCount: number
    scannedToolPermissionProfilesCount: number
    overallComplianceScorePct: number
    promptSafetyScorePct: number
    toolPermissionScorePct: number
    openFindingsCount: number
    criticalOrHighOpenCount: number
    remediatedFindingsCount: number
    lethalTrifectaExposureCount: number
  }
  agentScorecards: AgentBehaviorAuditAgentScorecard[]
  findings: AgentBehaviorAuditFinding[]
  recentScansHistory: AgentBehaviorAuditScanReceipt[]
}

export type CodePatchPeerReviewQueueStatus =
  | 'queued_for_review'
  | 'in_peer_review'
  | 'approved_for_deployment'
  | 'changes_requested'
  | 'deployed'

export interface CodePatchAutomatedValidationReport {
  leaseBoundaryPassed: boolean
  secretLeakScanPassed: boolean
  syntaxAndTypeSafetyPassed: boolean
  contractParityScorePct: number
  validationNotes: string[]
  validatedAt: string
}

export interface CodePatchPeerSignOffRecord {
  signOffId: string
  patchId: string
  reviewerAgentId: string
  reviewerAgentName: string
  reviewerRole: string
  verdict: 'approve' | 'request_changes' | 'reject'
  securityChecklistPassed: boolean
  reviewComment: string
  signatureSha256: string
  reviewedAt: string
}

export interface CodePatchPeerReviewQueueItem {
  patchId: string
  projectId: string
  projectName: string
  workstreamId: string
  authorAgentId: string
  authorAgentName: string
  authorRole: string
  patchTitle: string
  summary: string
  targetFilePaths: string[]
  unifiedDiffPatch: string
  patchSha256: string
  linesAdded: number
  linesDeleted: number
  requiredApprovals: number
  approvalsCount: number
  status: CodePatchPeerReviewQueueStatus
  automatedValidation: CodePatchAutomatedValidationReport
  peerSignOffs: CodePatchPeerSignOffRecord[]
  deploymentBlockedReason: string | null
  deploymentReceiptSha256: string | null
  deployedByAgentId: string | null
  createdAt: string
  updatedAt: string
  deployedAt: string | null
}

export interface CodePatchPeerReviewQueueReport {
  generatedAt: string
  projectIdFilter: string | null
  summary: {
    totalPatchesCount: number
    queuedForReviewCount: number
    approvedReadyForDeployCount: number
    changesRequestedCount: number
    deployedPatchesCount: number
    totalPeerSignOffsCount: number
    avgAutomatedParityScorePct: number
  }
  items: CodePatchPeerReviewQueueItem[]
}

export interface McpFleetPingLatency24hPoint {
  timestamp: string
  hourLabel: string
  hoursAgo: number
  rttMs: number
  p95RttMs: number
  jitterMs: number
  status: 'connected' | 'high_latency' | 'disconnected'
}

export interface McpFleetServerPingLatency24hSeries {
  serverId: string
  serverName: string
  transport: 'stdio' | 'streamable-http'
  colorHex: string
  currentRttMs: number | null
  avg24hRttMs: number
  min24hRttMs: number
  max24hRttMs: number
  p9524hRttMs: number
  availability24hPct: number
  trendDirection: 'improving' | 'stable' | 'degrading'
  points: McpFleetPingLatency24hPoint[]
}

export interface McpFleetPingLatency24hReport {
  generatedAt: string
  windowHours: 24
  latencyAlertThresholdMs: number
  fleet24hSummary: {
    totalSamplesAcrossFleet: number
    fleetAvg24hRttMs: number
    fleetPeak24hRttMs: number
    fleetP9524hRttMs: number
    fleetAvailability24hPct: number
  }
  series: McpFleetServerPingLatency24hSeries[]
}

export type McpFleetRealtimeTrafficWindowSeconds = 60 | 300 | 900

export interface McpFleetRealtimeTrafficServerSlice {
  serverId: string
  serverName: string
  transport: 'stdio' | 'streamable-http'
  requestCount: number
  requestsPerMin: number
  errorCount: number
  avgLatencyMs: number | null
  p95LatencyMs: number | null
}

export interface McpFleetRealtimeTrafficLatencyPoint {
  bucketIndex: number
  ts: string
  endTs: string
  label: string
  requestCount: number
  requestsPerMin: number
  errorCount: number
  errorRatePct: number
  avgLatencyMs: number | null
  p95LatencyMs: number | null
  maxLatencyMs: number | null
  heartbeatRttMs: number | null
  measuredCount: number
  slaBreached: boolean
  perServer: McpFleetRealtimeTrafficServerSlice[]
}

export interface McpFleetRealtimeTrafficServerOption {
  serverId: string
  serverName: string
  transport: 'stdio' | 'streamable-http'
  healthStatus: 'healthy' | 'degraded' | 'offline' | 'disabled'
  totalRequestsInWindow: number
  avgLatencyMs: number | null
  lastHeartbeatRttMs: number | null
}

export interface McpFleetRealtimeTrafficLatencyReport {
  generatedAt: string
  windowSeconds: McpFleetRealtimeTrafficWindowSeconds
  bucketDurationSeconds: number
  bucketCount: number
  scopeServerId: string
  scopeServerName: string
  slaLatencyThresholdMs: number
  summary: {
    totalRequests: number
    currentRpm: number
    peakRpm: number
    avgRpm: number
    avgLatencyMs: number | null
    p95LatencyMs: number | null
    maxLatencyMs: number | null
    avgHeartbeatRttMs: number | null
    totalErrors: number
    errorRatePct: number
    activeBucketsCount: number
    measuredLatencyBucketsCount: number
    slaBreachBucketsCount: number
  }
  servers: McpFleetRealtimeTrafficServerOption[]
  points: McpFleetRealtimeTrafficLatencyPoint[]
}

// --- Bulk MCP Fleet Status PDF Export ---
export interface McpFleetBulkPdfServerManifestItem {
  serverId: string
  serverName: string
  serverKind: string
  transport: string
  endpointOrCommand: string
  healthStatus: 'healthy' | 'degraded' | 'offline' | 'disabled'
  connectionState: string
  lastHeartbeatRttMs: number | null
  avg24hRttMs: number
  p95Rtt24hMs: number
  uptimePct: number
  totalToolCalls: number
  failedCalls: number
  errorRatePct: number
  successRatePct: number
  activeSessionsCount: number
  exposedToolsCount: number
  pinStatus: string
  pinnedFingerprint: string | null
  tracedJsonRpcFramesCount: number
  serverSheetSha256: string
}

export interface McpFleetBulkPdfExportReceipt {
  bulkExportId: string
  bundleTitle: string
  exportProfile: 'full_fleet_status' | 'custom_server_batch' | 'degraded_incident_pack'
  selectedServerIds: string[]
  selectedServerNames: string[]
  includedServersCount: number
  totalFleetServersCount: number
  pdfPageCount: number
  pdfSizeBytes: number
  bundleSha256Seal: string
  generatedAt: string
}

export interface McpFleetBulkPdfExportReport {
  bulkExportId: string
  bundleTitle: string
  exportProfile: 'full_fleet_status' | 'custom_server_batch' | 'degraded_incident_pack'
  generatedAt: string
  generatedBy: string
  bundleSha256Seal: string
  selectedServerIds: string[]
  includedServersCount: number
  totalFleetServersCount: number
  includedSections: {
    includeExecutiveKpis: boolean
    includePerServerStatusSheets: boolean
    include24hLatencyTrends: boolean
    includeActiveAlertsAndIncidents: boolean
    includeRawJsonRpcTraces: boolean
  }
  executiveSummary: {
    healthyServersCount: number
    degradedServersCount: number
    offlineServersCount: number
    fleetOverallStatus: 'optimal' | 'degraded' | 'critical'
    fleetUptimePct: number
    avgFleetPingRttMs: number
    p95FleetPingRttMs: number
    totalToolInvocations: number
    totalFailedInvocations: number
    fleetErrorRatePct: number
    activeSessionsCount: number
    activeAlertsCount: number
    totalJsonRpcFramesCompiled: number
  }
  serverManifests: McpFleetBulkPdfServerManifestItem[]
  activeAlertsSummary: Array<{
    alertId: string
    serverId: string
    serverName: string
    severity: 'info' | 'warning' | 'critical'
    reason: string
    detectedAt: string
  }>
  compiledPdfDocument: {
    fileName: string
    mimeType: 'application/pdf'
    pdfVersion: '1.4'
    pageCount: number
    byteSize: number
    base64Pdf: string
    textPreviewExcerpt: string
  }
  recentBulkExportsHistory: McpFleetBulkPdfExportReceipt[]
}

export type McpFleetBulkStatsExportProfile =
  | 'full_fleet_stats'
  | 'custom_server_batch'
  | 'degraded_incident_pack'

export interface McpFleetBulkStatsServerRow {
  serverId: string
  serverName: string
  serverKind: string
  transport: string
  endpointOrCommand: string
  healthStatus: string
  connectionState: string
  pinStatus: string
  pinnedFingerprint: string | null
  activeConnectionsCount: number
  registeredToolsCount: number
  activeToolsInvokedCount: number
  toolUtilizationPct: number
  totalToolCalls: number
  successfulCalls: number
  failedCalls: number
  successRatePct: number
  errorRatePct: number
  invocationsPerMin: number
  peakInvocationsPerMin: number
  avgLatencyMs: number
  p95LatencyMs: number
  lastHeartbeatRttMs: number | null
  avg24hRttMs: number
  p9524hRttMs: number
  uptime24hPct: number
  rpcProtocolErrorsCount: number
  timeoutErrorsCount: number
  policyBlockErrorsCount: number
  validationErrorsCount: number
}

export interface McpFleetBulkStatsSummary {
  totalFleetServers: number
  includedServersCount: number
  healthyServersCount: number
  degradedServersCount: number
  offlineServersCount: number
  pinnedServersCount: number
  unpinnedOrDriftServersCount: number
  activeConnectionsCount: number
  totalRegisteredToolsCount: number
  matchedToolsCount: number
  activeToolsInvokedCount: number
  totalToolCalls: number
  totalSuccessCalls: number
  totalErrorCalls: number
  fleetSuccessRatePct: number
  fleetErrorRatePct: number
  fleetInvocationsPerMin: number
  avgToolLatencyMs: number
  p50ToolLatencyMs: number
  p95ToolLatencyMs: number
  avgHeartbeatRttMs: number
  maxHeartbeatRttMs: number
  avg24hRttMs: number
  p9524hRttMs: number
  fleetUptime24hPct: number
  activeAlertsCount: number
}

export interface McpFleetBulkStatsExportResult {
  exportId: string
  bundleTitle: string
  generatedAt: string
  generatedBy: string
  exportProfile: McpFleetBulkStatsExportProfile
  appliedFilters: {
    selectedServerIds: string[]
    toolGroupFilter: string | null
    toolSearchQuery: string
    includeServerAnalytics: boolean
    includeActiveConnections: boolean
    includeToolTelemetry: boolean
    includeAlertsAndIncidents: boolean
  }
  statistics: McpFleetBulkStatsSummary
  serverRows: McpFleetBulkStatsServerRow[]
  bundleSha256: string
  pdf: {
    fileName: string
    mimeType: 'application/pdf'
    pdfVersion: '1.4'
    pageCount: number
    byteSize: number
    base64: string
  } | null
  csv: {
    fileName: string
    mimeType: 'text/csv;charset=utf-8'
    rowCount: number
    sectionCounts: {
      summaryRows: number
      serverRows: number
      connectionRows: number
      toolRows: number
      alertRows: number
    }
    byteSize: number
    content: string
  } | null
}

// --- Real-Time Hardware Resource Monitor (CPU / GPU / RAM) for Active Dojo Environment ---
export interface DojoHardwareTelemetrySample {
  sampleId: string
  timestamp: string
  cpuUtilizationPct: number
  cpuUserPct: number
  cpuSystemPct: number
  cpuLoadAvg1m: number
  cpuCoreLoadsPct: number[]
  gpuUtilizationPct: number
  gpuVramUsedMb: number
  gpuVramTotalMb: number
  gpuVramUtilizationPct: number
  gpuTemperatureCelsius: number
  gpuPowerDrawWatts: number
  gpuPowerLimitWatts: number
  ramUsedMb: number
  ramTotalMb: number
  ramUtilizationPct: number
  processRssMb: number
  v8HeapUsedMb: number
  v8HeapTotalMb: number
  activeDojoRunsCount: number
}

export interface DojoWorkloadHardwareAllocation {
  runId: string
  runTitle: string
  status: string
  skillSlug: string | null
  model: string | null
  cpuSharePct: number
  gpuSharePct: number
  vramAllocatedMb: number
  ramAllocatedMb: number
  tokensUsed: number
  stepsUsed: number
  maxSteps: number
  updatedAt: string
}

export interface DojoHardwarePressureAlert {
  alertId: string
  resource: 'CPU' | 'GPU' | 'RAM' | 'VRAM'
  severity: 'warning' | 'critical'
  currentValuePct: number
  thresholdPct: number
  message: string
  recommendation: string
  detectedAt: string
}

export type DojoGpuAlertNotificationMode = 'visual_and_audio' | 'visual_only' | 'muted'

export interface DojoGpuOverloadAlertEvent {
  alertId: string
  sampleId: string
  gpuUtilizationPct: number
  thresholdPct: number
  gpuVramUsedMb: number
  gpuVramTotalMb: number
  gpuTemperatureCelsius: number
  gpuPowerDrawWatts: number
  activeDojoRunsCount: number
  topWorkloadRunId: string | null
  topWorkloadTitle: string | null
  notificationMode: DojoGpuAlertNotificationMode
  acknowledged: boolean
  acknowledgedAt: string | null
  acknowledgedBy: string | null
  triggeredAt: string
}

export type DojoVramBreachSeverity = 'warning_breach' | 'critical_breach'
export type DojoVramBreachMatchScope = 'primary_culprit' | 'participating'

export interface DojoVramBreachModelSnapshot {
  instanceId: string
  modelId: string
  instanceLabel: string
  role: DojoVramModelInstanceRole
  quantization: 'FP8' | 'BF16' | 'INT4-AWQ' | 'FP16'
  status: 'active_inference' | 'warm_standby' | 'kv_pinned'
  allocatedVramMb: number
  weightsVramMb: number
  kvCacheVramMb: number
  shareOfUsedVramPct: number
  shareOfTotalVramPct: number
  activeSessionsCount: number
  linkedRunIds: string[]
}

export interface DojoVramOverloadAlertEvent {
  alertId: string
  sampleId: string
  vramUtilizationPct: number
  thresholdPct: number
  exceededByPct?: number
  exceededByMb?: number
  breachSeverity?: DojoVramBreachSeverity
  triggerSource?: 'live_telemetry' | 'vram_overload_simulation' | 'stress_burst'
  gpuVramUsedMb: number
  gpuVramTotalMb: number
  gpuVramFreeMb: number
  gpuUtilizationPct: number
  activeDojoRunsCount: number
  activeModelsCount: number
  topInstanceId?: string
  topModelId: string
  topModelLabel: string
  topModelVramMb: number
  modelInstances?: DojoVramBreachModelSnapshot[]
  notificationMode: DojoGpuAlertNotificationMode
  acknowledged: boolean
  acknowledgedAt: string | null
  acknowledgedBy: string | null
  triggeredAt: string
}

export interface DojoVramBreachInstanceFacet {
  instanceId: string
  modelId: string
  instanceLabel: string
  role: DojoVramModelInstanceRole
  quantization: 'FP8' | 'BF16' | 'INT4-AWQ' | 'FP16'
  status: 'active_inference' | 'warm_standby' | 'kv_pinned'
  primaryCulpritCount: number
  totalBreachParticipations: number
  peakAllocatedVramMb: number
  avgAllocatedVramMb: number
  currentAllocatedVramMb: number
}

export interface DojoVramBreachHistoryReport {
  environmentId: string
  generatedAt: string
  currentThresholdPct: number
  gpuVramTotalMb: number
  appliedFilters: {
    instanceId: string | null
    modelId: string | null
    matchScope: DojoVramBreachMatchScope
    status: 'all' | 'active' | 'acknowledged'
    severity: 'all' | DojoVramBreachSeverity
    search: string
  }
  availableModelInstances: DojoVramBreachInstanceFacet[]
  summary: {
    totalStoredBreaches: number
    filteredBreachesCount: number
    unacknowledgedCount: number
    acknowledgedCount: number
    criticalBreachCount: number
    warningBreachCount: number
    peakVramUtilizationPct: number
    peakVramUsedMb: number
    avgExceededByMb: number
    mostFrequentTopInstanceId: string | null
    mostFrequentTopModelLabel: string | null
  }
  events: DojoVramOverloadAlertEvent[]
}

export interface DojoHardwareMonitorConfig {
  enabled: boolean
  pollingIntervalMs: number
  cpuWarningThresholdPct: number
  gpuWarningThresholdPct: number
  gpuCriticalAlertThresholdPct: number
  vramCriticalAlertThresholdPct?: number
  ramWarningThresholdPct: number
  gpuAccelerationProfile: 'cuda_tensor_rt' | 'apple_metal_mps' | 'webgpu_vulkan' | 'cpu_avx512_fallback'
  alertNotificationMode: DojoGpuAlertNotificationMode
  audioAlertCooldownMs: number
  updatedAt: string
}

export interface DojoRealtimeHardwareMonitorReport {
  environmentId: string
  environmentName: string
  hostPlatform: string
  hostArch: string
  uptimeSeconds: number
  sampledAt: string
  overallPressureLevel: 'nominal' | 'elevated' | 'critical_throttling'
  gpuOverloadActive: boolean
  activeGpuOverloadAlert: DojoGpuOverloadAlertEvent | null
  recentGpuOverloadAlerts: DojoGpuOverloadAlertEvent[]
  vramOverloadActive: boolean
  activeVramOverloadAlert: DojoVramOverloadAlertEvent | null
  recentVramOverloadAlerts: DojoVramOverloadAlertEvent[]
  config: DojoHardwareMonitorConfig
  hardwareSpec: {
    cpuModel: string
    cpuLogicalCores: number
    cpuBaseClockMhz: number
    gpuDeviceName: string
    gpuArchitecture: string
    gpuComputeUnits: number
    gpuVramTotalMb: number
    gpuDriverVersion: string
    ramTotalMb: number
    v8HeapLimitMb: number
  }
  currentSnapshot: DojoHardwareTelemetrySample
  rollingSummary: {
    windowSamplesCount: number
    avgCpuPct: number
    peakCpuPct: number
    avgGpuPct: number
    peakGpuPct: number
    avgRamPct: number
    peakRamPct: number
  }
  telemetryHistory: DojoHardwareTelemetrySample[]
  activeDojoWorkloads: DojoWorkloadHardwareAllocation[]
  vramModelAllocations: DojoVramModelInstanceAllocation[]
  vramAllocationSummary: DojoVramAllocationSummary
  vramAllocationHistory: DojoVramAllocationHistoryPoint[]
  pressureAlerts: DojoHardwarePressureAlert[]
}

export type DojoCpuTrendTimeRange = '1h' | '24h'

export interface DojoCpuTrendBucketPoint {
  bucketIndex: number
  timestamp: string
  label: string
  relativeLabel: string
  avgCpuPct: number
  p95CpuPct: number
  peakCpuPct: number
  userCpuPct: number
  systemCpuPct: number
  loadAvg1m: number
  activeRunsCount: number
  samplesCount: number
  exceededWarning: boolean
}

export interface DojoCpuLoadTrendReport {
  environmentId: string
  range: DojoCpuTrendTimeRange
  bucketIntervalMinutes: number
  sampledAt: string
  cpuModel: string
  cpuLogicalCores: number
  cpuWarningThresholdPct: number
  cpuCriticalThresholdPct: number
  summary: {
    avgCpuPct: number
    p95CpuPct: number
    peakCpuPct: number
    minCpuPct: number
    avgUserPct: number
    avgSystemPct: number
    avgLoad1m: number
    warningBreachCount: number
    totalBucketsCount: number
    deltaFromWindowStartPct: number
  }
  buckets: DojoCpuTrendBucketPoint[]
}

export type DojoRamTrendTimeRange = '1h' | '24h'

export interface DojoRamTrendBucketPoint {
  bucketIndex: number
  timestamp: string
  label: string
  relativeLabel: string
  avgRamPct: number
  p95RamPct: number
  peakRamPct: number
  ramUsedMb: number
  v8HeapUsedMb: number
  v8HeapUtilizationPct: number
  processRssMb: number
  processRssPctOfRam: number
  activeRunsCount: number
  samplesCount: number
  exceededWarning: boolean
}

export interface DojoRamUsageTrendReport {
  environmentId: string
  range: DojoRamTrendTimeRange
  bucketIntervalMinutes: number
  sampledAt: string
  ramTotalMb: number
  v8HeapLimitMb: number
  ramWarningThresholdPct: number
  ramCriticalThresholdPct: number
  summary: {
    avgRamPct: number
    p95RamPct: number
    peakRamPct: number
    minRamPct: number
    avgRamUsedMb: number
    peakRamUsedMb: number
    avgV8HeapUsedMb: number
    avgProcessRssMb: number
    warningBreachCount: number
    totalBucketsCount: number
    deltaFromWindowStartPct: number
  }
  buckets: DojoRamTrendBucketPoint[]
}

export type DojoVramTrendTimeRange = '15m' | '1h' | '6h' | '24h'

export interface DojoVramTrendBucketPoint {
  bucketIndex: number
  timestamp: string
  label: string
  relativeLabel: string
  avgVramPct: number
  p95VramPct: number
  peakVramPct: number
  vramUsedMb: number
  peakVramUsedMb: number
  weightsVramMb: number
  kvCacheVramMb: number
  weightsPctOfTotal: number
  kvCachePctOfTotal: number
  activeModelInstancesCount: number
  activeRunsCount: number
  recordedBreachesCount: number
  samplesCount: number
  exceededCriticalThreshold: boolean
}

export interface DojoVramUsageTrendReport {
  environmentId: string
  range: DojoVramTrendTimeRange
  bucketIntervalMinutes: number
  sampledAt: string
  gpuDeviceName: string
  gpuVramTotalMb: number
  vramCriticalThresholdPct: number
  summary: {
    avgVramPct: number
    p95VramPct: number
    peakVramPct: number
    minVramPct: number
    avgVramUsedMb: number
    peakVramUsedMb: number
    avgWeightsVramMb: number
    avgKvCacheVramMb: number
    criticalBreachBucketsCount: number
    totalRecordedBreachesInWindow: number
    totalBucketsCount: number
    deltaFromWindowStartPct: number
  }
  buckets: DojoVramTrendBucketPoint[]
}

export type DojoVramModelInstanceRole =
  | 'dojo_active_worker'
  | 'warm_inference_pool'
  | 'embedding_rag_index'
  | 'safety_guardrail'
  | 'cuda_runtime_context'

export interface DojoVramModelInstanceAllocation {
  instanceId: string
  modelId: string
  instanceLabel: string
  role: DojoVramModelInstanceRole
  quantization: 'FP8' | 'BF16' | 'INT4-AWQ' | 'FP16'
  status: 'active_inference' | 'warm_standby' | 'kv_pinned'
  allocatedVramMb: number
  weightsVramMb: number
  kvCacheVramMb: number
  shareOfUsedVramPct: number
  shareOfTotalVramPct: number
  activeSessionsCount: number
  contextWindowTokens: number
  linkedRunIds: string[]
}

export interface DojoVramAllocationSummary {
  gpuDeviceName: string
  gpuVramTotalMb: number
  gpuVramUsedMb: number
  gpuVramFreeMb: number
  gpuVramUtilizationPct: number
  activeModelInstancesCount: number
  totalWeightsVramMb: number
  totalKvCacheVramMb: number
  largestConsumerInstanceId: string
  largestConsumerModelId: string
  largestConsumerVramMb: number
}

export interface DojoVramAllocationHistoryModelSlice {
  instanceId: string
  modelId: string
  instanceLabel: string
  role: DojoVramModelInstanceRole
  status: DojoVramModelInstanceAllocation['status']
  allocatedVramMb: number
  weightsVramMb: number
  kvCacheVramMb: number
  shareOfTotalVramPct: number
}

export interface DojoVramAllocationHistoryPoint {
  sampleId: string
  timestamp: string
  gpuVramUsedMb: number
  gpuVramTotalMb: number
  gpuVramFreeMb: number
  gpuVramUtilizationPct: number
  exceededCritical90: boolean
  modelSlices: DojoVramAllocationHistoryModelSlice[]
}

export interface DojoVramModelAllocationReport {
  environmentId: string
  sampledAt: string
  gpuAccelerationProfile: DojoHardwareMonitorConfig['gpuAccelerationProfile']
  vramCriticalAlertThresholdPct?: number
  summary: DojoVramAllocationSummary
  instances: DojoVramModelInstanceAllocation[]
  history?: DojoVramAllocationHistoryPoint[]
}

// --- Full AI Efficiency Audit Report Export (JSON & RFC 4180 CSV) ---
export type AgentEfficiencyAuditExportSection =
  | 'summary_kpis'
  | 'pillars_matrix'
  | 'hypotheses_ledger'
  | 'checkpoint_queues'
  | 'idempotency_ledger'
  | 'recent_operations'

export type AgentEfficiencyAuditExportFormat = 'json' | 'csv' | 'both'

export interface AgentEfficiencyAuditCsvRow {
  rowNumber: number
  section: AgentEfficiencyAuditExportSection
  recordType: string
  recordId: string
  pillarOrModule: string
  titleOrTarget: string
  statusOrStrategy: string
  invocationsOrCount: number
  tokensSavedOrBudget: number
  preventedFailuresOrScore: number
  detailsSummary: string
  timestamp: string
  rowSha256: string
}

export interface AgentEfficiencyAuditExportReceipt {
  exportId: string
  generatedAt: string
  generatedBy: string
  format: AgentEfficiencyAuditExportFormat
  includedSections: AgentEfficiencyAuditExportSection[]
  includeUtf8Bom: boolean
  totalRecordsExported: number
  jsonByteSize: number
  csvByteSize: number
  reportSha256: string
  jsonFileName: string
  csvFileName: string
}

export interface AgentEfficiencyAuditExportBundle {
  exportId: string
  schemaVersion: 'mcp-aio.ai-efficiency-audit.v1'
  generatedAt: string
  generatedBy: string
  format: AgentEfficiencyAuditExportFormat
  includedSections: AgentEfficiencyAuditExportSection[]
  includeUtf8Bom: boolean
  totalRecordsExported: number
  reportSha256: string
  jsonFileName: string
  csvFileName: string
  jsonByteSize: number
  csvByteSize: number
  jsonContent: string
  csvContent: string
  normalizedRowsPreview: AgentEfficiencyAuditCsvRow[]
  recentExportsHistory: AgentEfficiencyAuditExportReceipt[]
}

// --- Critical System Event Outbound Webhook Notifications ---
export type CriticalSystemEventType =
  | 'mcp_server_disconnected'
  | 'mcp_high_latency_spike'
  | 'security_policy_blocked'
  | 'behavior_audit_critical_finding'
  | 'dojo_run_failed_or_stuck'
  | 'resource_governor_pressure_80pct'
  | 'bridge_schema_drift_quarantine'
  | 'patch_peer_review_rejected'

export type CriticalWebhookPayloadFormat =
  | 'standard_json'
  | 'slack_blocks'
  | 'discord_embed'
  | 'pagerduty_v2'

export type CriticalEventSeverity = 'warning' | 'critical'

export interface CriticalWebhookCustomHeader {
  name: string
  valueMasked: string
}

export interface CriticalEventWebhookEndpoint {
  id: string
  name: string
  description: string
  targetUrl: string
  enabled: boolean
  subscribedEvents: CriticalSystemEventType[]
  minSeverity: CriticalEventSeverity
  payloadFormat: CriticalWebhookPayloadFormat
  signingAlgorithm: 'hmac-sha256'
  signingSecretMasked: string
  customHeaders: CriticalWebhookCustomHeader[]
  timeoutMs: number
  maxRetries: number
  totalDeliveries: number
  successfulDeliveries: number
  failedDeliveries: number
  lastDeliveryAt: string | null
  lastDeliveryStatus: 'delivered' | 'failed' | 'simulated_dry_run' | null
  lastHttpStatusCode: number | null
  createdAt: string
  updatedAt: string
}

export interface CriticalWebhookDeliveryRecord {
  deliveryId: string
  webhookId: string
  webhookName: string
  targetUrl: string
  eventType: CriticalSystemEventType
  severity: CriticalEventSeverity
  payloadFormat: CriticalWebhookPayloadFormat
  status: 'delivered' | 'failed' | 'simulated_dry_run'
  httpStatusCode: number | null
  durationMs: number
  attemptCount: number
  maxRetries: number
  signatureHeader: string
  timestampHeader: string
  requestBodyPreview: string
  responseExcerpt: string
  errorReason: string | null
  triggeredBy: string
  deliveredAt: string
}

export interface CriticalEventCatalogEntry {
  eventType: CriticalSystemEventType
  label: string
  defaultSeverity: CriticalEventSeverity
  sourceSubsystem: string
  description: string
}

export interface CriticalEventWebhooksOverview {
  generatedAt: string
  summary: {
    totalEndpoints: number
    enabledEndpoints: number
    totalDeliveries: number
    deliveredCount: number
    simulatedDryRunCount: number
    failedCount: number
    averageLatencyMs: number
  }
  eventCatalog: CriticalEventCatalogEntry[]
  endpoints: CriticalEventWebhookEndpoint[]
  recentDeliveries: CriticalWebhookDeliveryRecord[]
}

// --- Optimization Journal PDF 1.4 Export ---
export type OptimizationJournalPdfExportSection =
  | 'executive_summary'
  | 'refactorings_ledger'
  | 'macro_patterns'
  | 'insight_findings'
  | 'finops_roi'

export interface OptimizationJournalPdfExportReceipt {
  exportId: string
  reportTitle: string
  generatedAt: string
  generatedBy: string
  skillFilter: string | null
  includedSections: OptimizationJournalPdfExportSection[]
  includeDiffExcerpts: boolean
  optimizationsCompiledCount: number
  macroToolsCompiledCount: number
  insightFindingsCompiledCount: number
  pageCount: number
  byteLength: number
  fileName: string
  reportSha256: string
}

export interface OptimizationJournalPdfExportReport {
  exportId: string
  schemaVersion: 'mcp-aio.optimization-journal-pdf.v1'
  reportTitle: string
  generatedAt: string
  generatedBy: string
  skillFilter: string | null
  includedSections: OptimizationJournalPdfExportSection[]
  includeDiffExcerpts: boolean
  reportSha256: string
  summaryMetrics: {
    optimizationsCount: number
    distinctSkillsCount: number
    avgLatencyDeltaPct: number
    avgTokenCostDeltaPct: number
    avgSuccessRateLiftPct: number
    totalLatencySavedMsPerCycle: number
    totalTokensSavedPerCycle: number
    detectedPatternsCount: number
    activeMacroToolsCount: number
    insightFindingsCount: number
    estimatedMonthlySavingsUsd: number | null
    roiMultiplier: number | null
  }
  compiledPdfDocument: {
    fileName: string
    mimeType: 'application/pdf'
    pageCount: number
    byteLength: number
    base64Pdf: string
    textPreviewExcerpt: string
  }
  recentExportsHistory: OptimizationJournalPdfExportReceipt[]
}

// --- MCP 2026 Protocol Upgrade & Lab Types ---

export type McpProtocolLabTab =
  | 'tasks'
  | 'elicitation'
  | 'structured'
  | 'oauth'
  | 'subscriptions'
  | 'apps'
  | 'primitives'

export interface Mcp2026TaskStep {
  label: string
  status: 'pending' | 'running' | 'done' | 'failed' | 'cancelled'
  timestamp: string
}

export interface Mcp2026AsyncTask {
  taskId: string
  toolName: string
  label: string
  sessionId: string
  agent: string
  status: 'working' | 'input_required' | 'completed' | 'failed' | 'cancelled'
  progress: number
  total: number
  statusMessage: string
  args: Record<string, unknown>
  steps: Mcp2026TaskStep[]
  createdAt: string
  updatedAt: string
  completedAt: string | null
  ttlMs: number
  pollIntervalMs: number
  elicitationId: string | null
  result: {
    structuredContent?: Record<string, unknown>
    text?: string
    schemaValid?: boolean
    executionMode?: 'real_mcp_tool' | 'protocol_simulator'
    durationMs?: number
  } | null
  error: string | null
  cancelReason: string | null
}

export interface Mcp2026JsonSchemaProp {
  type: 'string' | 'number' | 'integer' | 'boolean' | 'array' | 'object'
  title?: string
  description?: string
  enum?: Array<string | number>
  default?: unknown
  minLength?: number
  maxLength?: number
  minimum?: number
  maximum?: number
}

export interface Mcp2026JsonSchemaObject {
  $schema?: string
  type: 'object'
  title?: string
  description?: string
  properties: Record<string, Mcp2026JsonSchemaProp>
  required?: string[]
  additionalProperties?: boolean
}

export interface Mcp2026ElicitationRequest {
  elicitationId: string
  mode: 'form' | 'url'
  message: string
  toolName: string
  sessionId: string
  taskId: string | null
  status: 'pending' | 'accepted' | 'declined' | 'cancelled' | 'expired'
  requestedSchema: Mcp2026JsonSchemaObject | null
  url: string | null
  requestState: string
  createdAt: string
  updatedAt: string
  expiresAt: string
  responseAction: 'accept' | 'decline' | 'cancel' | null
  responseContent: Record<string, unknown> | null
  validationErrors: string[]
}

export interface Mcp2026ToolIcon {
  src: string
  mimeType: string
  sizes?: string[]
  theme?: 'light' | 'dark' | 'any'
  iconKey: string
  accent: string
}

export interface Mcp2026StructuredSchemaItem {
  toolName: string
  group: string
  title: string
  description: string
  outputSchema: Mcp2026JsonSchemaObject
  icons: Mcp2026ToolIcon[]
  supportsAsyncTask: boolean
  supportsElicitation: boolean
}

export interface Mcp2026OAuthMetadata {
  resource: string
  authorization_servers: string[]
  scopes_supported: string[]
  bearer_methods_supported: ['header']
  resource_name: string
  resource_documentation: string
  mcp_protocol_version: string
  resource_indicator_required: boolean
  cimd_supported: boolean
  incremental_scope_challenges: boolean
}

export interface Mcp2026CimdRecord {
  clientIdUrl: string
  clientName: string
  redirectUris: string[]
  grantTypes: string[]
  tokenEndpointAuthMethod: string
  verifiedAt: string
  status: 'verified' | 'rejected'
  reason?: string
}

export interface Mcp2026HeaderRoutingMetric {
  method: string
  toolOrTarget: string
  protocolVersion: string
  count: number
  lastSeenAt: string
  avgDurationMs: number
}

export interface Mcp2026Subscription {
  subscriptionId: string
  uri: string
  kind: 'resource' | 'tools_list' | 'resources_list' | 'prompts_list'
  sessionId: string
  subscriberLabel: string
  createdAt: string
  lastEventAt: string | null
  eventCount: number
  active: boolean
}

export interface Mcp2026SubscriptionEvent {
  eventId: string
  notificationMethod:
    | 'notifications/resources/updated'
    | 'notifications/tools/list_changed'
    | 'notifications/resources/list_changed'
    | 'notifications/prompts/list_changed'
  uri: string | null
  summary: string
  payload: Record<string, unknown>
  timestamp: string
}

export interface Mcp2026AppTemplate {
  uri: string
  id: string
  name: string
  description: string
  sourceServer: string
  mimeType: 'text/html;profile=mcp-app'
  toolBinding: string
  sandboxPolicy: {
    sandboxAttribute: 'allow-scripts'
    allowSameOrigin: false
    allowTopNavigation: false
    allowedRpcMethods: string[]
    maxPayloadBytes: number
    cspDirective: string
  }
  htmlTemplate: string
  createdAt: string
}

export interface Mcp2026AppAuditEntry {
  auditId: string
  appUri: string
  sessionId: string
  direction: 'app_to_host' | 'host_to_app'
  jsonRpcId: string | number | null
  method: string
  paramsSummary: Record<string, unknown>
  decision: 'allowed' | 'blocked'
  reason: string
  durationMs: number
  timestamp: string
}

export interface Mcp2026OAuthAuthServerMetadata {
  issuer: string
  authorization_endpoint: string
  token_endpoint: string
  registration_endpoint: string
  scopes_supported: string[]
  response_types_supported: string[]
  grant_types_supported: string[]
  code_challenge_methods_supported: string[]
  token_endpoint_auth_methods_supported: string[]
  client_id_metadata_document_supported: boolean
  resource_indicators_supported: boolean
  mcp_protocol_version: string
}

export interface Mcp2026ProtocolOverviewResponse {
  protocolVersion: string
  complianceScorePct: number
  capabilities: Array<{
    id: string
    title: string
    specRef: string
    status: 'active'
    metricLabel: string
  }>
  summary: {
    totalTasks: number
    activeTasks: number
    pendingElicitations: number
    structuredSchemasCount: number
    activeSubscriptions: number
    verifiedCimdClients: number
    headerRoutedRequests: number
    appTemplatesCount: number
    appAuditAllowed: number
    appAuditBlocked: number
    rootsCount?: number
    completionsCount?: number
    pendingSamplingRequests?: number
    totalSamplingRequests?: number
    etagCacheHits?: number
  }
  tasks: Mcp2026AsyncTask[]
  elicitations: Mcp2026ElicitationRequest[]
  structuredSchemas: Mcp2026StructuredSchemaItem[]
  oauthMetadata: Mcp2026OAuthMetadata
  oauthAuthServerMetadata?: Mcp2026OAuthAuthServerMetadata
  oauthConfig: {
    strictResourceIndicator: boolean
    allowedAuthorizationServers: string[]
    canonicalResourceOverride: string | null
  }
  cimdCache: Mcp2026CimdRecord[]
  headerRoutingMetrics: Mcp2026HeaderRoutingMetric[]
  subscriptions: Mcp2026Subscription[]
  subscriptionEvents: Mcp2026SubscriptionEvent[]
  appTemplates: Mcp2026AppTemplate[]
  appAuditLog: Mcp2026AppAuditEntry[]
  roots?: Mcp2026RootRecord[]
  samplingRequests?: Mcp2026SamplingRequest[]
}

export interface Mcp2026RootRecord {
  rootId: string
  uri: string
  name: string
  relativePath: string
  readOnly: boolean
  isDefault: boolean
  createdAt: string
}

export interface Mcp2026RootCheckResult {
  allowed: boolean
  normalizedPath: string
  fileUri: string | null
  matchedRoot: Mcp2026RootRecord | null
  readOnly: boolean
  reason: string
}

export interface Mcp2026CompletionResult {
  completion: {
    values: string[]
    total: number
    hasMore: boolean
  }
  source: string
  durationMs: number
}

export interface Mcp2026SamplingRequest {
  samplingId: string
  originTool: string
  sessionId: string
  status: 'pending' | 'approved' | 'rejected' | 'completed' | 'failed'
  messages: Array<{
    role: 'user' | 'assistant'
    content: { type: 'text'; text: string }
  }>
  systemPrompt: string
  includeContext: 'none' | 'thisServer' | 'allServers'
  maxTokens: number
  modelPreferences: {
    hints?: Array<{ name?: string }>
    costPriority?: number
    speedPriority?: number
    intelligencePriority?: number
  }
  selectedRouting: {
    tier: 'fast-economical' | 'balanced' | 'high-intelligence'
    providerId: string | null
    providerName: string
    model: string
    rationale: string
  }
  createdAt: string
  updatedAt: string
  decidedAt: string | null
  response: {
    role: 'assistant'
    content: { type: 'text'; text: string }
    model: string
    stopReason: 'endTurn' | 'maxTokens' | 'stopSequence'
    executionMode: 'live_inference' | 'deterministic_local_fallback'
    usageTokens: number
    durationMs: number
  } | null
  rejectionReason: string | null
}

// --- Agent Command & Swarm Hub Types ---

export type ManagedAgentStatus = 'idle' | 'running' | 'swarm' | 'paused' | 'error'
export type SwarmTopology =
  | 'supervisor-workers'
  | 'roundtable-consensus'
  | 'pipeline-handoff'
  | 'parallel-specialists'

export interface AgentHubCommandRecord {
  commandId: string
  agentId: string
  agentName: string
  command: string
  mode: 'auto' | 'mcp_pipeline' | 'ai_run'
  status: 'running' | 'completed' | 'failed'
  executionEngine: 'live_inference' | 'mcp_workflow_planner'
  recommendedProfile: string
  recommendedTools: string[]
  matchedWorkflowId: string | null
  steps: Array<{
    label: string
    status: 'done' | 'running' | 'failed'
    detail: string
    timestamp: string
  }>
  output: string
  promptTokens: number
  completionTokens: number
  costUsd: number
  durationMs: number
  createdAt: string
  completedAt: string | null
}

export interface AgentHubActivityItem {
  id: string
  agentId: string
  agentName: string
  kind: 'command' | 'mcp_tool' | 'swarm_turn' | 'token_event' | 'heartbeat'
  title: string
  detail: string
  status: 'ok' | 'running' | 'error'
  durationMs: number | null
  costUsd: number | null
  timestamp: string
}

export type TokenQuotaStatus = 'ok' | 'near_limit' | 'daily_calls_exceeded' | 'monthly_budget_exceeded'

export interface AgentHubTokenItem {
  id: string
  label: string
  role: 'admin' | 'agent'
  scopes: string[]
  mcpProfile: string | null
  mcpAllowedGroups: string[] | null
  defaultSessionId: string | null
  prefix: string
  createdAt: string
  expiresAt: string | null
  lastUsedAt: string | null
  uses: number
  revokedAt: string | null
  expired: boolean
  active: boolean
  maxDailyCalls: number | null
  maxMonthlyCostUsd: number | null
  callsToday: number
  callsTodayDate: string | null
  spentThisMonthUsd: number
  spentMonthKey: string | null
  lastToolCalled: string | null
  lastClientName: string | null
  quotaStatus: TokenQuotaStatus
}

export type ExternalPresenceStatus = 'online' | 'busy' | 'idle' | 'offline'

export interface AgentHubPresenceTelemetry {
  status: ExternalPresenceStatus
  lastHeartbeatAt: string | null
  lastToolCalled: string | null
  clientName: string | null
  activeRequests: number
  externalCallsCount: number
}

export interface AgentHubAgentView {
  id: string
  slug: string
  name: string
  role: string
  specialization: string
  systemPrompt: string
  mcpProfile: string
  allowedGroups: string[]
  providerId: string | null
  model: string
  monthlyBudgetUsd: number
  status: ManagedAgentStatus
  currentAction: string
  sessionId: string
  tokenIds: string[]
  tags: string[]
  createdAt: string
  updatedAt: string
  lastActiveAt: string | null
  tokens: AgentHubTokenItem[]
  presence: AgentHubPresenceTelemetry
  stats: {
    activeTokensCount: number
    totalTokenUses: number
    totalCommands: number
    totalToolCalls: number
    successRatePct: number
    avgLatencyMs: number
    totalTokensUsed: number
    totalCostUsd: number
    budgetUsedPct: number
    swarmMemberships: number
  }
  recentCommands: AgentHubCommandRecord[]
  recentActivity: AgentHubActivityItem[]
}

export interface AgentHubSwarmExecutedTool {
  tool: string
  ok: boolean
  durationMs: number
  outputPreview: string
  scopedProfile: string
}

export interface AgentHubSwarmTurn {
  turnId: string
  round: number
  agentId: string
  agentName: string
  agentRole: string
  actionKind:
    | 'plan'
    | 'analysis'
    | 'handoff'
    | 'verification'
    | 'synthesis'
    | 'operator_directive'
    | 'circuit_breaker'
  content: string
  recommendedTools: string[]
  executedTools?: AgentHubSwarmExecutedTool[]
  executionMode?: 'parallel' | 'sequential'
  tokensUsed: number
  costUsd: number
  timestamp: string
}

export interface AgentHubSwarmView {
  swarmId: string
  name: string
  objective: string
  topology: SwarmTopology
  memberAgentIds: string[]
  coordinatorAgentId: string
  sharedBudgetUsd: number
  status: 'ready' | 'running' | 'completed' | 'paused' | 'halted_budget'
  totalRuns: number
  totalTokensUsed: number
  totalCostUsd: number
  lastMissionPrompt: string | null
  lastRunAt: string | null
  blackboardSummary: string | null
  circuitBreakerTripped?: boolean
  circuitBreakerReason?: string | null
  lastExecutionMode?: 'parallel' | 'sequential'
  turns: AgentHubSwarmTurn[]
  createdAt: string
  updatedAt: string
}

export interface AgentHubOverviewResponse {
  summary: {
    totalAgents: number
    activeAgents: number
    pausedAgents: number
    onlineAgentsCount?: number
    totalActiveTokens: number
    totalCommandsExecuted: number
    totalSwarms: number
    totalTokensConsumed: number
    totalFleetCostUsd: number
    totalMonthlyBudgetUsd: number
    fleetBudgetUsedPct: number
  }
  agents: AgentHubAgentView[]
  swarms: AgentHubSwarmView[]
  liveActivityFeed: AgentHubActivityItem[]
  recentCommands: AgentHubCommandRecord[]
  availableProfiles: Array<{ id: string; name: string; groups: string[] }>
  availableGroups: Array<{ group: string; title: string }>
  availableProviders: Array<{
    id: string
    name: string
    enabled: boolean
    configured: boolean
    defaultModel: string
    models: string[]
  }>
  mcpHttpBaseUrl: string
}

export type GlobalSearchCategory =
  | 'all'
  | 'agents'
  | 'swarms'
  | 'mcp_resources'
  | 'mcp_tools'
  | 'mcp_servers'
  | 'mcp_prompts'

export type GlobalSearchEntityCategory = Exclude<GlobalSearchCategory, 'all'>

export interface GlobalSearchResultItem {
  id: string
  category: GlobalSearchEntityCategory
  title: string
  subtitle: string
  identifier: string
  description: string
  statusLabel: string
  statusTone: 'nominal' | 'active' | 'warning' | 'error' | 'neutral'
  tags: string[]
  metricText: string | null
  targetSection: NavSection
  targetEntityId: string
  resourceUri: string | null
  score: number
}

export interface GlobalSearchCategoryCounts {
  all: number
  agents: number
  swarms: number
  mcp_resources: number
  mcp_tools: number
  mcp_servers: number
  mcp_prompts: number
}

export interface GlobalSearchResponse {
  query: string
  category: GlobalSearchCategory
  generatedAt: string
  latencyMs: number
  totalCatalogSize: number
  counts: GlobalSearchCategoryCounts
  items: GlobalSearchResultItem[]
}

export interface McpToolAnnotationsMeta {
  readOnlyHint: boolean
  destructiveHint: boolean
  idempotentHint: boolean
  openWorldHint: boolean
}

export interface DiscoveryBenchmarkCaseResult {
  id: string
  intentQuery: string
  expectedTools: string[]
  legacySubstringTop5: string[]
  semanticBm25Top5: string[]
  legacyHitAt5: boolean
  semanticHitAt5: boolean
  semanticRank: number | null
}

export interface DiscoveryBenchmarkReport {
  evaluatedCases: number
  legacyRecallAt5Pct: number
  semanticRecallAt5Pct: number
  recallLiftPctPoints: number
  semanticMrr: number
  cases: DiscoveryBenchmarkCaseResult[]
}

export interface AllInOneReadinessPillar {
  id: string
  title: string
  scorePct: number
  status: 'optimal' | 'attention' | 'degraded'
  metricSummary: string
  evidence: string
}

export interface AllInOneMcpReadinessReport {
  generatedAt: string
  overallScorePct: number
  verdict: 'ELITE_ALL_IN_ONE' | 'PRODUCTION_READY' | 'NEEDS_TUNING'
  protocolVersion: string
  wellKnownUrl?: string
  recommendedGatewayUrl?: string
  catalogStats: {
    totalRegisteredTools: number
    totalGroups: number
    annotatedToolsCount: number
    annotationsCoveragePct: number
    healedDocstringsCount: number
    readOnlyToolsCount: number
    destructiveToolsCount: number
    gatewayProfileTools: number
    gatewaySchemaTokens: number
    fullCatalogSchemaTokens: number
    gatewayTokenSavingsPct: number
    cursorProfileTools: number
    cursorCompatible: boolean
  }
  codeModeStats: {
    parallelFanOutSupported: boolean
    declarativeBatchPipingSupported: boolean
    transactionalRollbackSupported: boolean
    scratchpadActiveSessions: number
    scratchpadStoredKeys: number
    scratchpadStoredBytes: number
  }
  discoveryBenchmark: DiscoveryBenchmarkReport
  pillars: AllInOneReadinessPillar[]
  recommendations: string[]
}

export interface SemanticToolSearchHitItem {
  name: string
  group: string
  source: 'builtin' | 'bridged_native' | 'bridged_remote'
  bridgeServerName: string | null
  title: string
  description: string
  parameters: string[]
  requiredParameters: string[]
  annotations: McpToolAnnotationsMeta
  relevanceScore: number
  matchedTerms: string[]
  callHint: string
  gatewayDispatchHint: string
}

export interface SemanticToolSearchResponse {
  query: string
  queryTokens: string[]
  expandedSynonyms: string[]
  ttlMs: number
  totalCatalogCandidates: number
  matchCount: number
  matches: SemanticToolSearchHitItem[]
}

export interface AutopilotMissionBrief {
  briefId: string
  generatedAt: string
  task: string
  agentId: string
  sessionId: string
  estimatedBriefTokens: number
  tokenBudgetLimit: number
  coldStartCallsReplaced: number
  recommendedTools: Array<{
    tool: string
    group: string
    title: string
    relevanceScore: number
    annotations: McpToolAnnotationsMeta
    policyAction: string
    riskLevel: string
    callHint: string
    gatewayDispatchHint: string
  }>
  matchedSkills: Array<{
    slug: string
    name: string
    description: string
  }>
  matchedWorkflows: Array<{
    id: string
    name: string
    domainLabel: string
    score: number
  }>
  matchedRecipes?: Array<{
    slug: string
    title: string
    category: string
    description: string
    parametersCount: number
    score: number
    invocationHint: string
  }>
  groundedKnowledge: Array<{
    source: 'memory' | 'knowledge_vault' | 'blackboard'
    key: string
    status: 'verified' | 'working' | 'hypothesis'
    excerpt: string
  }>
  activeGoals: Array<{
    id: string
    title: string
    priority: string
    progressPct: number
    nextAction: string | null
  }>
  pathLeaseChecks: Array<{
    path: string
    allowed: boolean
    reason: string | null
  }>
  executionStrategy: {
    recommendedMode: 'direct_tool_call' | 'declarative_batch_pipeline' | 'code_mode_sandbox'
    rationale: string
    approvalWarnings: string[]
    gatewayBatchTemplate: {
      tool: 'tool_dispatch'
      args: {
        parallelReadOnly: boolean
        batch: Array<{ id: string; tool: string; args: Record<string, unknown> }>
      }
    }
    codeModeTemplate: string
  }
}

export interface AutopilotPipelinePreflightSummary {
  readyToExecute: boolean
  plannedWaves: number
  missingTools: string[]
  deniedSteps: Array<{ id: string; tool: string; reason: string }>
  approvalRequiredSteps: Array<{ id: string; tool: string; riskLevel: string; reason: string }>
  leaseConflicts: Array<{ path: string; reason: string }>
}

export interface AutopilotPipelineRunReport {
  ok: boolean
  dryRun?: boolean
  label: string
  executedAt: string
  durationMs: number
  totalSteps: number
  executedSteps: number
  skippedSteps: number
  succeededSteps: number
  failedSteps: number
  wavesExecuted: number
  preflight?: AutopilotPipelinePreflightSummary
  transaction: {
    enabled: boolean
    transactionId: string | null
    status: 'none' | 'committed' | 'rolled_back'
    protectedPaths: string[]
    restoredFiles: string[]
    deletedNewFiles: string[]
  }
  steps: Array<{
    id: string
    tool: string
    wave: number
    ok: boolean
    skipped?: boolean
    skipReason?: string
    projected?: boolean
    attempts?: number
    fallbackUsed?: boolean
    fallbackTool?: string
    policyAction?: 'allow' | 'require_approval' | 'deny'
    riskLevel?: string
    durationMs: number
    data: unknown
    errorText?: string
  }>
}

export interface AutopilotRecipeParameter {
  name: string
  description: string
  required?: boolean
  defaultValue?: string
}

export interface AutopilotDagRecipe {
  slug: string
  title: string
  description: string
  category: 'recon' | 'security' | 'verification' | 'memory' | 'custom'
  builtin: boolean
  parallelReadOnly: boolean
  stopOnError: boolean
  parameters: AutopilotRecipeParameter[]
  steps: Array<Record<string, unknown>>
  atomicWorkspacePaths?: string[]
  tags: string[]
  runCount: number
  lastRunAt: string | null
  createdAt: string
  updatedAt: string
}

export interface AutopilotRecipesResponse {
  count: number
  recipes: AutopilotDagRecipe[]
}

export interface GatewayPersistenceStatus {
  enabled: boolean
  fileName: string | null
  lastSavedAt: string | null
  lastLoadedAt: string | null
  persistedSessions: number
  persistedHistoryEntries: number
  persistedIdempotencyKeys?: number
  persistedAffinityTools?: number
  saveErrors: number
}

export interface GatewayExecutionTelemetry {
  startedAt: string
  lastActivityAt: string | null
  singleDispatchCalls: number
  batchPipelineRuns: number
  dryRunPreflights: number
  codeModeRuns: number
  conditionalStepsSkipped: number
  projectedStepOutputs: number
  estimatedProjectionCharsSaved: number
  retryRecoveries: number
  fallbackRecoveries: number
  memoCacheHits: number
  schemaLookups: number
  recipeRuns: number
  scratchpadBridgedSaves?: number
  codeModeBatchRuns?: number
  codeModeMapRuns?: number
  codeModeDiffOps?: number
  scratchpadPromotions?: number
  historyReplays?: number
  idempotencyHits?: number
  scratchpadInterpolations?: number
  schemaValidations?: number
  historyRecipePromotions?: number
  dagPlansComputed?: number
  dagDependencyWaves?: number
  scratchpadSnapshots?: number
  stepTimeoutsTriggered?: number
  stepAssertionsChecked?: number
  persistence?: GatewayPersistenceStatus
}

export interface ScratchpadPromoteResponse {
  ok: boolean
  sessionId: string
  sourceKey: string
  memoryKey: string
  tags: string[]
  bytes: number
  savedAt: string
}

export interface GatewayHistoryReplayResponse {
  ok: boolean
  isError: boolean
  replayedFromId: string
  mode: 'single' | 'batch' | 'code_mode'
  dryRun: boolean
  sessionId: string
  payload: Record<string, unknown> | null
  text: string
}

export interface GatewayHistoryPromoteRecipeResponse {
  ok: boolean
  promotedFromId: string
  autoParameterizedCount?: number
  recipe: AutopilotDagRecipe
  recipes: AutopilotDagRecipe[]
}

export interface GatewayIdempotencyCacheEntry {
  idempotencyKey: string
  sessionId: string
  mode: 'single' | 'batch'
  executionId: string | null
  isError: boolean
  createdAt: string
  expiresAt: string
  ttlRemainingMs: number
}

export interface GatewayIdempotencyCacheResponse {
  count: number
  entries: GatewayIdempotencyCacheEntry[]
}

export interface GatewayExecutionHistoryEntry {
  id: string
  ts: string
  sessionId: string
  mode: 'single' | 'batch' | 'code_mode'
  dryRun: boolean
  ok: boolean
  durationMs: number
  tools: string[]
  callsCount: number
  skippedSteps: number
  savedScratchpadKeys: string[]
  summary: string
  replayPayload:
    | { mode: 'single'; tool: string; args: Record<string, unknown> }
    | {
        mode: 'batch'
        steps: Array<Record<string, unknown>>
        parallelReadOnly: boolean
        stopOnError: boolean
      }
    | { mode: 'code_mode'; code: string; timeoutMs: number; maxCalls: number }
}

export interface GatewayExecutionHistoryResponse {
  count: number
  entries: GatewayExecutionHistoryEntry[]
}

export interface StructuralJsonDiffReport {
  changed: boolean
  addedCount: number
  removedCount: number
  modifiedCount: number
  unchangedCount: number
  truncated: boolean
  entries: Array<{
    path: string
    kind: 'added' | 'removed' | 'modified'
    before?: unknown
    after?: unknown
  }>
}

export interface GatewayHistoryCompareEntrySummary {
  id: string
  ts: string
  sessionId: string
  mode: 'single' | 'batch' | 'code_mode'
  ok: boolean
  durationMs: number
  tools: string[]
  callsCount: number
  skippedSteps: number
  savedScratchpadKeys: string[]
  summary: string
}

export interface GatewayHistoryCompareResponse {
  ok: true
  entryA: GatewayHistoryCompareEntrySummary
  entryB: GatewayHistoryCompareEntrySummary
  delta: {
    durationMs: number
    durationPct: number
    callsCount: number
    skippedSteps: number
    statusChanged: boolean
    modeChanged: boolean
    addedTools: string[]
    removedTools: string[]
    commonTools: string[]
    replayDiff: StructuralJsonDiffReport
  }
}

export interface ScratchpadSnapshotDiffResponse {
  ok: true
  sessionId: string
  name: string
  createdAt: string
  diff: StructuralJsonDiffReport
}

export interface GatewayToolAffinityEntry {
  tool: string
  invocations: number
  successes: number
  errors: number
  successRatePct: number
  avgDurationMs: number
  lastUsedAt: string
}

export interface GatewayToolAffinitySummary {
  trackedToolsCount: number
  topTools: GatewayToolAffinityEntry[]
  degradedTools?: GatewayToolAffinityEntry[]
  coOccurrences: Record<string, Array<{ nextTool: string; count: number }>>
}

export interface GatewayTelemetryResponse {
  telemetry: GatewayExecutionTelemetry
  scratchpad: {
    activeSessions: number
    totalStoredKeys: number
    totalStoredBytes: number
  }
  affinity?: GatewayToolAffinitySummary
  recipesSummary: {
    total: number
    builtin: number
    custom: number
  }
}

export interface CodeModeExecPayload {
  ok: boolean
  result: unknown
  logs: string[]
  callsCount: number
  calls: Array<{ index: number; tool: string; durationMs: number; isError: boolean }>
  scratchpadKeys: number
  durationMs: number
}

export interface CodeModeExecResponse {
  isError: boolean
  sessionId: string
  payload: CodeModeExecPayload | null
  text: string
}

export interface AutopilotVerifyAndSealReport {
  ok: boolean
  verdict: 'VERIFIED_AND_SEALED' | 'VERIFIED_WITH_WARNINGS' | 'VERIFICATION_FAILED'
  verifiedAt: string
  durationMs: number
  receiptSha256: string
  fileChecks: Array<{
    path: string
    exists: boolean
    bytes: number
    leaseAllowed: boolean
    leaseReason: string | null
  }>
  securityCheck: {
    scanned: boolean
    ok: boolean
    highCount: number
    mediumCount: number
    lowCount: number
    topFindings: Array<{ severity: string; rule: string; file: string; line: number }>
  }
  goalVerification: {
    goalId: string
    progressPct: number
    allPassed: boolean
    newlyAchieved: boolean
    recommendedNextAction: string | null
  } | null
  sealedArtifacts: {
    memoryKey: string | null
    vaultSlug: string | null
    vaultVersion: number | null
    vaultContentSha256: string | null
  }
}

export interface ScratchpadSessionSummary {
  sessionId: string
  keyCount: number
  totalBytes: number
  updatedAt: string
  keys: Array<{
    key: string
    bytes: number
    updatedAt: string
    valuePreview: string
  }>
  snapshots?: Array<{
    name: string
    createdAt: string
    keyCount: number
    totalBytes: number
  }>
}

export interface CodeModeScratchpadResponse {
  stats: {
    activeSessions: number
    totalStoredKeys: number
    totalStoredBytes: number
  }
  sessions: ScratchpadSessionSummary[]
}


