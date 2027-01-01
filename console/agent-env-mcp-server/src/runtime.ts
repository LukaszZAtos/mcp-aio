import { isCheckedSearch } from './lib/search-learning.js'
import { BridgePolicyStore, runWithBridgePolicy } from './lib/bridge-policy.js'
import { TeamMemoryGovernanceStore, type TeamMemoryRole } from './lib/team-memory-policy.js'
import { GatewayResponseCache, resolveMutationTargetTool } from './lib/gateway-cache.js'
import { OutputGuardrailStore } from './lib/output-guardrail.js'
import { AsyncLocalStorage } from 'node:async_hooks'
import { randomBytes } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { gunzipSync } from 'node:zlib'
import { McpServer, ProtocolError, type ServerContext, type ServerExtension } from '@modelcontextprotocol/server'
import { z } from 'zod'

import { AppsManager } from './apps/manager.js'
import type { InteractiveBrowserManager } from './browser/cdp.js'
import type { CloudflarePagesService } from './cloudflare/pages.js'
import { config, type Config } from './config.js'
import type { PullRequestService } from './git/pull-request.js'
import type { DeploymentService } from './deploy/deployment.js'
import type { GitService } from './git/service.js'
import { ensureDir, slugify } from './lib/fsx.js'
import { installDeterministicListings, LIST_CACHE_HINTS } from './lib/list-order.js'
import {
  auditToolNames,
  groupIcons,
  humanTitle,
  installToolNameAliases,
  serverIcons,
  toolNameAliases,
  withHeaderDeclarations,
} from './lib/tool-metadata.js'
import { MESSAGES } from './lib/messages.js'
import {
  correlationIdFromMarkedToolHandlerError,
  INTERNAL_ERROR_CODE,
  INTERNAL_ERROR_MESSAGE,
} from './lib/handler-error.js'
import { attachStructuredContent, fail, failCode, okJson, resultLimitOf, type ToolTextResult } from './lib/result.js'
import { buildDryRunPreview, dryRunPreviewSchema, hasDryRunFalse, hasDryRunRequest, stripDryRunArg, toolNeedsDryRun, type DryRunAnnotations } from './lib/dry-run.js'
import { measureToolArguments, toolArgumentLimitBytes } from './lib/tool-argument-limit.js'
import { checkProcessToolsRateLimit, toolRateLimitTokenRef } from './lib/tool-rate-limit.js'
import { writeLog } from './lib/structured-log.js'
import { nearestFieldName } from './lib/tool-name-match.js'
import {
  registerAgentControlTools,
  registerAppTools,
  registerAuditTools,
  registerFeedbackTools,
  registerArtifactTools,
  registerAutomationTools,
  registerBridgeTools,
  registerBrowserTools,
  registerCloudflareTools,
  registerDojoSchedulerAndInteractionTools,
  registerEnvTools,
  registerEvolutionTools,
  registerGatewayTools,
  registerGitTools,
  registerTestTools,
  registerOutcomeTools,
  registerGroundedReflectionTools,
  registerPromotionTools,
  registerTrajectoryTools,
  registerEvaluationTools,
  registerRoutingTools,
  registerBudgetTools,
  registerOptimizationTools,
  registerContextOptimizerTool,
  registerContextPackBuildTool,
  registerGoalTools,
  registerOptimizationJournalTools,
  registerContinuousImprovementTools,
  registerHandoverTools,
  registerHttpTools,
  registerInferenceTools,
  registerMemoryTools,
  registerOrchestratorTools,
  registerProductTools,
  registerProcessTools,
  registerPullRequestTools,
  registerDeployTools,
  registerPromptTools,
  registerRagTools,
  registerSandboxTools,
  registerSecretTools,
  registerSkillTools,
  registerSourceTools,
  registerSqliteTools,
  registerTaskTools,
  registerTraceTools,
  registerTokenTools,
  registerWebTools,
  registerWorkflowTools,
  registerVerificationAndWorkflowCatalogTools,
  registerWorkspaceTools,
  registerTimeTools,
  registerDocumentTools,
  registerDiscoveryTools,
  registerSymbolTools,
  registerPlanningNotebookTool,
  usageQueryClass,
} from './tool-modules.js'
import { emitOtelBudgetState, otelConfigFrom } from './lib/otel.js'
import { buildBudgetAlertData, shortTokenLabel } from './lib/operator-alerts.js'
import { computeToolsDigest, TOOLS_DIGEST_EXTENSION_ID, type ToolDefinitionForDigest } from './lib/tools-digest.js'
import { configureUntrustedBoundary, markUntrustedResult } from './lib/untrusted.js'
import { getResilienceService, resilienceMetaSlot, runWithExecutionSignal, type ResilienceService } from './lib/resilience.js'
import { getToolCallUsage, installToolsListTracing, installToolTracing, wrapToolHandlerWithTracing } from './lib/tracing.js'
import { TokenBudgetStore } from './store/token-budgets.js'
import { ToolDescriptionGateStore } from './store/tool-description-gate.js'
import type { ToolDefinitionMetadata } from './lib/tool-description-guard.js'
import { ConfigAuditStore } from './store/config-audit.js'
import { RuntimeSettingsStore } from './store/runtime-settings.js'
import { ConfigAuditKeyringStore } from './store/config-audit-keyring.js'
import { ObservabilityFeedbackStore } from './store/observability-feedback.js'
import type { ObservabilityTaskStore } from './store/observability-tasks.js'
import { TokenLoopGuard } from './lib/token-loop-guard.js'
import {
  resolveTokenBudgetConfig,
  withTokenBudgetMeta,
  type TokenBudgetConfig,
  type TokenBudgetSnapshot,
} from './lib/token-period-budget.js'
import {
  attachServerInfoMeta,
  OAUTH_CLIENT_CREDENTIALS_EXTENSION_ID,
  oauthClientCredentialsEnabled,
  eventsExtensionEnabled,
  serverInfoMeta,
} from './lib/server-identity.js'
import { readOnlyResultSchema } from './lib/output-schemas.js'
import { currentUserLanguage, runWithRequestLang, runWithUserLanguage } from './lib/request-lang.js'
import { currentMcpHeaderFields, currentMeteringAttribution, runWithMcpHeaders, setCurrentToolGateMetering, type McpMeteringAttribution } from './lib/request-storage.js'
import { findUnknownArgument } from './lib/strict-arguments.js'
import type { ProductLang } from './lib/product-i18n.js'
import { userLanguageTraceFields, type UserLanguageContext } from './lib/user-language.js'
import { installLocalizedListings } from './lib/tool-language.js'
import { tokenBudgetFromConfig, type TokenBudgetSettings } from './lib/token-budget.js'
import { MANUAL_SUMMARY } from './manual.js'
import {
  foldToolInputSchema,
  normalizeSurfaceArgs,
  schemaNeedsFold,
  surfaceDescriptionFor,
  surfaceOutputSchemaFor,
  SURFACE_OUTPUT_TOOLS,
} from './lib/tool-surface.js'
import { maybeElicitMissingField } from './lib/elicitation.js'
import { ClientRootsRegistry, refreshClientRoots } from './lib/client-roots.js'
import { MAX_RESOURCE_SUBSCRIPTIONS_PER_SESSION, isSubscribableResourceUri, resourceUrisForToolCall, toolCallChangesResourceList } from './lib/resource-subscriptions.js'
import { appOnlyToolRefusal, appVisibilityRefusal, uiHostGuardRefusal } from './mcp-apps/readonly-guard.js'
import { installMcpAppsToolMeta } from './mcp-apps/spec.js'
import { registerMcpAppsResources } from './mcp-apps/resources.js'
import { registerMcpAppsTools } from './mcp-apps/tools.js'
import { registerPrompts } from './prompts.js'
import { registerResources } from './resources.js'
import { createSkillsExtension } from './lib/skills-extension.js'
import { bridgeToolInputs, collectPublishedSkillTexts, scanSurface } from './lib/surface-scan.js'
import { neutralizeDiscoveryName, neutralizeDiscoveryText, neutralizeDiscoveryValue } from './lib/discovery-neutralize.js'
import { createEventsExtension } from './lib/events-extension.js'
import { ProcessManager } from './runtime/processes.js'
import { AgentControlStore, checkDailyLimits } from './store/agent-control.js'
import { AppStore } from './store/apps.js'
import { ArtifactSpillStore } from './store/artifacts.js'
import { FileReadSessionCache } from './store/file-read-cache.js'
import { AutomationStore } from './store/automations.js'
import { bridgedNativeToolName, buildBridgedToolZodSchema, McpBridgeService } from './store/bridge.js'
import { UpstreamStore, type UpstreamStoreOptions, type UpstreamTarget } from './federation/store.js'
import { CloudflarePagesStore } from './store/cloudflare.js'
import { CollaborationStore } from './store/collaborations.js'
import { ContextGuardService, type McpToolRawResult } from './store/context-guard.js'
import { DojoScheduleStore } from './store/dojo-scheduler.js'
import { EvalStore } from './store/evals.js'
import type { GoalStore } from './store/goals.js'
import { OptimizationJournalStore } from './store/optimization-journal.js'
import { AgentPatternAnalyzerStore } from './store/pattern-analyzer.js'
import { GlobalResourceGovernor } from './store/resource-governor.js'
import type { RoiTelemetryAndCacheStore } from './store/roi-engine.js'
import { SkillPruningEngine } from './store/skill-pruning.js'
import type { TeamSkillMatrixStore } from './store/team-skill-matrix.js'
import { McpValueBoosterStore } from './store/mcp-value-booster.js'
import type { AgentCostAttributionStore, KnowledgeVaultStore } from './store/cost-attribution-vault.js'
import type { AgentSetupAssistantStore, ResourceNotificationStore } from './store/resource-notifications-setup.js'
import { DojoTemplateLibraryStore } from './store/dojo-templates-executive.js'
import type { AgentHealthGuardianStore, DojoComparisonService } from './store/dojo-comparison-guardian.js'
import type { AgentEfficiencyHubStore } from './store/agent-efficiency-hub.js'
import type { DojoMultimodalDriftStore } from './store/dojo-multimodal-drift.js'
import type { SweeperAndPrioritizerStore } from './store/sweeper-prioritizer.js'
import type { ComplianceAndBrainstormingStore } from './store/compliance-brainstorming.js'
import type { AgentCoordinationAndEnvHubStore } from './store/agent-coordination-hub.js'
import { GraphStore } from './store/graph.js'
import { HandoverStore } from './store/handovers.js'
import type { InferenceProviderStore } from './store/inference.js'
import { InteractionLogStore } from './store/interaction-log.js'
import { MemoryStore } from './store/memory.js'
import type { OrchestratorStore } from './store/orchestrator.js'
import { PolicyStore } from './store/policies.js'
import { PromptStore } from './store/prompts.js'
import type { RagStore } from './store/rag.js'
import { ReflectionStore } from './store/reflections.js'
import { ResumeStore } from './store/resume.js'
import { RunAdmissionError, RunStore } from './store/runs.js'
import { SandboxStore } from './store/sandboxes.js'
import { SecretStore } from './store/secrets.js'
import { SkillStore } from './store/skills.js'
import { SnapshotStore } from './store/snapshots.js'
import { defaultSources, SourceStore } from './store/sources.js'
import { migrateAgentHome } from './store/schema.js'
import { corruptionSummary, describeQuarantineForLog } from './store/quarantine.js'
import { ConsentStore } from './store/consents.js'
import { guardIrreversibleCall, type AccessMode, type IrreversibleRefusalReason } from './irreversible/guard.js'
import { paidPriceFor, priceMetadata } from './paid/catalog.js'
import type { PaidAllowedContext, PaidReceipt } from './paid/guard.js'
import {
  isModernRequest,
  maybeMrtrConfirmation,
  mrtrCodec,
} from './irreversible/mrtr.js'
import {
  approvalsOutOfBandEnabled,
  approvalsOutOfBandTtlMs,
  OobApprovalStore,
  oobApprovalsFileFor,
  type OobApprovalEvent,
} from './irreversible/oob-approvals.js'
import type { IrreversibleAction } from './irreversible/registry.js'
import {
  AUTHORIZATION_DENIAL_META_KEY,
  approvalIdFromEnvelope,
  attachAuthorizationDenial,
  consentDenial,
  makeAuthorizationDenial,
  NEXT_STEP_TOOL_SEARCH,
  type AuthorizationDenial,
  type AuthorizationDenialStatus,
} from './lib/authorization-denial.js'
import { createTasksExtension, createTaskResult, clientSupportsTasks, taskTtlFor, TASK_POLL_INTERVAL_MS } from './lib/tasks-extension.js'
import { TaskJobStore, type TaskJobToolResult } from './store/task-jobs.js'
import { SqliteStore } from './store/sqlite.js'
import { TaskStore } from './store/tasks.js'
import { EventStore } from './store/events.js'
import { WebhookService } from './store/webhooks.js'
import { TokenStore } from './store/tokens.js'
import { TraceStore } from './store/traces.js'
import { UsageLearningStore } from './store/usage-learning.js'
import { WorkflowStore } from './store/workflows.js'
import { TOOL_GROUPS } from './tools/env.js'
import { OutcomeStore } from './store/outcomes.js'
import { GroundedReflectionStore } from './store/grounded-reflections.js'
import { PromotionStore } from './store/promotions.js'
import { SkillGateService, skillGateThresholdsFromConfig } from './store/skill-gate.js'
import { CandidateStore } from './store/candidates.js'
import { GoldenRunStore } from './store/golden.js'
import type { ContinuousImprovementStore } from './store/continuous-improvement.js'
import { newSessionId } from './lib/usage-budget.js'
import type { RegisteredToolCatalogEntry } from './tools/sources.js'
import { PlanningNotebookStore } from './store/planning-notebook.js'
import { FeedbackStore } from './store/feedback.js'
import { PromptHistoryStore } from './store/prompt-history.js'
import { ContextOptimizerStore } from './store/context-optimizer.js'
import { ContextPackStore } from './store/context-pack.js'
import { InstinctStore } from './store/instincts.js'
import { registerInstinctTools } from './tools/instincts.js'

/** Homes whose quarantine report already reached the log in this process. */
const loggedQuarantineHomes = new Set<string>()

interface PendingTokenBudgetCheck {
  tokenId: string
  config: TokenBudgetConfig
  precheck: TokenBudgetSnapshot
  scope?: { key: string; type: 'group' | 'model' | 'tool'; name: string }
}

function extractBudgetModelFromArgs(args: unknown): string | null {
  if (!args || typeof args !== 'object' || Array.isArray(args)) return null
  const record = args as Record<string, unknown>
  const keys = ['model', 'modelId', 'targetModel', 'modelName', 'providerModel']
  for (const key of keys) {
    const value = record[key]
    if (typeof value === 'string' && value.trim()) return value.trim().slice(0, 120)
  }
  for (const nestedKey of ['options', 'config', 'params']) {
    const nested = record[nestedKey]
    if (nested && typeof nested === 'object' && !Array.isArray(nested)) {
      for (const key of keys) {
        const value = (nested as Record<string, unknown>)[key]
        if (typeof value === 'string' && value.trim()) return value.trim().slice(0, 120)
      }
    }
  }
  return null
}

/**
 * R559: lazy service proxy for large route/tool-only modules. The first method
 * call imports the module, builds the instance (through `load`) and caches it;
 * callers await the returned promise. Methods listed in `skipWhenUnloaded`
 * return undefined without loading when the instance has never been created
 * (for shutdown paths such as stopAll).
 */
export function createLazyServiceProxy<T extends object>(
  name: string,
  load: () => Promise<T>,
  options?: { skipWhenUnloaded?: string[]; properties?: Record<string, unknown> },
): T {
  let instance: T | null = null
  let pending: Promise<T> | null = null
  const getInstance = (): Promise<T> => {
    if (instance) return Promise.resolve(instance)
    if (!pending) {
      pending = load().then((created) => {
        instance = created
        return created
      })
    }
    return pending
  }
  return new Proxy({} as T, {
    get(_target, prop) {
      if (prop === 'then') return undefined
      if (typeof prop === 'string' && options?.properties && prop in options.properties) return options.properties[prop]
      return async (...args: unknown[]) => {
        if (options?.skipWhenUnloaded?.includes(String(prop)) && !instance && !pending) return undefined
        const target = await getInstance()
        const value = (target as unknown as Record<PropertyKey, unknown>)[prop]
        if (typeof value !== 'function') throw new Error(`${name}.${String(prop)} is not a function`)
        return value.apply(target, args)
      }
    },
  })
}

export interface UnifiedStores {
  config: Config
  memory: MemoryStore
  skills: SkillStore
  handovers: HandoverStore
  traces: TraceStore
  /** R54: local usage counters, learned ranking and token-waste report. */
  usageLearning: UsageLearningStore
  /** R10: skill promotion registry fed from the trace. */
  skillGate: SkillGateService
  /** R78: local agent feedback entries from submit_feedback. */
  feedback: FeedbackStore
  /** R225: short redacted prompt history and learned context relevance weights. */
  promptHistory: PromptHistoryStore
  contextOptimizer: ContextOptimizerStore
  /** R592: deterministic context packs and per-key/per-project limits. */
  contextPack: ContextPackStore
  /** ECC point 4: opt-in project instincts, bounded and owner-scoped. */
  instincts: InstinctStore
  /** R89: durable lightweight event log for the Events extension. */
  events: EventStore
  /** R94: opt-in webhook subscriptions and delivery for the Events extension. */
  webhooks: WebhookService
  tokens: TokenStore
  /** R210: durable per-token period budget counters. */
  tokenBudgets: TokenBudgetStore
  /** R550: approval gate for new or changed tool descriptions. */
  toolDescriptionGate: ToolDescriptionGateStore
  /** R550: append-only audit trail for server configuration changes. */
  configAudit: ConfigAuditStore
  runtimeSettings: RuntimeSettingsStore
  configAuditKeyring: ConfigAuditKeyringStore
  /** R520: owner-scoped external observability feedback reports. */
  observabilityFeedback: ObservabilityFeedbackStore
  /** R522: owner-scoped recommendation tasks and implementation evidence. */
  observabilityTasks: ObservabilityTaskStore
  tokenLoopGuard: TokenLoopGuard
  /** Shared bridge trust policies, budgets and circuit state for API and MCP call paths. */
  bridgePolicyStore: BridgePolicyStore
  /** Shared team-memory visibility rules for API and MCP memory reads. */
  teamMemoryGovernanceStore: TeamMemoryGovernanceStore
  /** Runtime output guardrail for indirect prompt-injection, beacon and DLP inspection. */
  outputGuardrailStore: OutputGuardrailStore
  /** Identity-isolated read-only gateway response cache with domain invalidation. */
  gatewayCache: GatewayResponseCache
  appStore: AppStore
  apps: AppsManager
  agentControl: AgentControlStore
  pagesStore: CloudflarePagesStore
  pages: CloudflarePagesService
  git: GitService
  sqlite: SqliteStore
  bridge: McpBridgeService
  /** R358 / T112: federation upstream records (path A step 1, admin store only). */
  upstreams: UpstreamStore
  inference: InferenceProviderStore
  rag: RagStore
  workflows: WorkflowStore
  prompts: PromptStore
  processes: ProcessManager
  automations: AutomationStore
  browserSessions: InteractiveBrowserManager
  sources: SourceStore
  tasks: TaskStore
  planningNotebook: PlanningNotebookStore
  /** Durable "where I left off" pointer shared across restarts. */
  resume: ResumeStore
  secrets: SecretStore
  graph: GraphStore
  policies: PolicyStore
  consents: ConsentStore
  /** Durable records of the 2026-07-28 Tasks extension. */
  taskJobs: TaskJobStore
  reflections: ReflectionStore
  evals: EvalStore
  runs: RunStore
  snapshots: SnapshotStore
  sandboxes: SandboxStore
  orchestrator: OrchestratorStore
  collaborations: CollaborationStore
  interactionLogs: InteractionLogStore
  dojoScheduler: DojoScheduleStore
  goals: GoalStore
  artifacts: ArtifactSpillStore
  fileReadCache: FileReadSessionCache
  contextGuard: ContextGuardService
  optimizationJournal: OptimizationJournalStore
  continuousImprovement: ContinuousImprovementStore
  skillPruning: SkillPruningEngine
  resourceGovernor: GlobalResourceGovernor
  patternAnalyzer: AgentPatternAnalyzerStore
  roiEngine: RoiTelemetryAndCacheStore
  teamSkillMatrix: TeamSkillMatrixStore
  mcpValueBooster: McpValueBoosterStore
  costAttribution: AgentCostAttributionStore
  knowledgeVault: KnowledgeVaultStore
  resourceNotifications: ResourceNotificationStore
  agentSetup: AgentSetupAssistantStore
  dojoTemplates: DojoTemplateLibraryStore
  dojoComparison: DojoComparisonService
  healthGuardian: AgentHealthGuardianStore
  efficiencyHub: AgentEfficiencyHubStore
  dojoMultimodalDrift: DojoMultimodalDriftStore
  sweeperPrioritizer: SweeperAndPrioritizerStore
  complianceBrainstorming: ComplianceAndBrainstormingStore
  coordinationHub: AgentCoordinationAndEnvHubStore
  dojoTriggerHook?: (taskId: string, source: 'mcp_tool') => Promise<unknown>
  agentRunHook?: (input: {
    title: string
    prompt: string
    providerId?: string | null
    model?: string | null
    allowedToolGroups?: string[]
    skillSlug?: string | null
    maxSteps?: number
    waitForCompletion?: boolean
    tokenId?: string | null
  }) => Promise<{
    runId: string
    summary: string
    finalOutput?: string
    status: string
  }>
}

export interface McpRequestState {
  sessionId: string
  usageSessionId?: string | null
  agent: string
  runId?: string | null
  maxInlineOutputChars?: number | null
  largeResultsMode?: 'artifact' | 'complete' | null
  artifactOperator?: boolean
  guardianOperator?: boolean
  idempotencyKey?: string | null
  callerId?: string | null
  /** R220: admin scope of this caller; admin-only MCP Apps data never reaches other callers. */
  isAdmin?: boolean
  /** R220: display label recorded when an admin decides an OOB approval from a view. */
  callerLabel?: string | null
  /** R127: token id used only as input to sha256 for caller-scoped usage spaces. */
  tokenId?: string | null
  /** R155: Agent Control Center agent bound to the caller token, if any. */
  agentId?: string | null
  /** Request language for localized tool output (`capability_lookup`); English when absent. */
  lang?: ProductLang
  /** R548: SEP-2792 language context when MCP_USER_LANGUAGE=on; absent when off. */
  userLanguage?: UserLanguageContext
  /** R550: SEP-2243 request headers captured beside the JSON-RPC body. */
  mcpMethodHeader?: string | null
  mcpNameHeader?: string | null
  /** R583: header-keyed metering attribution (header value or body fallback + mismatch flag). */
  mcpMeteringAttribution?: McpMeteringAttribution
  onApprovalRequired?: (approvalId: string, tool: string, reason: string) => Promise<void> | void
  /** R159: modern publishes to the shared bus; legacy notifies subscribed URIs per session. */
  resourceSubscriptionMode?: 'legacy' | 'modern'
  /** R159: per-request notification sender (modern bus or legacy session). */
  onResourceUpdated?: (uri: string) => void | Promise<void>
  /** R164: per-request sender for notifications/resources/list_changed. */
  onResourceListChanged?: () => void | Promise<void>
  /** R170: per-request sender for notifications/tools/list_changed. */
  onToolsListChanged?: () => void | Promise<void>
  /** R159: per-session set of subscribed URIs (legacy). */
  subscribedResourceUris?: Set<string>
  /** Abrupt stop for a legacy request cancelled by notifications/cancelled or session close. */
  cancelSignal?: AbortSignal
}

// A synthetic bridge address is valid only inside its guarded gateway invocation.
const upstreamInvocation = new AsyncLocalStorage<UpstreamTarget>()
const mcpRequestStateStorage = new AsyncLocalStorage<McpRequestState>()
const DYNAMIC_OPTION_KEYS = new Set([
  'sessionId',
  'agent',
  'runId',
  'maxInlineOutputChars',
  'largeResultsMode',
  'artifactOperator',
  'idempotencyKey',
  'callerId',
  'tokenId',
  'agentId',
  'onApprovalRequired',
  'resourceSubscriptionMode',
  'onResourceUpdated',
  'onResourceListChanged',
  'onToolsListChanged',
  'subscribedResourceUris',
])

/** Makes the per-request auth/session values visible to cached tool handlers. */
export function runWithMcpRequestState<T>(state: McpRequestState, fn: () => T): T {
  return mcpRequestStateStorage.run(state, () =>
    runWithRequestLang(state.lang, () =>
      runWithUserLanguage(state.userLanguage, () =>
        runWithMcpHeaders(
          {
            mcpMethodHeader: state.mcpMethodHeader ?? null,
            mcpNameHeader: state.mcpNameHeader ?? null,
            ...(state.mcpMeteringAttribution ? { metering: state.mcpMeteringAttribution } : {}),
          },
          fn,
        ),
      ),
    ),
  )
}

interface CachedRegistration {
  name: string
  config: unknown
  handler: (...callArgs: unknown[]) => unknown
}

interface ToolRegistrationTemplate {
  registrations: CachedRegistration[]
  handlerRegistry: Map<string, (...callArgs: unknown[]) => unknown>
  exposedCatalogRegistry: RegisteredToolCatalogEntry[]
  dispatchCatalogRegistry: RegisteredToolCatalogEntry[]
  readOnlyRefusals: Map<string, string>
  toolReadOnlyRegistry: Map<string, boolean>
  toolDefinitionRegistry: ToolDefinitionForDigest[]
  digest?: string
}

const registrationTemplates = new WeakMap<UnifiedStores, Map<string, ToolRegistrationTemplate>>()

declare const __TOOL_CATALOG_JSON__: string | undefined
declare const __TOOL_CATALOG_PACKED__: string | undefined
declare const __TOOL_CATALOG_PACKED_FILE__: string | undefined
declare const __TOOL_CATALOG_META__: string | undefined

interface LazyToolCatalogMeta {
  count: number
  digestModern: string
  digestLegacy: string
  healedSignature: string
  names: string
  readOnly: string
}

let lazyToolCatalogMetaCache: LazyToolCatalogMeta | null | undefined

function getLazyToolCatalogMeta(): LazyToolCatalogMeta | null {
  if (lazyToolCatalogMetaCache !== undefined) return lazyToolCatalogMetaCache
  if (typeof __TOOL_CATALOG_META__ !== 'string') {
    lazyToolCatalogMetaCache = null
    return null
  }
  try {
    const parsed = JSON.parse(__TOOL_CATALOG_META__) as Partial<LazyToolCatalogMeta>
    if (
      typeof parsed.count !== 'number' ||
      typeof parsed.digestModern !== 'string' ||
      typeof parsed.digestLegacy !== 'string' ||
      typeof parsed.names !== 'string'
    ) {
      lazyToolCatalogMetaCache = null
      return null
    }
    lazyToolCatalogMetaCache = {
      count: parsed.count,
      digestModern: parsed.digestModern,
      digestLegacy: parsed.digestLegacy,
      healedSignature: typeof parsed.healedSignature === 'string' ? parsed.healedSignature : '',
      names: parsed.names,
      readOnly: typeof parsed.readOnly === 'string' ? parsed.readOnly : '',
    }
  } catch {
    lazyToolCatalogMetaCache = null
  }
  return lazyToolCatalogMetaCache
}

function parseLazyCatalogPayload(): unknown {
  // R567: the packed catalog lives in a data file next to the server bundle,
  // not in a large eager JS string, so V8 compiles a much smaller module graph.
  if (typeof __TOOL_CATALOG_PACKED_FILE__ === 'string') {
    const encoded = readFileSync(new URL(__TOOL_CATALOG_PACKED_FILE__, import.meta.url), 'utf8').trim()
    const packed = Buffer.from(encoded, 'base64')
    return JSON.parse(gunzipSync(packed).toString('utf8'))
  }
  if (typeof __TOOL_CATALOG_PACKED__ === 'string') {
    const packed = Buffer.from(__TOOL_CATALOG_PACKED__, 'base64')
    return JSON.parse(gunzipSync(packed).toString('utf8'))
  }
  if (typeof __TOOL_CATALOG_JSON__ === 'string') return JSON.parse(__TOOL_CATALOG_JSON__)
  return null
}

interface LazyCatalogTool {
  name: string
  title?: string
  description?: string
  annotations?: Record<string, unknown>
  meta?: Record<string, unknown>
  iconsModern?: unknown
  iconsLegacy?: unknown
  outputModern?: Record<string, unknown>
  outputLegacy?: Record<string, unknown>
  inputModern: Record<string, unknown>
  inputLegacy?: Record<string, unknown>
}

interface LazyToolCatalog {
  count: number
  digestModern: string
  digestLegacy: string
  healedSignature: string
  tools: LazyCatalogTool[]
  byName: Map<string, LazyCatalogTool>
}

let lazyToolCatalogCache: LazyToolCatalog | null | undefined

/** R13: built at build time; parsed once, and only when a cacheable server needs it. */
function getLazyToolCatalog(): LazyToolCatalog | null {
  if (lazyToolCatalogCache !== undefined) return lazyToolCatalogCache
  let raw: unknown
  try {
    raw = parseLazyCatalogPayload()
    if (raw === null) {
      lazyToolCatalogCache = null
      return null
    }
  } catch {
    lazyToolCatalogCache = null
    return null
  }
  if (!raw || typeof raw !== 'object' || !Array.isArray((raw as { tools?: unknown }).tools)) {
    lazyToolCatalogCache = null
    return null
  }
  const source = raw as {
    count?: unknown
    digestModern?: unknown
    digestLegacy?: unknown
    healedSignature?: unknown
    tools: LazyCatalogTool[]
  }
  if (typeof source.digestModern !== 'string' || typeof source.digestLegacy !== 'string') {
    lazyToolCatalogCache = null
    return null
  }
  const byName = new Map(source.tools.map((tool) => [tool.name, tool]))
  lazyToolCatalogCache = {
    count: typeof source.count === 'number' ? source.count : source.tools.length,
    digestModern: source.digestModern,
    digestLegacy: source.digestLegacy,
    healedSignature: typeof source.healedSignature === 'string' ? source.healedSignature : '',
    tools: source.tools,
    byName,
  }
  return lazyToolCatalogCache
}

/** R603: read-only snapshot of the real tool catalogue for the SEP vote readiness report. */
export interface LazyCatalogReadinessSnapshot {
  available: boolean
  digestModern: string
  digestLegacy: string
  tools: Array<{
    name: string
    outputModern?: Record<string, unknown>
    outputLegacy?: Record<string, unknown>
    annotations?: Record<string, unknown>
  }>
}

export function getLazyToolCatalogSnapshot(): LazyCatalogReadinessSnapshot {
  const catalog = getLazyToolCatalog()
  if (!catalog) {
    return { available: false, digestModern: '', digestLegacy: '', tools: [] }
  }
  return {
    available: true,
    digestModern: catalog.digestModern,
    digestLegacy: catalog.digestLegacy,
    tools: catalog.tools.map((tool) => ({
      name: tool.name,
      ...(tool.outputModern !== undefined ? { outputModern: tool.outputModern } : {}),
      ...(tool.outputLegacy !== undefined ? { outputLegacy: tool.outputLegacy } : {}),
      ...(tool.annotations !== undefined ? { annotations: tool.annotations } : {}),
    })),
  }
}

interface LazyWireDescriptor {
  name: string
  title?: string
  description?: string
  inputSchema: Record<string, unknown>
  outputSchema?: Record<string, unknown>
  annotations?: Record<string, unknown>
  icons?: unknown
  _meta?: Record<string, unknown>
}

function lazyDescriptorFor(tool: LazyCatalogTool, modern: boolean): LazyWireDescriptor {
  const output = modern ? (tool.outputModern ?? tool.outputLegacy) : (tool.outputLegacy ?? tool.outputModern)
  const icons = modern ? (tool.iconsModern ?? tool.iconsLegacy) : (tool.iconsLegacy ?? tool.iconsModern)
  return {
    name: tool.name,
    ...(tool.title !== undefined ? { title: tool.title } : {}),
    ...(tool.description !== undefined ? { description: tool.description } : {}),
    inputSchema: modern ? tool.inputModern : (tool.inputLegacy ?? tool.inputModern),
    ...(output !== undefined ? { outputSchema: output } : {}),
    ...(tool.annotations !== undefined ? { annotations: tool.annotations } : {}),
    ...(icons !== undefined ? { icons } : {}),
    ...(tool.meta !== undefined ? { _meta: tool.meta } : {}),
  }
}

function lazyStubSchema(
  json: Record<string, unknown>,
  validate?: (value: unknown) => Promise<unknown>,
): z.ZodTypeAny {
  const standard = {
    version: 1,
    vendor: 'mcp-aio-lazy',
    validate: validate ?? (async (value: unknown) => ({ value })),
    jsonSchema: {
      input: () => json,
      output: () => json,
    },
  }
  return { '~standard': standard } as unknown as z.ZodTypeAny
}

interface LazySelectedTool {
  tool: LazyCatalogTool
  exposed: boolean
  dispatchable: boolean
  readOnlyBlocked: boolean
  readOnlyHint: boolean
}

interface LazyToolState {
  selected: Map<string, LazySelectedTool>
  ordered: LazySelectedTool[]
  handlerRegistry: Map<string, (...callArgs: unknown[]) => unknown>
  artifacts: Map<string, CachedRegistration>
  dispatchBuilt: Set<string>
  building: Set<string>
  exposedCatalogRegistry: RegisteredToolCatalogEntry[]
  dispatchCatalogRegistry: RegisteredToolCatalogEntry[]
  readOnlyRefusals: Map<string, string>
  toolReadOnlyRegistry: Map<string, boolean>
  buildOptions: Record<string, unknown>
  ensureArtifact: (name: string) => CachedRegistration | undefined
}

const lazyToolStates = new WeakMap<UnifiedStores, Map<string, LazyToolState>>()

/**
 * R560 memory fix: drop the parsed tool catalog and cached tool registrations
 * for a store set (used by a global guard reset, when clients are between
 * sessions). The next tool call rebuilds them on demand.
 */
export function resetLazyToolCaches(stores: UnifiedStores): void {
  lazyToolStates.delete(stores)
  registrationTemplates.delete(stores)
  lazyToolCatalogCache = undefined
  lazyToolCatalogMetaCache = undefined
}

function lazyDiagnostic(message: string): void {
  if (process.env.AGENT_ENV_LAZY_DIAGNOSTICS === '1') {
    process.stderr.write(`[lazy-tools] ${message}\n`)
  }
}

type LazyToolStateOptions =
  | {
      allowedGroups?: string[]
      allowedExtraTools?: string[]
      excludedTools?: string[]
      dispatchableGroups?: string[]
      enableHiddenDispatch?: boolean
      requestIsModern?: boolean
      readOnly?: boolean
    }
  | undefined

function createLazyToolStateSkeleton(options: LazyToolStateOptions): LazyToolState {
  const state: LazyToolState = {
    selected: new Map(),
    ordered: [],
    handlerRegistry: new Map(),
    artifacts: new Map(),
    dispatchBuilt: new Set(),
    building: new Set(),
    exposedCatalogRegistry: [],
    dispatchCatalogRegistry: [],
    readOnlyRefusals: new Map(),
    toolReadOnlyRegistry: new Map(),
    buildOptions: { ...(options ?? {}) },
    ensureArtifact: () => undefined,
  }
  const rawHandlerGet = state.handlerRegistry.get.bind(state.handlerRegistry)
  state.handlerRegistry.has = ((name: string) => {
    const selected = state.selected.get(name)
    return Boolean(selected && selected.dispatchable && !selected.readOnlyBlocked)
  }) as typeof state.handlerRegistry.has
  state.handlerRegistry.get = ((name: string) => {
    const selected = state.selected.get(name)
    if (!selected || !selected.dispatchable || selected.readOnlyBlocked) return undefined
    const existing = rawHandlerGet(name)
    if (existing) return existing
    state.ensureArtifact(name)
    return rawHandlerGet(name)
  }) as typeof state.handlerRegistry.get
  return state
}

function createLazyToolState(
  stores: UnifiedStores,
  catalog: LazyToolCatalog,
  options: LazyToolStateOptions,
  flags: { enableHiddenDispatch: boolean; readOnly: boolean; requestIsModern: boolean },
  existing?: LazyToolState,
): LazyToolState {
  const toolGroupByName = new Map<string, string>()
  for (const entry of TOOL_GROUPS) {
    for (const tool of entry.tools) if (!toolGroupByName.has(tool)) toolGroupByName.set(tool, entry.group)
  }
  const excludedTools = new Set(options?.excludedTools ?? [])
  const exposedTools = options?.allowedGroups
    ? new Set(
        [
          ...TOOL_GROUPS.filter((g) => options.allowedGroups!.includes(g.group)).flatMap((g) => g.tools),
          ...(options.allowedExtraTools ?? []),
        ].filter((tool) => !excludedTools.has(tool)),
      )
    : null
  const allowExposedNativeBridge = !options?.allowedGroups || options.allowedGroups.includes('mcp_bridge')
  const dispatchTools = options?.dispatchableGroups
    ? new Set(
        [
          ...TOOL_GROUPS.filter((g) => options.dispatchableGroups!.includes(g.group)).flatMap((g) => g.tools),
          ...(options.allowedExtraTools ?? []),
        ].filter((tool) => !excludedTools.has(tool)),
      )
    : null
  const allowDispatchNativeBridge = !options?.dispatchableGroups || options.dispatchableGroups.includes('mcp_bridge')
  const allowExposedMacroTools =
    !options?.allowedGroups ||
    options.allowedGroups.includes('optimization_journal') ||
    options.allowedGroups.includes('workflows')
  const allowDispatchMacroTools =
    !options?.dispatchableGroups ||
    options.dispatchableGroups.includes('optimization_journal') ||
    options.dispatchableGroups.includes('workflows')
  const modern = options?.requestIsModern !== false
  const state = existing ?? createLazyToolStateSkeleton(options)

  for (const tool of catalog.tools) {
    const name = tool.name
    const readOnlyHint = tool.annotations?.readOnlyHint === true
    const isNativeBridgeTool = name.startsWith('bridge_')
    const isMacroTool = name.startsWith('macro_') && name !== 'macro_tool_execute'
    const isExposed =
      !exposedTools ||
      exposedTools.has(name) ||
      (isNativeBridgeTool && allowExposedNativeBridge) ||
      (isMacroTool && allowExposedMacroTools)
    const isDispatchable =
      isExposed ||
      (Boolean(flags.enableHiddenDispatch) &&
        (!dispatchTools ||
          dispatchTools.has(name) ||
          (isNativeBridgeTool && allowDispatchNativeBridge) ||
          (isMacroTool && allowDispatchMacroTools)))
    const readOnlyBlocked = flags.readOnly && !readOnlyHint
    state.toolReadOnlyRegistry.set(name, readOnlyHint)
    if (readOnlyBlocked) {
      const hint =
        'The server runs in read-only mode (AGENT_ENV_READONLY=1). Use a tool from tools/list whose annotations.readOnlyHint is true, or ask the operator to turn read-only mode off.'
      state.readOnlyRefusals.set(name, hint)
      state.selected.set(name, { tool, exposed: false, dispatchable: false, readOnlyBlocked: true, readOnlyHint })
      continue
    }
    const selected: LazySelectedTool = {
      tool,
      exposed: isExposed,
      dispatchable: isDispatchable,
      readOnlyBlocked: false,
      readOnlyHint,
    }
    state.selected.set(name, selected)
    state.ordered.push(selected)
    if (!isExposed && !isDispatchable) continue
    const wire = lazyDescriptorFor(tool, modern)
    const group = toolGroupByName.get(name) ?? 'system'
    const entry: RegisteredToolCatalogEntry = {
      name,
      title: wire.title ?? humanTitle(name),
      description: wire.description ?? '',
      inputSchema: wire.inputSchema,
      outputSchema: wire.outputSchema,
      ...(wire.icons ? { icons: wire.icons as RegisteredToolCatalogEntry['icons'] } : {}),
      group,
    }
    if (isExposed) state.exposedCatalogRegistry.push(entry)
    if (isDispatchable) state.dispatchCatalogRegistry.push(entry)
  }
  state.ensureArtifact = (name: string) => ensureLazyToolArtifact(stores, state, name)
  return state
}

function ensureLazyToolArtifact(
  stores: UnifiedStores,
  state: LazyToolState,
  name: string,
): CachedRegistration | undefined {
  const existing = state.artifacts.get(name)
  if (existing) return existing
  if (state.dispatchBuilt.has(name)) return undefined
  const selected = state.selected.get(name)
  if (!selected || selected.readOnlyBlocked || (!selected.exposed && !selected.dispatchable)) return undefined
  if (state.building.has(name)) return undefined
  state.building.add(name)
  try {
    const sink: CachedRegistration[] = []
    buildMcpServerInstance(stores, {
      ...(state.buildOptions as NonNullable<Parameters<typeof buildMcpServerInstance>[1]>),
      onlyTool: name,
      cacheRegistrations: true,
      skipToolsDigest: true,
      lazyArtifactBuild: { state, sink },
    })
    const entry = sink.find((item) => item.name === name)
    if (entry) state.artifacts.set(name, entry)
    const handlerPresent = Map.prototype.has.call(state.handlerRegistry, name)
    if (entry || handlerPresent) {
      state.dispatchBuilt.add(name)
      lazyDiagnostic(`build ${name}`)
    }
    return entry
  } finally {
    state.building.delete(name)
  }
}



function countExposedToolsFromMeta(
  meta: LazyToolCatalogMeta,
  options:
    | {
        allowedGroups?: string[]
        allowedExtraTools?: string[]
        excludedTools?: string[]
      }
    | undefined,
  flags: { readOnly: boolean },
): number {
  const names = meta.names.length > 0 ? meta.names.split(',') : []
  const excludedTools = new Set(options?.excludedTools ?? [])
  const exposedTools = options?.allowedGroups
    ? new Set(
        [
          ...TOOL_GROUPS.filter((g) => options.allowedGroups!.includes(g.group)).flatMap((g) => g.tools),
          ...(options.allowedExtraTools ?? []),
        ].filter((tool) => !excludedTools.has(tool)),
      )
    : null
  const allowExposedNativeBridge = !options?.allowedGroups || options.allowedGroups.includes('mcp_bridge')
  const allowExposedMacroTools =
    !options?.allowedGroups ||
    options.allowedGroups.includes('optimization_journal') ||
    options.allowedGroups.includes('workflows')
  let count = 0
  for (let i = 0; i < names.length; i += 1) {
    const name = names[i]!
    const isNativeBridgeTool = name.startsWith('bridge_')
    const isMacroTool = name.startsWith('macro_') && name !== 'macro_tool_execute'
    const isExposed =
      !exposedTools ||
      exposedTools.has(name) ||
      (isNativeBridgeTool && allowExposedNativeBridge) ||
      (isMacroTool && allowExposedMacroTools)
    if (!isExposed) continue
    if (flags.readOnly && meta.readOnly[i] !== '1') continue
    count += 1
  }
  return count
}

function registerLazyPlaceholders(server: McpServer, lazyState: LazyToolState, modern: boolean): void {
  const register = server.registerTool.bind(server) as unknown as (
    name: string,
    config: unknown,
    handler: (...args: unknown[]) => unknown,
  ) => unknown
  for (const selected of lazyState.ordered) {
    if (!selected.exposed || selected.readOnlyBlocked) continue
    const tool = selected.tool
    const wire = lazyDescriptorFor(tool, modern)
    const outputStub = wire.outputSchema
      ? lazyStubSchema(wire.outputSchema, async (value: unknown) => {
          const entry = lazyState.artifacts.get(tool.name)
          const real =
            entry?.config && typeof entry.config === 'object'
              ? (entry.config as { outputSchema?: unknown }).outputSchema
              : undefined
          if (real && typeof real === 'object' && '~standard' in real) {
            return (real as { '~standard': { validate: (v: unknown) => Promise<unknown> } })['~standard'].validate(value)
          }
          return { value }
        })
      : undefined
    const config = {
      ...(wire.title !== undefined ? { title: wire.title } : {}),
      ...(wire.description !== undefined ? { description: wire.description } : {}),
      inputSchema: lazyStubSchema(wire.inputSchema),
      ...(outputStub ? { outputSchema: outputStub } : {}),
      ...(wire.annotations !== undefined ? { annotations: wire.annotations } : {}),
      ...(wire.icons !== undefined ? { icons: wire.icons } : {}),
      ...(wire._meta !== undefined ? { _meta: wire._meta } : {}),
    }
    const lazyHandler = async (...callArgs: unknown[]) => {
      const entry = lazyState.ensureArtifact(tool.name)
      if (!entry) {
        return {
          isError: true,
          content: [{ type: 'text' as const, text: `Tool "${tool.name}" is not available in this session.` }],
        }
      }
      return (entry.handler as (...args: unknown[]) => unknown)(...callArgs)
    }
    register(tool.name, config, lazyHandler)
  }
}

function registrationCacheKey(
  stores: UnifiedStores,
  options:
    | {
        allowedGroups?: string[]
        allowedExtraTools?: string[]
        excludedTools?: string[]
        dispatchableGroups?: string[]
        enableHiddenDispatch?: boolean
        requestIsModern?: boolean
        guardianOperator?: boolean
        mcpApps?: boolean
        readOnly?: boolean
        enforcePolicyGates?: boolean
        irreversibleGuard?: boolean
        accessMode?: AccessMode
        mrtr?: { profileId: string; tokenId: string | null }
        irreversibleRegistry?: IrreversibleAction[]
      }
    | undefined,
  flags: {
    enableHiddenDispatch: boolean
    readOnly: boolean
    requestIsModern: boolean
  },
): string {
  const macros = stores.patternAnalyzer
    .listCachedMacros()
    .map((macro) => ({
      id: macro.id,
      name: macro.macroName,
      title: macro.title,
      description: macro.description,
      parameters: macro.parameters,
      sequence: macro.sequence,
    }))
  const bridge = stores.bridge.listCached().map((server) => ({
    id: server.id,
    name: server.name,
    enabled: server.enabled,
    exposeNativeTools: server.exposeNativeTools,
    pinStatus: server.pinStatus,
    tools: server.tools.map((tool) => tool.name),
  }))
  return JSON.stringify({
    options: {
      allowedGroups: options?.allowedGroups ?? null,
      allowedExtraTools: options?.allowedExtraTools ?? null,
      excludedTools: options?.excludedTools ?? null,
      dispatchableGroups: options?.dispatchableGroups ?? null,
      enforcePolicyGates: options?.enforcePolicyGates ?? false,
      irreversibleGuard: options?.irreversibleGuard ?? stores.config.irreversibleGuard,
      accessMode: options?.accessMode ?? stores.config.accessMode,
      mrtr: options?.mrtr ?? null,
      irreversibleRegistry: (options?.irreversibleRegistry ?? []).map((action) => action.id ?? action),
      guardianOperator: options?.guardianOperator === true,
      mcpApps: options?.mcpApps ?? null,
      requestIsModern: options?.requestIsModern ?? null,
      readOnly: flags.readOnly,
      enableHiddenDispatch: flags.enableHiddenDispatch,
    },
    config: {
      name: stores.config.name,
      version: stores.config.version,
      home: stores.config.home,
      readOnly: stores.config.readOnly,
      maxOutputChars: stores.config.maxOutputChars,
      inferenceTimeoutMs: stores.config.inferenceTimeoutMs,
    },
    macros,
    bridge,
    healed: stores.mcpValueBooster.cachedHealedDocSignature(),
  })
}

export async function prepareAgentHome(cfg: Config = config): Promise<void> {
  await Promise.all([
    ensureDir(cfg.home),
    ensureDir(cfg.memoryDir),
    ensureDir(cfg.skillsDir),
    ensureDir(cfg.sandboxDir),
    ensureDir(cfg.tracesDir),
    ensureDir(cfg.handoversDir),
    ensureDir(cfg.snapshotsDir ?? `${cfg.home}/snapshots`),
    ensureDir(cfg.appsDir),
    ensureDir(cfg.browserDir),
    ensureDir(cfg.sourcesCacheDir),
    ensureDir(cfg.databasesDir),
    ensureDir(cfg.artifactsDir ?? join(cfg.home, 'artifacts')),
  ])
}

export async function createUnifiedStores(
  cfg: Config = config,
  options?: {
    allowLocalBridge?: boolean
    allowLocalInference?: boolean
    upstreams?: UpstreamStoreOptions
    startupPhase?: (phase: 'home' | 'migration' | 'setup' | 'init' | 'integrity') => void
  },
): Promise<UnifiedStores> {
  await prepareAgentHome(cfg)
  options?.startupPhase?.('home')
  // Move every store forward before a store reads it. A home from a newer
  // release throws here, before anything is written.
  await migrateAgentHome(cfg.home)
  options?.startupPhase?.('migration')
  const memory = new MemoryStore(cfg.memoryDir)
  const skills = new SkillStore(cfg.skillsDir)
  const handovers = new HandoverStore(cfg.handoversDir)
  const resume = new ResumeStore(join(cfg.home, 'resume.json'))
  const events = new EventStore(join(cfg.home, 'events'))
  await events.init()
  const feedback = new FeedbackStore(join(cfg.home, 'feedback.jsonl'))
  const promptHistory = new PromptHistoryStore(cfg.promptHistoryFile, {
    enabled: cfg.promptHistoryEnabled,
    maxBytes: cfg.promptHistoryMaxBytes,
  })
  const contextOptimizer = new ContextOptimizerStore(cfg.contextOptimizerFile)
  const contextPack = new ContextPackStore(cfg.contextPackStateFile)
  const instincts = new InstinctStore(cfg.instinctsFile, {
    enabled: cfg.instinctsEnabled === true,
    sharedAcrossAgents: cfg.instinctsShared === true,
  })
  const traces = new TraceStore(cfg.tracesDir, cfg.traceRetention, {
    maxEntries: cfg.traceCacheMaxEntries,
    maxBytes: cfg.traceCacheMaxBytes,
    ttlMs: cfg.traceCacheTtlMs,
  })
  const usageLearningFile = process.env.AGENT_ENV_USAGE_LEARNING_FILE?.trim()
    ? cfg.usageLearningFile
    : join(cfg.home, 'usage-learning.json')
  const usageLearning = new UsageLearningStore(usageLearningFile, {
    enabled: cfg.usageLearning !== false,
    ranking: cfg.usageRanking !== false,
    rankingWeight: cfg.usageRankingWeight ?? 4,
    decayHalfLifeMs: cfg.usageRankingDecayMs ?? 7 * 24 * 3600_000,
    ttlMs: cfg.usageLearningTtlMs ?? 30 * 24 * 3600_000,
    maxBytes: cfg.usageLearningMaxBytes ?? 262_144,
    pinLimit: cfg.usagePinLimit ?? 5,
    hints: cfg.usageHints !== false,
    hintMinObservations: cfg.usageHintMinObservations ?? 5,
    hintLeadRatio: cfg.usageHintLeadRatio ?? 1.5,
    taskGapMs: cfg.usageTaskGapMs ?? 5 * 60_000,
    searchHint: cfg.usageSearchHint !== false,
    searchHintMinCalls: cfg.usageSearchHintMinCalls ?? 3,
    searchHintTokenRatio: cfg.usageSearchHintTokenRatio ?? 1,
    scope: cfg.usageLearningScope ?? 'global',
    callerWarmupObservations: cfg.usageLearningWarmupObservations ?? 5,
    maxCallerSpaces: cfg.usageLearningMaxCallers ?? 32,
  }, {
    searchSession: () => mcpRequestStateStorage.getStore()?.usageSessionId,
    callerId: () => mcpRequestStateStorage.getStore()?.tokenId ?? mcpRequestStateStorage.getStore()?.callerId ?? null,
  })
  const skillGate = createLazyServiceProxy<SkillGateService>('skillGate', async () => {
    const mod = await import('./store/skill-gate.js')
    const instance = new mod.SkillGateService(
      cfg.skillGateFile,
      traces,
      skills,
      skillGateThresholdsFromConfig(cfg),
      { perCallTokens: cfg.tokenBudgetPerCall },
    )
    instance.setEventHandler(async (input) => {
      await events.record(input).catch(() => undefined)
    })
    await instance.init()
    return instance
  }, { properties: { filePath: cfg.skillGateFile } })
  const tokens = new TokenStore(cfg.tokensFile)
  const tokenBudgets = new TokenBudgetStore(cfg.tokenBudgetStateFile ?? join(cfg.home, 'token-budget-state.json'))
  const toolDescriptionGate = new ToolDescriptionGateStore(join(cfg.home, 'tool-description-gate.json'))
  const configAudit = new ConfigAuditStore(join(cfg.home, 'config-audit.jsonl'))
  const runtimeSettings = new RuntimeSettingsStore(join(cfg.home, 'runtime-settings.json'))
  const configAuditKeyring = new ConfigAuditKeyringStore(join(cfg.home, 'config-audit-keyring.json'))
  const observabilityFeedback = new ObservabilityFeedbackStore(join(cfg.home, 'observability-feedback.json'))
  const observabilityTasks = createLazyServiceProxy<ObservabilityTaskStore>('observabilityTasks', async () => {
    const mod = await import('./store/observability-tasks.js')
    const instance = new mod.ObservabilityTaskStore(join(cfg.home, 'observability-tasks.json'), {
      maxBytes: cfg.observabilityTaskArchiveMaxBytes,
      maxFiles: cfg.observabilityTaskArchiveMaxFiles,
      onRotate: async (rotation) => {
        await events.record({
          name: 'observability.retention.archive.rotated',
          ownerId: null,
          data: {
            reason: rotation.reason,
            archiveDir: rotation.archiveDir,
            maxBytes: rotation.limits.maxBytes,
            maxFiles: rotation.limits.maxFiles,
            filesBefore: rotation.filesBefore,
            filesAfter: rotation.filesAfter,
            bytesBefore: rotation.bytesBefore,
            bytesAfter: rotation.bytesAfter,
            createdFile: rotation.createdFile ?? 'none',
            removedCount: rotation.removedFiles.length,
            removedFiles: rotation.removedFiles.map((file) => ({ file: file.file, bytes: file.bytes, entries: file.entries, reason: file.reason })),
            removedFileList: rotation.removedFiles.map((file) => file.file).join(','),
          },
        }).catch(() => undefined)
      },
    })
    await instance.init()
    return instance
  })
  const tokenLoopGuard = new TokenLoopGuard(cfg.home)
  const bridgePolicyStore = new BridgePolicyStore(cfg.home)
  const teamMemoryGovernanceStore = new TeamMemoryGovernanceStore(cfg.home)
  const outputGuardrailStore = new OutputGuardrailStore(cfg.home)
  const gatewayCache = new GatewayResponseCache(cfg.home, { maxEntriesPerCaller: cfg.ownerCacheLimit })
  const webhooks = new WebhookService(events, tokens)
  const appStore = new AppStore(cfg.appsFile)
  const apps = new AppsManager(cfg, appStore)
  const agentControl = new AgentControlStore(join(cfg.home, 'agents.json'))
  const sources = new SourceStore(cfg.sourcesFile, cfg.sourcesCacheDir, defaultSources(cfg))
  const tasks = new TaskStore(cfg.tasksFile)
  const planningNotebook = new PlanningNotebookStore(join(cfg.home, 'planning-notebook.json'))
  const secrets = new SecretStore(cfg.secretsFile, cfg.secretKey)
  const graph = new GraphStore(cfg.graphFile, cfg.embeddingsFile)
  const policies = new PolicyStore(cfg.policiesFile, cfg.approvalsFile)
  const consents = new ConsentStore(cfg.consentsFile)
  const taskJobs = new TaskJobStore(join(cfg.home, 'tasks'))
  taskJobs.setEventHandler(async (input) => {
    await events.record(input).catch(() => undefined)
  })
  // A task left working by a dead process is closed here, before any server
  // can answer `working` for a run that will never report again.
  await taskJobs.init()
  const reflections = new ReflectionStore(cfg.reflectionsFile)
  const evals = new EvalStore(cfg.evalsFile)
  const runs = new RunStore(cfg.runsFile, async (run, history) => {
    const id = run.accountingAgentId
    if (!id) return
    const agent = await agentControl.getAgent(id).catch(() => {
      throw new RunAdmissionError('AGENT_USAGE_UNAVAILABLE')
    })
    if (!agent || agent.id !== id) throw new RunAdmissionError('AGENT_NOT_FOUND')
    if (agent.status !== 'enabled') throw new RunAdmissionError('AGENT_DISABLED')
    if (agent.limits.maxTasksPerDay === null && agent.limits.maxCostUsd === null) return
    const status = await checkDailyLimits(agent, {
      runs: { listForActivity: async () => history },
      costLedger: () => costAttribution.activityHistory(),
    }, Date.parse(run.createdAt)).catch(() => {
      throw new RunAdmissionError('AGENT_USAGE_UNAVAILABLE')
    })
    if (!status.allowed) throw new RunAdmissionError('AGENT_LIMIT_EXCEEDED', status.resetsAt)
  })
  const snapshots = new SnapshotStore(cfg.snapshotsDir ?? `${cfg.home}/snapshots`, cfg.secretKey)
  const sandboxes = new SandboxStore(cfg)
  const pagesStore = new CloudflarePagesStore(cfg.pagesDeploymentsFile)
  const pages = createLazyServiceProxy<CloudflarePagesService>('pages', async () => {
    const mod = await import('./cloudflare/pages.js')
    return new mod.CloudflarePagesService(cfg, secrets, pagesStore)
  })
  const git = createLazyServiceProxy<GitService>('git', async () => {
    const mod = await import('./git/service.js')
    return new mod.GitService(cfg)
  })
  const sqlite = new SqliteStore(cfg.databasesDir)
  const bridge = new McpBridgeService(cfg, secrets, {
    allowLoopback: options?.allowLocalBridge,
  })
  const upstreams = new UpstreamStore(cfg, options?.upstreams)
  // R358: read the upstream file in the background; startup never waits on it
  // and this store opens no network connection. R361 test options only change
  // DNS/transport/clock; production uses the defaults.
  upstreams.start()
  const inference = createLazyServiceProxy<InferenceProviderStore>('inference', async () => {
    const mod = await import('./store/inference.js')
    const instance = new mod.InferenceProviderStore(cfg, secrets, {
      allowLoopback: options?.allowLocalInference,
    })
    await instance.init()
    return instance
  })
  const rag = createLazyServiceProxy<RagStore>('rag', async () => {
    const mod = await import('./store/rag.js')
    const instance = new mod.RagStore(cfg.ragIndexFile, cfg)
    await instance.init()
    return instance
  })
  const workflows = new WorkflowStore(cfg.workflowsFile)
  const prompts = new PromptStore(cfg.promptsFile)
  const processes = new ProcessManager(cfg)
  const automations = new AutomationStore(cfg.automationsFile)
  const browserSessions = createLazyServiceProxy<InteractiveBrowserManager>('browserSessions', async () => {
    const mod = await import('./browser/cdp.js')
    return new mod.InteractiveBrowserManager(cfg)
  })
  const orchestrator = createLazyServiceProxy<OrchestratorStore>('orchestrator', async () => {
    const mod = await import('./store/orchestrator.js')
    const instance = new mod.OrchestratorStore(cfg.orchestratorFile ?? join(cfg.home, 'orchestrator.json'))
    await instance.init()
    return instance
  })
  const collaborations = new CollaborationStore(cfg.collaborationsFile ?? join(cfg.home, 'collaborations.json'))
  const interactionLogs = new InteractionLogStore(cfg.interactionLogsFile ?? join(cfg.home, 'interaction-logs.json'))
  const dojoScheduler = new DojoScheduleStore(cfg.dojoSchedulesFile ?? join(cfg.home, 'dojo-schedules.json'))
  const goals = createLazyServiceProxy<GoalStore>('goals', async () => {
    const mod = await import('./store/goals.js')
    const instance = new mod.GoalStore(cfg.goalsFile ?? join(cfg.home, 'goals.json'))
    await instance.init()
    return instance
  })
  const artifacts = new ArtifactSpillStore(cfg.artifactsDir ?? join(cfg.home, 'artifacts'), {
    ttlMs: cfg.artifactTtlMs,
    maxArtifactBytes: cfg.artifactMaxBytes,
    maxTotalBytes: cfg.artifactMaxStoreBytes,
    maxEntries: cfg.artifactMaxEntries,
    onEvent: async (input) => {
      await events.record(input).catch(() => undefined)
    },
  })
  const contextGuard = new ContextGuardService(cfg.guardConfigFile ?? join(cfg.home, 'context-guard.json'), artifacts, {
    maxSessions: cfg.contextGuardMaxSessions,
    maxFailuresPerSession: cfg.contextGuardMaxFailures,
    maxCacheEntriesPerSession: cfg.contextGuardCacheMaxEntries,
    maxCacheBytesPerSession: cfg.contextGuardCacheMaxBytes,
    maxCacheBytesTotal: cfg.contextGuardCacheMaxTotalBytes,
    recentEvents: cfg.contextGuardRecentEvents,
    sessionTtlMs: cfg.contextGuardSessionTtlMs,
  })
  const optimizationJournal = new OptimizationJournalStore(join(cfg.home, 'optimization-journal.json'))
  const continuousImprovement = createLazyServiceProxy<ContinuousImprovementStore>('continuousImprovement', async () => {
    const mod = await import('./store/continuous-improvement.js')
    const instance = new mod.ContinuousImprovementStore(join(cfg.home, 'improvement', 'experiments.json'), {
      workspaceDir: cfg.workspaceDir,
    })
    await instance.init()
    return instance
  })
  const skillPruning = new SkillPruningEngine()
  const resourceGovernor = new GlobalResourceGovernor(join(cfg.home, 'resource-governor.json'))
  const patternAnalyzer = new AgentPatternAnalyzerStore(join(cfg.home, 'pattern-analyzer.json'))
  const roiEngine = createLazyServiceProxy<RoiTelemetryAndCacheStore>('roiEngine', async () => {
    const mod = await import('./store/roi-engine.js')
    const instance = new mod.RoiTelemetryAndCacheStore(join(cfg.home, 'roi-engine.json'))
    await instance.init()
    return instance
  })
  const teamSkillMatrix = createLazyServiceProxy<TeamSkillMatrixStore>('teamSkillMatrix', async () => {
    const mod = await import('./store/team-skill-matrix.js')
    const instance = new mod.TeamSkillMatrixStore(join(cfg.home, 'team-skill-matrix.json'))
    await instance.init()
    return instance
  })
  const mcpValueBooster = new McpValueBoosterStore(join(cfg.home, 'mcp-value-booster.json'))
  const knowledgeVault = createLazyServiceProxy<KnowledgeVaultStore>('knowledgeVault', async () => {
    const mod = await import('./store/cost-attribution-vault.js')
    return new mod.KnowledgeVaultStore(cfg.home)
  })
  const costAttribution = createLazyServiceProxy<AgentCostAttributionStore>('costAttribution', async () => {
    const mod = await import('./store/cost-attribution-vault.js')
    return new mod.AgentCostAttributionStore(cfg.home)
  })
  const resourceNotifications = createLazyServiceProxy<ResourceNotificationStore>('resourceNotifications', async () => {
    const mod = await import('./store/resource-notifications-setup.js')
    const instance = new mod.ResourceNotificationStore(cfg.home)
    await instance.init()
    return instance
  })
  const agentSetup = createLazyServiceProxy<AgentSetupAssistantStore>('agentSetup', async () => {
    const mod = await import('./store/resource-notifications-setup.js')
    const instance = new mod.AgentSetupAssistantStore(cfg.home)
    await instance.init()
    return instance
  })
  const dojoTemplates = new DojoTemplateLibraryStore(cfg.home)
  const dojoComparison = createLazyServiceProxy<DojoComparisonService>('dojoComparison', async () => {
    const mod = await import('./store/dojo-comparison-guardian.js')
    return new mod.DojoComparisonService()
  })
  const healthGuardian = createLazyServiceProxy<AgentHealthGuardianStore>('healthGuardian', async () => {
    const mod = await import('./store/dojo-comparison-guardian.js')
    const instance = new mod.AgentHealthGuardianStore(cfg.home, runs)
    await instance.init()
    return instance
  })
  // R559: load the efficiency hub only when a route or tool first uses it.
  const efficiencyHub = createLazyServiceProxy<AgentEfficiencyHubStore>('efficiencyHub', async () => {
    const mod = await import('./store/agent-efficiency-hub.js')
    const instance = new mod.AgentEfficiencyHubStore(cfg.home)
    await instance.init()
    return instance
  })
  const dojoMultimodalDrift = createLazyServiceProxy<DojoMultimodalDriftStore>('dojoMultimodalDrift', async () => {
    const mod = await import('./store/dojo-multimodal-drift.js')
    const instance = new mod.DojoMultimodalDriftStore(cfg.home)
    await instance.init()
    return instance
  })
  const sweeperPrioritizer = createLazyServiceProxy<SweeperAndPrioritizerStore>('sweeperPrioritizer', async () => {
    const mod = await import('./store/sweeper-prioritizer.js')
    const instance = new mod.SweeperAndPrioritizerStore(cfg.home)
    await instance.init()
    return instance
  })
  const complianceBrainstorming = createLazyServiceProxy<ComplianceAndBrainstormingStore>('complianceBrainstorming', async () => {
    const mod = await import('./store/compliance-brainstorming.js')
    const instance = new mod.ComplianceAndBrainstormingStore(join(cfg.home, 'compliance-brainstorming.json'))
    await instance.init()
    return instance
  })
  // R558: the coordination hub is a large route/tool-only module (about 280 KB).
  // Load it and initialise its file on the first method call instead of at boot.
  const coordinationHubPath = join(cfg.home, 'agent-coordination-hub.json')
  let coordinationHubInstance: AgentCoordinationAndEnvHubStore | null = null
  let coordinationHubInitPromise: Promise<AgentCoordinationAndEnvHubStore> | null = null
  const loadCoordinationHub = (): Promise<AgentCoordinationAndEnvHubStore> => {
    if (coordinationHubInstance) return Promise.resolve(coordinationHubInstance)
    if (!coordinationHubInitPromise) {
      coordinationHubInitPromise = import('./store/agent-coordination-hub.js').then(async (mod) => {
        const instance = new mod.AgentCoordinationAndEnvHubStore(coordinationHubPath)
        await instance.init()
        coordinationHubInstance = instance
        return instance
      })
    }
    return coordinationHubInitPromise
  }
  const coordinationHub = new Proxy({} as AgentCoordinationAndEnvHubStore, {
    get(_target, prop) {
      if (prop === 'then') return undefined
      return async (...args: unknown[]) => {
        const instance = await loadCoordinationHub()
        const value = (instance as unknown as Record<PropertyKey, unknown>)[prop]
        if (typeof value !== 'function') {
          throw new Error(`coordinationHub.${String(prop)} is not a function`)
        }
        return value.apply(instance, args)
      }
    },
  })
  const fileReadCache = new FileReadSessionCache()

  options?.startupPhase?.('setup')
  await Promise.all([
    memory.init(),
    skills.init(),
    handovers.init(),
    resume.init(),
    traces.init(),
    usageLearning.init(),
    observabilityFeedback.init(),
    feedback.init(),
    promptHistory.init(),
    contextOptimizer.init(),
    contextPack.init(),
    instincts.init(),
    tokens.init(),
    toolDescriptionGate.init(),
    configAudit.init(),
    runtimeSettings.init(),
    configAuditKeyring.init(),
    appStore.init(),
    agentControl.init(),
    pagesStore.init(),
    sqlite.init(),
    bridge.init(),
    workflows.init(),
    prompts.init(),
    automations.init(),
    sources.init(),
    tasks.init(),
    secrets.init(),
    graph.init(),
    policies.init(),
    consents.init(),
    reflections.init(),
    evals.init(),
    runs.init(),
    // R349: snapshot signing-key setup is lazy; scanCorruption() stays at startup.
    sandboxes.init(),
    collaborations.init(),
    interactionLogs.init(),
    dojoScheduler.init(),
    artifacts.init(),
    contextGuard.init(),
    optimizationJournal.init(),
    resourceGovernor.init(),
    patternAnalyzer.init(),
    mcpValueBooster.init(),
    dojoTemplates.init(),
    planningNotebook.init(),
  ])
  options?.startupPhase?.('init')

  // One read of every per-record store at startup: an unreadable record moves
  // to quarantine now, before a write could overwrite it, and the log says how
  // many records are affected and which keys they had.
  const startupOutcomes = new OutcomeStore(cfg.outcomesFile)
  await startupOutcomes.init()
  await Promise.all([
    memory.scanCorruption(),
    handovers.scanCorruption(),
    snapshots.scanCorruption(),
    artifacts.scanCorruption(),
    startupOutcomes.scanCorruption(),
  ])
  options?.startupPhase?.('integrity')
  const startupCorrupt = corruptionSummary()
  if (startupCorrupt.count > 0 && !loggedQuarantineHomes.has(cfg.home)) {
    loggedQuarantineHomes.add(cfg.home)
    process.stderr.write(`[agent-env-mcp] ${describeQuarantineForLog()}\n`)
  }
  // R551: scan installed skill descriptions into the same baseline and pending
  // queue as tools, resources and prompts.
  for (const skill of await skills.list().catch(() => [])) {
    toolDescriptionGate.inspectSubject({
      subjectKind: 'skill',
      subject: skill.slug,
      description: skill.description,
    })
  }

  return {
    config: cfg,
    memory,
    skills,
    handovers,
    traces,
    usageLearning,
    skillGate,
    feedback,
    promptHistory,
    contextOptimizer,
    contextPack,
    instincts,
    events,
    webhooks,
    tokens,
    tokenBudgets,
    toolDescriptionGate,
    configAudit,
    runtimeSettings,
    configAuditKeyring,
    observabilityFeedback,
    observabilityTasks,
    tokenLoopGuard,
    bridgePolicyStore,
    teamMemoryGovernanceStore,
    outputGuardrailStore,
    gatewayCache,
    appStore,
    apps,
    agentControl,
    pagesStore,
    pages,
    git,
    sqlite,
    bridge,
    upstreams,
    inference,
    rag,
    workflows,
    prompts,
    processes,
    automations,
    browserSessions,
    sources,
    tasks,
    planningNotebook,
    resume,
    secrets,
    graph,
    policies,
    consents,
    taskJobs,
    reflections,
    evals,
    runs,
    snapshots,
    sandboxes,
    orchestrator,
    collaborations,
    interactionLogs,
    dojoScheduler,
    goals,
    artifacts,
    fileReadCache,
    contextGuard,
    optimizationJournal,
    continuousImprovement,
    skillPruning,
    resourceGovernor,
    patternAnalyzer,
    roiEngine,
    teamSkillMatrix,
    mcpValueBooster,
    costAttribution,
    knowledgeVault,
    resourceNotifications,
    agentSetup,
    dojoTemplates,
    dojoComparison,
    healthGuardian,
    efficiencyHub,
    dojoMultimodalDrift,
    sweeperPrioritizer,
    complianceBrainstorming,
    coordinationHub,
  }
}

interface PatchableMcpServer {
  registerTool: (name: string, toolConfig: unknown, handler: (...callArgs: unknown[]) => unknown) => unknown
}

/**
 * Point 4: every limit the validator enforces is readable in the schema, and the
 * field description says it in words. The keys come from zod, the sentence is
 * added here, so a new `.min()` needs no second edit.
 */
const CONSTRAINT_KEYS: Array<[string, (value: number) => string]> = [
  ['minLength', (v) => `Minimum length: ${v}.`],
  ['maxLength', (v) => `Maximum length: ${v}.`],
  ['minItems', (v) => `Minimum items: ${v}.`],
  ['maxItems', (v) => `Maximum items: ${v}.`],
  ['minimum', (v) => `Minimum value: ${v}.`],
  ['maximum', (v) => `Maximum value: ${v}.`],
]

function annotateSchemaConstraints(node: unknown): void {
  if (!node || typeof node !== 'object') return
  const record = node as Record<string, unknown>
  const sentences = CONSTRAINT_KEYS.filter(([key]) => typeof record[key] === 'number').map(([key, say]) =>
    say(record[key] as number),
  )
  if (sentences.length > 0) {
    const current = typeof record.description === 'string' ? record.description.trim() : ''
    const missing = sentences.filter((sentence) => !current.includes(sentence))
    if (missing.length > 0) {
      record.description = current ? `${current} ${missing.join(' ')}` : missing.join(' ')
    }
  }
  for (const key of ['properties', 'patternProperties', '$defs', 'definitions']) {
    const group = record[key]
    if (group && typeof group === 'object' && !Array.isArray(group)) {
      for (const child of Object.values(group as Record<string, unknown>)) annotateSchemaConstraints(child)
    }
  }
  for (const key of ['items', 'additionalProperties', 'not', 'if', 'then', 'else', 'contains']) {
    annotateSchemaConstraints(record[key])
  }
  for (const key of ['anyOf', 'oneOf', 'allOf', 'prefixItems']) {
    const list = record[key]
    if (Array.isArray(list)) list.forEach((entry) => annotateSchemaConstraints(entry))
  }
}

function makeObjectSchemasStrict(node: unknown): void {
  if (!node || typeof node !== 'object') return
  const record = node as Record<string, unknown>
  if (
    record.type === 'object' &&
    record.properties &&
    typeof record.properties === 'object' &&
    !Array.isArray(record.properties) &&
    record.additionalProperties === undefined
  ) {
    record.additionalProperties = false
  }
  for (const key of ['properties', 'patternProperties', '$defs', 'definitions']) {
    const group = record[key]
    if (group && typeof group === 'object' && !Array.isArray(group)) {
      for (const child of Object.values(group as Record<string, unknown>)) makeObjectSchemasStrict(child)
    }
  }
  for (const key of ['items', 'additionalProperties', 'not', 'if', 'then', 'else', 'contains']) {
    makeObjectSchemasStrict(record[key])
  }
  for (const key of ['anyOf', 'oneOf', 'allOf', 'prefixItems']) {
    const list = record[key]
    if (Array.isArray(list)) list.forEach((entry) => makeObjectSchemasStrict(entry))
  }
}

function annotatedJsonSchema(
  schema: z.ZodTypeAny,
  io: 'input' | 'output',
  target?: string,
  decorate?: (json: Record<string, unknown>) => Record<string, unknown>,
): Record<string, unknown> {
  try {
    const json = z.toJSONSchema(schema, {
      unrepresentable: 'any',
      io,
      ...(target ? { target: target as never } : {}),
    }) as Record<string, unknown>
    annotateSchemaConstraints(json)
    // Roadmap P8: the `x-mcp-header` declarations belong to the advertised
    // schema only; the validator above still sees the plain zod shape.
    return decorate ? decorate(json) : json
  } catch {
    return {}
  }
}

/**
 * Cheap check for a plain zod object: the same count `schemaNeedsFold` takes
 * from the JSON schema, without running the whole JSON schema conversion on
 * every tool registration. Non-object wrappers fall back to the conversion.
 */
function zodSchemaNeedsFold(schema: z.ZodTypeAny): boolean | null {
  const def = (schema as unknown as { _zod?: { def?: { type?: string; shape?: unknown } }; _def?: { type?: string; shape?: unknown } })._zod?.def ??
    (schema as unknown as { _zod?: { def?: { type?: string; shape?: unknown } }; _def?: { type?: string; shape?: unknown } })._def
  if (!def || def.type !== 'object' || !def.shape) return null
  const shape = typeof def.shape === 'function' ? (def.shape as () => Record<string, unknown>)() : (def.shape as Record<string, unknown>)
  if (!shape || typeof shape !== 'object' || Array.isArray(shape)) return null
  return Object.keys(shape).length > 8
}

function toSafeJsonSchema(schema: unknown): Record<string, unknown> | undefined {
  if (!schema || typeof schema !== 'object') return undefined
  if ('_zod' in schema || '_def' in schema) {
    try {
      const json = z.toJSONSchema(schema as z.ZodTypeAny, {
        unrepresentable: 'any',
      }) as Record<string, unknown>
      annotateSchemaConstraints(json)
      return json
    } catch {
      return undefined
    }
  }
  return schema as Record<string, unknown>
}

/**
 * The SDK validates arguments before our handler runs and answers with a plain
 * `Input validation error: ...` string. That is a third error format. The
 * schema is wrapped so the SDK always accepts the call, the real schema is
 * checked here, and the refusal uses the one shape every tool uses:
 * `{ ok: false, code: "INVALID_ARGUMENTS", message, hint }` with the fields to
 * fix named in the message and the hint.
 */
function lenientSchema(
  schema: z.ZodTypeAny,
  decorate?: (json: Record<string, unknown>) => Record<string, unknown>,
): z.ZodTypeAny {
  const pass = async (value: unknown) => value
  const standard = (schema as unknown as { '~standard'?: Record<string, unknown> })['~standard']
  const jsonCache = new Map<string, Record<string, unknown>>()
  const inputJson = (target?: string): Record<string, unknown> => {
    const key = `in:${target ?? ''}`
    let json = jsonCache.get(key)
    if (!json) {
      json = annotatedJsonSchema(schema, 'input', target, decorate)
      jsonCache.set(key, json)
    }
    return json
  }
  const outputJson = (target?: string): Record<string, unknown> => {
    const key = `out:${target ?? ''}`
    let json = jsonCache.get(key)
    if (!json) {
      json = annotatedJsonSchema(schema, 'output', target)
      jsonCache.set(key, json)
    }
    return json
  }
  return new Proxy(schema, {
    get(target, prop, receiver) {
      // The SDK validates through the Standard Schema interface, not through
      // zod's own methods, so both have to accept the call.
      if (prop === '~standard') {
        // The SDK reads the JSON form through `~standard.jsonSchema` (zod 4.2+).
        // Both entries answer with the annotated schema, so the limits reach the
        // client whichever path the SDK takes.
        return {
          ...(standard ?? {}),
          validate: async (value: unknown) => ({ value }),
          // `~standard.jsonSchema` is a pair keyed by `io`, not one function.
          jsonSchema: {
            input: (options?: { target?: string }) => inputJson(options?.target),
            output: (options?: { target?: string }) => outputJson(options?.target),
          },
        }
      }
      // The SDK asks the schema for its JSON form when it builds tools/list. The
      // answer is generated by zod, then every limit gets its sentence, so the
      // agent reads the constraint before it calls the tool.
      if (prop === 'toJSONSchema') {
        return () => {
          const key = 'plain'
          let json = jsonCache.get(key)
          if (!json) {
            try {
              json = z.toJSONSchema(schema, {
                unrepresentable: 'any',
              }) as Record<string, unknown>
              annotateSchemaConstraints(json)
              json = decorate ? decorate(json) : json
            } catch {
              json = {}
            }
            jsonCache.set(key, json)
          }
          return json
        }
      }
      if (prop === 'safeParseAsync') return async (value: unknown) => ({ success: true, data: value })
      if (prop === 'parseAsync') return pass
      if (prop === 'safeParse') return (value: unknown) => ({ success: true, data: value })
      if (prop === 'parse') return (value: unknown) => value
      return Reflect.get(target, prop, receiver)
    },
  })
}

function zodDef(schema: unknown): Record<string, unknown> | null {
  if (!schema || typeof schema !== 'object') return null
  const holder = schema as { _zod?: { def?: Record<string, unknown> }; _def?: Record<string, unknown> }
  return holder._zod?.def ?? holder._def ?? null
}

function zodShape(schema: unknown): Record<string, z.ZodTypeAny> | null {
  const def = zodDef(schema)
  if (!def || def.type !== 'object' || !def.shape) return null
  const shape = typeof def.shape === 'function' ? (def.shape as () => unknown)() : def.shape
  if (!shape || typeof shape !== 'object' || Array.isArray(shape)) return null
  return shape as Record<string, z.ZodTypeAny>
}

/** Short type name for the `Try: field: type.` sentence. */
function zodFieldType(schema: unknown): string {
  let def = zodDef(schema)
  for (let depth = 0; def && depth < 4; depth += 1) {
    if (def.type === 'optional' || def.type === 'default' || def.type === 'nullable' || def.type === 'catch') {
      def = zodDef(def.innerType)
      continue
    }
    break
  }
  switch (def?.type) {
    case 'string':
      return 'string'
    case 'number':
    case 'bigint':
      return 'number'
    case 'boolean':
      return 'boolean'
    case 'array':
      return 'array'
    case 'object':
    case 'record':
      return 'object'
    case 'enum':
    case 'literal':
      return 'enum'
    default:
      return 'value'
  }
}

/**
 * R69: one short correction sentence for a missing or unknown argument. It
 * names only schema fields and types, never a value from the caller.
 */
function argumentSuggestion(
  schema: unknown,
  issues: z.ZodIssue[],
  rawInput: unknown,
): string | null {
  const shape = zodShape(schema)
  if (!shape) return null
  const fields = Object.keys(shape)
  const suggested = (field: string): string => `Try: ${field}: ${zodFieldType(shape[field])}.`
  if (rawInput && typeof rawInput === 'object' && !Array.isArray(rawInput)) {
    for (const key of Object.keys(rawInput as Record<string, unknown>)) {
      if (key in shape) continue
      const near = nearestFieldName(key, fields)
      if (near) return suggested(near)
    }
  }
  for (const issue of issues) {
    const field = typeof issue.path[0] === 'string' ? issue.path[0] : null
    if (!field || !(field in shape)) continue
    if (isMissingIssue(issue)) return suggested(field)
  }
  for (const issue of issues) {
    const field = typeof issue.path[0] === 'string' ? issue.path[0] : null
    if (!field || !(field in shape)) continue
    if (issue.code === 'invalid_type') return suggested(field)
  }
  return null
}

function isMissingIssue(issue: z.ZodIssue): boolean {
  if (issue.code !== 'invalid_type') return false
  const received = (issue as { received?: string }).received
  return received === 'undefined' || /received undefined/i.test(issue.message)
}

function recordValidationFailure(
  store: UsageLearningStore | undefined,
  name: string,
  issues: z.ZodIssue[],
  rawInput: unknown,
  hinted: boolean,
  missingRequired = false,
): void {
  if (!store) return
  const hasMissing = missingRequired || issues.some(isMissingIssue)
  const hasWrongType = issues.some(
    (issue) => issue.code === 'invalid_type' && !isMissingIssue(issue),
  )
  const kind = hasMissing ? 'missing_field' : hasWrongType ? 'wrong_type' : 'invalid_arguments'
  let queryClass: string | null = null
  if (name === 'tool_search' && rawInput && typeof rawInput === 'object' && !Array.isArray(rawInput)) {
    const query = (rawInput as Record<string, unknown>).query
    if (isCheckedSearch(query)) queryClass = usageQueryClass(query)
  }
  store.recordFailure({ kind, tool: name, queryClass, hinted })
}

function invalidArguments(
  name: string,
  issues: z.ZodIssue[],
  options?: { store?: UsageLearningStore; schema?: unknown; rawInput?: unknown; missingRequired?: boolean },
): ToolTextResult {
  const shown = issues.slice(0, 5)
  const fields = [...new Set(shown.map((issue) => issue.path.join('.') || 'args'))]
  const required = [
    ...new Set(
      shown
        .filter(isMissingIssue)
        .map((issue) => issue.path.join('.') || 'args'),
    ),
  ]
  const detail = shown.map((issue) => `${issue.path.join('.') || 'args'}: ${issue.message}`).join('; ')
  const suggestion = argumentSuggestion(options?.schema, shown, options?.rawInput)
  const hint = MESSAGES.invalidArgumentsHint(fields, required)
  recordValidationFailure(options?.store, name, shown, options?.rawInput, Boolean(suggestion), options?.missingRequired)
  return failCode(
    'INVALID_ARGUMENTS',
    MESSAGES.invalidArgumentsTitle(name, detail),
    suggestion ? `${hint} ${MESSAGES.invalidArgumentsTry(suggestion)}` : hint,
  )
}

function installPolicyGuardAndFilter(
  server: McpServer,
  stores: UnifiedStores,
  options: {
    sessionId: string
    agent: string
    runId?: string | null
    enforcePolicyGates: boolean
    allowedGroups?: string[]
    allowedExtraTools?: string[]
    excludedTools?: string[]
    dispatchableGroups?: string[]
    enableHiddenDispatch?: boolean
    maxInlineOutputChars?: number | null
    largeResultsMode?: 'artifact' | 'complete' | null
    artifactOperator?: boolean
    onApprovalRequired?: (approvalId: string, tool: string, reason: string) => Promise<void> | void
    irreversibleGuard?: boolean
    accessMode?: AccessMode
    irreversibleRegistry?: IrreversibleAction[]
    /** Who this server answers for: the call fingerprint names both. */
    mrtr?: { profileId: string; tokenId: string | null }
    /** R114: out-of-band approval id from the HTTP header. */
    oobApprovalId?: string | null
    /** Present when this server may answer a long tool with a task. */
    taskJobs?: TaskJobStore
    outcomes?: OutcomeStore
    handlerRegistry?: Map<string, (...callArgs: unknown[]) => unknown>
    exposedCatalogRegistry?: RegisteredToolCatalogEntry[]
    dispatchCatalogRegistry?: RegisteredToolCatalogEntry[]
    /** R5 part 2: read-only mode (AGENT_ENV_READONLY=1). */
    readOnly?: boolean
    /** Names of tools hidden and refused in read-only mode, with their hint. */
    readOnlyRefusals?: Map<string, string>
    /** readOnlyHint of every known tool; the progressive-auth gate reads it. */
    toolReadOnlyRegistry?: Map<string, boolean>
    /** R159: per-session subscribed URIs when no console request state is present. */
    subscribedResourceUris?: Set<string>
    /** R164: sender for notifications/resources/list_changed on this server. */
    onResourceListChanged?: () => void | Promise<void>
    /** R170: sender for notifications/tools/list_changed on this server. */
    onToolsListChanged?: () => void | Promise<void>
    /** Canonical definitions of the registered tools, hashed into toolsDigest. */
    toolDefinitionRegistry?: ToolDefinitionForDigest[]
    /**
     * Roadmap P8: the 2026-07-28 fields (`icons`, `x-mcp-header`) are only
     * emitted for a caller that speaks that revision. `undefined` keeps them,
     * because stdio negotiates on its own; the console passes `false` for the
     * 2025 exchange so that era sees exactly what it saw before.
     */
    requestIsModern?: boolean
    /** R8c: idempotency key for a write call (HTTP Idempotency-Key header). */
    idempotencyKey?: string | null
    /** R8c: caller identity for idempotency deduplication. */
    callerId?: string | null
    /** R8c: shared execution policy; defaults to the service for this home. */
    resilience?: ResilienceService
    /** R9: token budget and profile label for nested dispatch tracing. */
    tokenBudget?: TokenBudgetSettings
    traceProfile?: string
    /** Cache the expensive tool registration result across HTTP requests. */
    cacheRegistrations?: boolean
    registrationSink?: CachedRegistration[]
    /** R13: the lazy catalogue already holds the full list of tools. */
    catalogPrepopulated?: boolean
    /** R550: internal catalogue builds do not run the public call gate. */
    internalCatalog?: boolean
  },
): void {
  if (options.cacheRegistrations) {
    const initial = options
    options = new Proxy(initial, {
      get(target, prop, receiver) {
        const state = mcpRequestStateStorage.getStore()
        if (state && typeof prop === 'string' && DYNAMIC_OPTION_KEYS.has(prop) && prop in state) {
          return (state as unknown as Record<string, unknown>)[prop]
        }
        return Reflect.get(target, prop, receiver)
      },
    })
  }
  const resilience = options.resilience ?? getResilienceService(stores.config)
  const tokenBudget = options.tokenBudget ?? tokenBudgetFromConfig(stores.config)
  const traceProfile = options.traceProfile ?? options.mrtr?.profileId ?? 'stdio'
  const toolGroupByName = new Map<string, string>()
  const groupToolsByName = new Map<string, string[]>()
  for (const entry of TOOL_GROUPS) {
    groupToolsByName.set(entry.group, entry.tools)
    for (const tool of entry.tools) if (!toolGroupByName.has(tool)) toolGroupByName.set(tool, entry.group)
  }
  const surfaceOutputTools = new Set<string>(SURFACE_OUTPUT_TOOLS)
  const otel = otelConfigFrom(stores.config)
  const modernFields = options.requestIsModern !== false
  const excludedTools = new Set(options.excludedTools ?? [])
  const exposedTools = options.allowedGroups
    ? new Set(
        [
          ...TOOL_GROUPS.filter((g) => options.allowedGroups!.includes(g.group)).flatMap((g) => g.tools),
          ...(options.allowedExtraTools ?? []),
        ].filter((tool) => !excludedTools.has(tool)),
      )
    : null
  const allowExposedNativeBridge = !options.allowedGroups || options.allowedGroups.includes('mcp_bridge')

  const dispatchTools = options.dispatchableGroups
    ? new Set(
        [
          ...TOOL_GROUPS.filter((g) => options.dispatchableGroups!.includes(g.group)).flatMap((g) => g.tools),
          ...(options.allowedExtraTools ?? []),
        ].filter((tool) => !excludedTools.has(tool)),
      )
    : null
  const allowDispatchNativeBridge = !options.dispatchableGroups || options.dispatchableGroups.includes('mcp_bridge')

  const allowExposedMacroTools =
    !options.allowedGroups ||
    options.allowedGroups.includes('optimization_journal') ||
    options.allowedGroups.includes('workflows')
  const allowDispatchMacroTools =
    !options.dispatchableGroups ||
    options.dispatchableGroups.includes('optimization_journal') ||
    options.dispatchableGroups.includes('workflows')

  const target = server as unknown as PatchableMcpServer
  const original = target.registerTool.bind(server)
  const knownToolNamesForGate = TOOL_GROUPS.flatMap((entry) => entry.tools)

  target.registerTool = (name, toolConfig, handler) => {
    // Roadmap P8: a name outside the 2026-07-28 rule never reaches a client.
    // The audit is the same code the release test runs over the whole list.
    const nameCheck = auditToolNames([name]).rows[0]
    if (nameCheck && !nameCheck.valid) {
      process.stderr.write(`[agent-env-mcp] tool "${name}" is not registered: ${nameCheck.problem}.\n`)
      return undefined
    }
    const config = toolConfig as { inputSchema?: unknown } | undefined
    const realSchema = config?.inputSchema
    let sourceZodSchema: z.ZodTypeAny | null = null
    let strictJsonSchema: Record<string, unknown> | null = null
    let requiredInputs: string[] | undefined
    let foldsOptions = false
    if (realSchema && typeof realSchema === 'object' && 'safeParse' in (realSchema as object)) {
      const schema = realSchema as z.ZodTypeAny
      sourceZodSchema = schema
      try {
        const rawJson = z.toJSONSchema(schema, { unrepresentable: 'any' }) as Record<string, unknown>
        makeObjectSchemasStrict(rawJson)
        strictJsonSchema = rawJson
      } catch {
        strictJsonSchema = null
      }
      const fastFold = zodSchemaNeedsFold(schema)
      if (fastFold !== null) {
        foldsOptions = fastFold
      } else {
        try {
          const initialJson = z.toJSONSchema(schema, { unrepresentable: 'any' }) as Record<string, unknown>
          foldsOptions = schemaNeedsFold(initialJson)
        } catch {
          foldsOptions = false
        }
      }
      const decorate = (json: Record<string, unknown>) => {
        // R2: fold optional/excess parameters into `options` for every caller.
        const folded = foldToolInputSchema(json)
        // R4 contract: an advertised object input schema closes unknown keys.
        makeObjectSchemasStrict(folded)
        // Roadmap P8: the routing header is a property of the advertised schema.
        // A 2025 caller never sees it, and a declaration the spec would reject is
        // dropped here, before `tools/list` could carry it.
        return modernFields
          ? withHeaderDeclarations(name, folded, (message) =>
              process.stderr.write(`[agent-env-mcp] ${message}\n`),
            )
          : folded
      }
      toolConfig = {
        ...(config as object),
        inputSchema: lenientSchema(schema, decorate),
      }
      const inner = handler
      handler = async (...callArgs: unknown[]) => {
        const rawInput = normalizeSurfaceArgs(callArgs[0] ?? {}, foldsOptions)
        // R502: refuse an oversized argument object before validation or the handler.
        const argBytes = measureToolArguments(rawInput)
        const argLimit = toolArgumentLimitBytes()
        if (argBytes > argLimit) {
          return failCode(
            'ARGUMENTS_TOO_LARGE',
            `Arguments for "${name}" are ${argBytes} bytes, above the ${argLimit} byte limit.`,
            'Send a smaller argument object: split the content into files or chunks, or raise AGENT_ENV_MAX_TOOL_ARG_BYTES up to 16777216.',
          )
        }
        if (strictJsonSchema) {
          const unknownKey = findUnknownArgument(rawInput, strictJsonSchema)
          if (unknownKey) {
            const segments = unknownKey.split('.')
            const issue = {
              code: 'unrecognized_keys',
              keys: [segments[segments.length - 1]!],
              path: segments.map((segment) => (/^\d+$/.test(segment) ? Number(segment) : segment)),
              message: `Unrecognized key: "${segments[segments.length - 1]}"`,
            } as unknown as z.ZodIssue
            // The strict guard runs before Zod can report a missing field.
            // Use input requirements so defaulted fields do not count as missing.
            if (!requiredInputs) {
              const required = annotatedJsonSchema(schema, 'input').required
              requiredInputs = Array.isArray(required) ? required.filter((key): key is string => typeof key === 'string') : []
            }
            // A misspelled name also leaves its field missing: name both in the message.
            const known = schema.safeParse(rawInput)
            return invalidArguments(name, [issue, ...(known.success ? [] : known.error.issues)], {
              missingRequired: requiredInputs.some((key) => !Object.prototype.hasOwnProperty.call(rawInput, key)),
              store: stores.usageLearning,
              schema,
              rawInput,
            })
          }
        }
        const parsed = schema.safeParse(rawInput)
        if (!parsed.success) {
          const missing = [
            ...new Set(
              parsed.error.issues
                .filter(
                  (issue) =>
                    issue.code === 'invalid_type' &&
                    issue.path.length === 1 &&
                    typeof issue.path[0] === 'string' &&
                    (rawInput as Record<string, unknown>)[issue.path[0]] === undefined,
                )
                .map((issue) => issue.path[0] as string),
            ),
          ]
          if (missing.length === 1) {
            const elicited = await maybeElicitMissingField({
              tool: name,
              args: rawInput,
              missingField: missing[0]!,
              ctx: callArgs[1] as ServerContext | undefined,
              home: stores.config.home,
              profileId: options.mrtr?.profileId ?? 'stdio',
              tokenId: options.mrtr?.tokenId ?? null,
            })
            if (elicited.kind === 'response') return elicited.response as unknown as ToolTextResult
            if (elicited.kind === 'resolved') {
              const retried = schema.safeParse(elicited.args)
              if (retried.success) return inner(retried.data, ...callArgs.slice(1))
            }
          }
          return invalidArguments(name, parsed.error.issues, {
            store: stores.usageLearning,
            schema,
            rawInput,
          })
        }
        return inner(parsed.data, ...callArgs.slice(1))
      }
    }
    const isNativeBridgeTool = name.startsWith('bridge_')
    const isMacroTool = name.startsWith('macro_') && name !== 'macro_tool_execute'
    const isExposed =
      !exposedTools ||
      exposedTools.has(name) ||
      (isNativeBridgeTool && allowExposedNativeBridge) ||
      (isMacroTool && allowExposedMacroTools)
    const isDispatchable =
      isExposed ||
      (Boolean(options.enableHiddenDispatch) &&
        (!dispatchTools ||
          dispatchTools.has(name) ||
          (isNativeBridgeTool && allowDispatchNativeBridge) ||
          (isMacroTool && allowDispatchMacroTools)))

    if (!isExposed && !isDispatchable) {
      return undefined
    }

    let catalogEntry: RegisteredToolCatalogEntry | null = null
    let zodSchema: z.ZodTypeAny | null = null
    let readOnlyHint = false
    let idempotentHint = false
    let toolGroupForPolicy = 'system'
    let effectiveToolConfig: unknown = toolConfig
    let effectiveOutputSchema: z.ZodTypeAny | undefined
    let validationOutputSchema: z.ZodTypeAny | undefined
    let toolDescriptionForGate = ''
    let toolGateMetadata: ToolDefinitionMetadata | undefined
    if (toolConfig && typeof toolConfig === 'object') {
      const cfg = toolConfig as {
        title?: string
        description?: string
        inputSchema?: unknown
        outputSchema?: unknown
        annotations?: {
          readOnlyHint?: boolean
          destructiveHint?: boolean
          idempotentHint?: boolean
          openWorldHint?: boolean
        }
      }
      readOnlyHint = cfg.annotations?.readOnlyHint === true
      idempotentHint = cfg.annotations?.idempotentHint === true
      if (sourceZodSchema) {
        zodSchema = sourceZodSchema
      } else if (
        cfg.inputSchema &&
        typeof cfg.inputSchema === 'object' &&
        ('_zod' in cfg.inputSchema || '_def' in cfg.inputSchema)
      ) {
        zodSchema = cfg.inputSchema as z.ZodTypeAny
      }
      const healedDoc = stores.mcpValueBooster.getCachedHealedDocstring(name)
      const rawDescription = healedDoc?.enrichedDescription ?? (typeof cfg.description === 'string' ? cfg.description : '')
      // Roadmap P8: a title is a short label a person reads, so a tool without
      // one gets one built from its name instead of showing `fs_read` twice.
      const declaredTitle = typeof cfg.title === 'string' ? cfg.title.trim() : ''
      const title = declaredTitle && declaredTitle !== name ? declaredTitle : humanTitle(name)
      const group = toolGroupByName.get(name) ?? 'system'
      toolGroupForPolicy = group
      const rawOutputSchema = cfg.outputSchema as
        | (z.ZodTypeAny & { __mcpAioOriginalOutputSchema?: z.ZodTypeAny; __mcpAioValidationSchema?: z.ZodTypeAny })
        | undefined
      const originalOutputSchema = rawOutputSchema?.__mcpAioOriginalOutputSchema ?? rawOutputSchema
      effectiveOutputSchema = (originalOutputSchema ??
        (surfaceOutputTools.has(name)
          ? surfaceOutputSchemaFor(name as never)
          : readOnlyHint
            ? readOnlyResultSchema
            : undefined)) as z.ZodTypeAny | undefined
      // R549: SDK output validation for non-read-only tools accepts both the
      // normal result and the generic dry-run preview. The wrapper advertises
      // the original JSON schema, so tools/list, digests and token budgets do
      // not change.
      validationOutputSchema =
        rawOutputSchema?.__mcpAioValidationSchema ??
        (effectiveOutputSchema && !readOnlyHint && typeof (effectiveOutputSchema as { or?: unknown }).or === 'function'
          ? effectiveOutputSchema.or(dryRunPreviewSchema())
          : effectiveOutputSchema)
      const effectiveDescription = surfaceDescriptionFor({
        name,
        baseDescription: rawDescription,
        readOnlyHint: cfg.annotations?.readOnlyHint,
        destructiveHint: cfg.annotations?.destructiveHint,
        idempotentHint: cfg.annotations?.idempotentHint,
        openWorldHint: cfg.annotations?.openWorldHint,
        hasOutputSchema: Boolean(effectiveOutputSchema),
        siblings: groupToolsByName.get(group) ?? [],
      })
      toolDescriptionForGate = effectiveDescription
      const icons = modernFields ? groupIcons(group) : undefined
      // R116: a paid tool shows its maximum price, currency and validity period
      // in `_meta.paid` before the call. With the switch off (default) nothing
      // is read and every tool definition stays as before.
      const paidPrice = stores.config.paidToolsEnabled ? paidPriceFor(stores.config.paidToolsFile, name) : null
      const existingMeta = (cfg as { _meta?: Record<string, unknown> })._meta
      effectiveToolConfig = {
        ...cfg,
        title,
        description: effectiveDescription,
        ...(icons ? { icons } : {}),
        ...(effectiveOutputSchema ? { outputSchema: effectiveOutputSchema } : {}),
        ...(paidPrice
          ? { _meta: { ...(existingMeta ?? {}), paid: priceMetadata(paidPrice) } }
          : {}),
      }
      let catalogInputSchema: Record<string, unknown> | undefined
      let catalogInputReady = false
      const getCatalogInputSchema = (): Record<string, unknown> | undefined => {
        if (!catalogInputReady) {
          catalogInputReady = true
          catalogInputSchema = toSafeJsonSchema(cfg.inputSchema)
          if (catalogInputSchema) makeObjectSchemasStrict(catalogInputSchema)
        }
        return catalogInputSchema
      }
      let catalogOutputSchema: Record<string, unknown> | undefined
      let catalogOutputReady = false
      const getCatalogOutputSchema = (): Record<string, unknown> | undefined => {
        if (!catalogOutputReady) {
          catalogOutputReady = true
          catalogOutputSchema = toSafeJsonSchema(effectiveOutputSchema)
        }
        return catalogOutputSchema
      }
      catalogEntry = {
        name,
        title,
        description: effectiveDescription,
        get inputSchema() {
          return getCatalogInputSchema()
        },
        get outputSchema() {
          return getCatalogOutputSchema()
        },
        ...(icons ? { icons } : {}),
        group,
      }
      // R581: bind the approval gate to the complete registered definition,
      // not just its description. Schemas are the same JSON schema objects the
      // catalogue exposes; the flag decides whether the digest uses them.
      toolGateMetadata = {
        title,
        annotations: cfg.annotations ?? {},
        inputSchema: catalogEntry.inputSchema ?? null,
        outputSchema: catalogEntry.outputSchema ?? null,
      }
      if (!options.internalCatalog) {
        stores.toolDescriptionGate.inspectRegistration(
          name,
          effectiveDescription,
          knownToolNamesForGate,
          toolGateMetadata,
        )
      }
    }

    options.toolReadOnlyRegistry?.set(name, readOnlyHint)
    // R5 part 2: read-only mode is enforced at the source. A tool that is not
    // annotated readOnlyHint=true is never registered, so it cannot appear in
    // tools/list or be reached through tool_dispatch/code_mode_exec. Its name
    // is kept in readOnlyRefusals so tools/call answers with READ_ONLY_MODE and
    // a hint instead of a bare "not found".
    if (options.readOnly && !readOnlyHint) {
      const hint =
        'The server runs in read-only mode (AGENT_ENV_READONLY=1). Use a tool from tools/list whose annotations.readOnlyHint is true, or ask the operator to turn read-only mode off.'
      options.readOnlyRefusals?.set(name, hint)
      if (isDispatchable && options.handlerRegistry) {
        options.handlerRegistry.set(name, async () =>
          failCode('READ_ONLY_MODE', `Tool "${name}" is disabled because the server runs in read-only mode (AGENT_ENV_READONLY=1).`, hint),
        )
      }
      return undefined
    }
    if (catalogEntry && !options.catalogPrepopulated) {
      if (isExposed) {
        options.exposedCatalogRegistry?.push(catalogEntry)
        const cfgForDigest = toolConfig && typeof toolConfig === 'object' ? (toolConfig as { annotations?: Record<string, unknown> }) : null
        const definitionEntry: ToolDefinitionForDigest = {
          name,
          description: catalogEntry.description,
          annotations: cfgForDigest?.annotations ?? {},
          get inputSchema() {
            return catalogEntry?.inputSchema ?? {}
          },
          get outputSchema() {
            return catalogEntry?.outputSchema
          },
        }
        options.toolDefinitionRegistry?.push(definitionEntry)
      }
      if (isDispatchable) {
        options.dispatchCatalogRegistry?.push(catalogEntry)
      }
    }

    const isWorkspaceWriteTool = name === 'fs_write' || name === 'fs_edit' || name === 'fs_delete'
    const isGatewayMetaTool = name === 'tool_dispatch' || name === 'code_mode_exec'
    const guardedAnnotations = (toolConfig as { annotations?: DryRunAnnotations } | undefined)?.annotations
    const guardedNativeDryRun = Boolean(
      strictJsonSchema &&
        typeof strictJsonSchema === 'object' &&
        (strictJsonSchema.properties as Record<string, unknown> | undefined)?.['dryRun'] !== undefined,
    )
    const guarded = async (...callArgs: unknown[]) => {
      const normalizedInput = normalizeSurfaceArgs(callArgs[0], foldsOptions)
      const guardedArgs = foldsOptions ? [normalizedInput, ...callArgs.slice(1)] : callArgs
      let rawArgs = (normalizedInput && typeof normalizedInput === 'object' ? normalizedInput : {}) as Record<string, unknown>
      // R550: a new or changed tool description blocks calls until an operator
      // explicitly approves it; log-only mode records the alert and allows.
      if (!options.internalCatalog) {
        const gate = await stores.toolDescriptionGate.inspectCall({
          tool: name,
          description: toolDescriptionForGate,
          metadata: toolGateMetadata,
          arguments: rawArgs,
          sessionId: mcpRequestStateStorage.getStore()?.sessionId ?? options.sessionId,
          tokenId: mcpRequestStateStorage.getStore()?.tokenId ?? options.mrtr?.tokenId ?? null,
          agent: mcpRequestStateStorage.getStore()?.agent ?? options.agent,
        })
        const gateMetering = {
          result: gate.action === 'block' ? 'denied' : 'allowed',
          tool: name,
          reason: gate.reason,
          descriptionHash: gate.hash,
          mode: gate.mode,
          findings: gate.findings.map((finding) => finding.class),
          ...(gate.metadataScan
            ? {
                metadataScan: {
                  suspicious: gate.metadataScan.suspicious,
                  fieldsScanned: gate.metadataScan.fieldsScanned,
                  classes: gate.metadataScan.classes,
                  findings: gate.metadataScan.findings.slice(0, 10).map((finding) => ({
                    class: finding.class,
                    severity: finding.severity,
                    field: finding.field ?? null,
                    reason: finding.reason.slice(0, 160),
                  })),
                },
              }
            : {}),
        }
        setCurrentToolGateMetering(gateMetering)
        if (gate.action === 'block') {
          const headerFields = currentMcpHeaderFields()
          // R589: every blocked call with a mismatching definition hash lands
          // in the configuration audit trail (fail closed, no silent refusal).
          await stores.configAudit
            .record({
              actor: mcpRequestStateStorage.getStore()?.tokenId ?? 'mcp-client',
              actorRole: 'client',
              category: 'trusted_description',
              action: 'call_blocked',
              target: name,
              before: {
                approvedHash: gate.pending?.previousHash ?? null,
                description: gate.pending?.previousDescription ?? null,
                subjectKind: gate.subjectKind ?? 'tool',
              },
              after: {
                blocked: true,
                hash: gate.hash,
                definitionHash: gate.hash,
                reason: gate.reason,
                mode: gate.mode,
                changedFields: gate.pending?.changedFields ?? [],
                findings: gate.findings.map((finding) => ({ class: finding.class, severity: finding.severity, field: finding.field ?? null })),
              },
              note: gate.message.slice(0, 500),
            })
            .catch(() => undefined)
          writeLog({
            level: 'warning',
            msg: `tools/call tool description gate: tool=${name} result=TOOL_DESCRIPTION_APPROVAL_REQUIRED reason=${gate.reason} mode=${gate.mode}`,
            method: 'tools/call',
            tool: name,
            durationMs: 0,
            status: 'error',
          })
          stores.traces.record({
            sessionId: mcpRequestStateStorage.getStore()?.sessionId ?? options.sessionId,
            agent: mcpRequestStateStorage.getStore()?.agent ?? options.agent,
            tokenId: mcpRequestStateStorage.getStore()?.tokenId ?? options.mrtr?.tokenId ?? null,
            kind: 'tool',
            tool: name,
            status: 'error',
            durationMs: 0,
            error: 'TOOL_DESCRIPTION_APPROVAL_REQUIRED',
            outputChars: 0,
            outputBytes: 0,
            tokens: 0,
            resultTokens: 0,
            tokensMeasured: false,
            tokenizer: 'none',
            tokenizerVersion: 'none',
            tokenEstimateReason: 'call refused by tool description approval gate before execution; no payload was measured',
            profile: options.mrtr?.profileId ?? 'stdio',
            meta: {
              ...userLanguageTraceFields(currentUserLanguage()),
              ...headerFields,
              toolDescriptionGate: gateMetering,
            },
          })
          const subjectKind = gate.subjectKind ?? 'tool'
          const subject = gate.subject ?? name
          const refusalBody = {
            ok: false,
            code: 'TOOL_DESCRIPTION_APPROVAL_REQUIRED',
            message: gate.message,
            hint: gate.hint,
            tool: subject,
            subject,
            subjectKind,
            objectKind: subjectKind,
            reason: gate.reason,
            descriptionHash: gate.hash,
            definitionHash: gate.hash,
            approvedHash: gate.pending?.previousHash ?? null,
            changedFields: gate.pending?.changedFields ?? [],
            findings: gate.findings,
            ...(gate.metadataScan ? { metadataScan: gate.metadataScan } : {}),
            mode: gate.mode,
            arguments: rawArgs,
            invocation: gate.pending?.invocation ?? null,
            pending: gate.pending
              ? {
                  kind: gate.pending.kind,
                  subjectKind,
                  objectKind: subjectKind,
                  subject,
                  detectedAt: gate.pending.detectedAt,
                  previousHash: gate.pending.previousHash,
                  previousDescription: gate.pending.previousDescription,
                }
              : null,
          }
          return {
            isError: true,
            content: [{ type: 'text', text: JSON.stringify(refusalBody, null, 2) }],
          }
        }
      }
      // R551: skill descriptions use the same gate when a skill is read or an
      // existing skill is updated with a changed description.
      if (name === 'skill_read' || name === 'skill_create') {
        const skillName = typeof rawArgs.name === 'string' ? rawArgs.name.trim() : ''
        if (skillName) {
          const existingSkill = skillName.startsWith('skill://')
            ? null
            : await stores.skills.read(name === 'skill_read' ? skillName : slugify(skillName, 'skill')).catch(() => null)
          if (existingSkill) {
            const skillDescription = name === 'skill_create' && typeof rawArgs.description === 'string'
              ? rawArgs.description
              : existingSkill.description
            if (skillDescription !== existingSkill.description || name === 'skill_read') {
              const skillGate = await stores.toolDescriptionGate.inspectCall({
                tool: existingSkill.slug,
                subjectKind: 'skill',
                subject: existingSkill.slug,
                description: skillDescription,
                arguments: rawArgs,
                sessionId: mcpRequestStateStorage.getStore()?.sessionId ?? options.sessionId,
                tokenId: mcpRequestStateStorage.getStore()?.tokenId ?? options.mrtr?.tokenId ?? null,
                agent: mcpRequestStateStorage.getStore()?.agent ?? options.agent,
              })
              if (skillGate.action === 'block') {
                const subjectKind = 'skill'
                const refusalBody = {
                  ok: false,
                  code: 'TOOL_DESCRIPTION_APPROVAL_REQUIRED',
                  message: skillGate.message,
                  hint: skillGate.hint,
                  tool: existingSkill.slug,
                  subject: existingSkill.slug,
                  subjectKind,
                  objectKind: subjectKind,
                  reason: skillGate.reason,
                  descriptionHash: skillGate.hash,
                  findings: skillGate.findings,
                  mode: skillGate.mode,
                  arguments: rawArgs,
                  invocation: skillGate.pending?.invocation ?? null,
                  pending: skillGate.pending
                    ? {
                        kind: skillGate.pending.kind,
                        subjectKind,
                        objectKind: subjectKind,
                        subject: existingSkill.slug,
                        detectedAt: skillGate.pending.detectedAt,
                        previousHash: skillGate.pending.previousHash,
                        previousDescription: skillGate.pending.previousDescription,
                      }
                    : null,
                }
                writeLog({
                  level: 'warning',
                  msg: `tools/call description gate: subjectKind=skill subject=${existingSkill.slug} result=TOOL_DESCRIPTION_APPROVAL_REQUIRED reason=${skillGate.reason} mode=${skillGate.mode}`,
                  method: 'tools/call',
                  tool: name,
                  durationMs: 0,
                  status: 'error',
                })
                return {
                  isError: true,
                  content: [{ type: 'text', text: JSON.stringify(refusalBody, null, 2) }],
                }
              }
            }
          }
        }
      }
      // R549: every non-read-only tool without a native dryRun field has the
      // universal dry-run path. This runs before validation, policy, approval,
      // irreversible guard and the handler, so no state can change.
      if (toolNeedsDryRun(guardedAnnotations) && !guardedNativeDryRun) {
        if (hasDryRunRequest(rawArgs)) {
          return okJson(buildDryRunPreview(name, rawArgs, guardedAnnotations))
        }
        if (hasDryRunFalse(rawArgs)) {
          rawArgs = stripDryRunArg(rawArgs) as Record<string, unknown>
        }
      }
      // The handler context carries the era envelope and the MRTR driver fields.
      const ctx = callArgs[1] as ServerContext | undefined
      // R302 / T81: one read-only guard for every App/UI path. Every direct
      // tools/call and every projected call (tool_dispatch, code_mode_exec,
      // mcp.call, mcp.callProjected) reaches this wrapper, so a write or side
      // effect in an App/UI context is refused here with a fixed error that
      // never includes argument values.
      const appOnlyRefusal = appOnlyToolRefusal({
        tool: name,
        toolConfig,
        requestMeta: envelopeOfContext(ctx),
      })
      if (appOnlyRefusal) return appOnlyRefusal
      // R480: an app-context call to a model-only tool is refused before any
      // policy, approval, audit or handler work (GHSA-6977-jcvm-w66h).
      const appVisibilityDenial = appVisibilityRefusal({
        tool: name,
        toolConfig,
        requestMeta: envelopeOfContext(ctx),
      })
      if (appVisibilityDenial) return appVisibilityDenial
      const uiHostRefusal = uiHostGuardRefusal({
        tool: name,
        args: rawArgs,
        readOnlyHint,
        toolConfig,
        requestMeta: envelopeOfContext(ctx),
      })
      if (uiHostRefusal) return uiHostRefusal
      // A confirmation already answered by the person at the client is the
      // approval the policy gate would otherwise ask for again.
      let confirmedByMrtr = false

      // One registry for the actions that cannot be undone. This runs before
      // any handler, so no tool can be reached around it.
      if (options.irreversibleGuard) {
        const verdict = await guardIrreversibleCall({
          tool: name,
          args: rawArgs,
          consents: stores.consents,
          outcomes: options.outcomes,
          accessMode: options.accessMode ?? stores.config.accessMode,
          sessionId: options.sessionId,
          agent: options.agent,
          registry: options.irreversibleRegistry,
        })
        if (!verdict.allowed) {
          // Roadmap P4: in the modern era a missing consent becomes a
          // confirmation round-trip, not a refusal. R114: with the out-of-band
          // switch on, a requestable refusal returns APPROVAL_PENDING with an
          // id or consumes an approved id; non-requestable reasons keep the
          // refusal. A preview never waits for consent.
          let confirmed = false
          if (!verdict.preview) {
            const approvalId =
              approvalIdFromEnvelope(envelopeOfContext(ctx)) ?? options.oobApprovalId ?? null
            const oob = await handleOutOfBandRefusal({
              action: verdict.action,
              reason: verdict.reason,
              tool: name,
              args: rawArgs,
              paramsHash: (verdict.response.structuredContent as { paramsDigest?: string } | undefined)?.paramsDigest ?? '',
              profileId: options.mrtr?.profileId ?? 'stdio',
              tokenId: options.mrtr?.tokenId ?? null,
              sessionId: options.sessionId,
              agent: options.agent,
              consentsFile: stores.config.consentsFile,
              config: stores.config,
              approvalId,
              onApprovalEvent: async (event) => {
                await stores.events.record(event).catch(() => undefined)
              },
            })
            if (oob.kind === 'execute') {
              confirmed = true
              confirmedByMrtr = true
            } else if (oob.kind === 'response') {
              return oob.response
            }
          }
          if (!confirmed && !verdict.preview) {
            const outcome = await maybeMrtrConfirmation({
              tool: name,
              args: rawArgs,
              action: verdict.action,
              reason: verdict.reason,
              ctx,
              profileId: options.mrtr?.profileId ?? 'stdio',
              tokenId: options.mrtr?.tokenId ?? null,
              home: stores.config.home,
            })
            if (outcome.kind === 'execute') {
              confirmed = true
              confirmedByMrtr = true
            } else if (outcome.kind === 'response') {
              return attachMrtrDenial(outcome.response as ToolTextResult, verdict.action)
            }
          }
          if (!confirmed) return verdict.response
        }
      }

      // Exclusive Multi-Agent Write-Path Lease Guard (always active when an orchestration project enforces leases)
      if (isWorkspaceWriteTool && rawArgs.scope !== 'sandbox' && typeof rawArgs.path === 'string') {
        const leaseCheck = await stores.orchestrator.checkWriteAccess({
          path: rawArgs.path,
          sessionId: options.sessionId,
          agent: options.agent,
          tool: name,
        })
        if (!leaseCheck.allowed) {
          return fail(
            leaseCheck.reason ?? `Path "${rawArgs.path}" is under the exclusive write lock of another agent.`,
            'Ask the owner to hand over the path with orchestrator_handoff or work inside your assigned space.',
          )
        }
      }

      if (options.enforcePolicyGates) {
        const evaluation = await stores.policies.evaluateToolCall(name, rawArgs)
        if (evaluation.action === 'deny') {
          const refusal = fail(`The security policy blocked the call to tool "${name}".`, evaluation.rule.description)
          return attachAuthorizationDenial(
            refusal,
            makeAuthorizationDenial({
              code: 'POLICY_DENIED',
              reason: 'policy_denied',
              requestable: false,
              retryable: false,
              approvable: false,
              actionId: evaluation.rule.id,
              paramsDigest: evaluation.paramsHash,
              legacyCode: 'TOOL_ERROR',
              remediation: {
                hint: 'The active policy rule denies this tool; ask the operator to review the rule. Do not retry the same call.',
                command: null,
                url: null,
              },
            }),
          )
        }
        // A deny still denies; only the approval step is already answered by
        // the confirmation the person gave at the client.
        if (evaluation.action === 'require_approval' && !confirmedByMrtr) {
          const check = await stores.policies.verifyAndConsumeApproval({
            sessionId: options.sessionId,
            tool: name,
            args: rawArgs,
          })
          if (!check.ok) {
            const req = await stores.policies.createApprovalRequest({
              runId: options.runId ?? null,
              sessionId: options.sessionId,
              agent: options.agent,
              tool: name,
              args: rawArgs,
              riskLevel: evaluation.riskLevel,
              reason: evaluation.rule.description,
            })
            if (options.onApprovalRequired) {
              await options.onApprovalRequired(req.id, name, evaluation.rule.description)
            }
            const refusal = fail(
              `APPROVAL_REQUIRED:${req.id} — Operation "${name}" requires operator approval (${evaluation.riskLevel} risk).`,
              `Request ${req.id} awaits a decision in the approval gate (parameter digest: ${req.paramsHash.slice(0, 12)}).`,
            )
            return attachAuthorizationDenial(
              refusal,
              makeAuthorizationDenial({
                code: 'POLICY_APPROVAL_REQUIRED',
                reason: 'policy_approval_required',
                requestable: true,
                retryable: true,
                approvable: true,
                requestId: req.id,
                approvalId: req.id,
                actionId: evaluation.rule.id,
                paramsDigest: req.paramsHash,
                status: 'pending',
                legacyCode: 'APPROVAL_REQUIRED',
                remediation: {
                  hint: `Approve request ${req.id} in the approval gate, then retry the same call.`,
                  command: null,
                  url: `/api/approvals/${req.id}/decide`,
                },
              }),
            )
          }
        }
      }

      // Context Guard Pre-Check: Loop Breaker & Read-Only Session Cache (skip gateway meta-wrappers; inner dispatched tools are guarded directly)
      if (!isGatewayMetaTool) {
        const pre = stores.contextGuard.checkBeforeToolCall({
          sessionId: options.sessionId,
          agent: options.agent,
          tool: name,
          args: rawArgs,
          readOnlyHint,
        })
        if (pre.action === 'block_loop') {
          return fail(pre.message, pre.hint)
        }
        if (pre.action === 'cache_hit') {
          return pre.result
        }
      }

      // R116: paid tools pass a preflight before any handler runs. A refusal
      // returns here, so no network request is sent; the switch off or a tool
      // outside the catalog is an ordinary unpaid call.
      const { preflightPaidCall, completePaidCall } = await import('./paid/guard.js')
      const paidPreflight = await preflightPaidCall({
        config: stores.config,
        tool: name,
        args: rawArgs,
        caller: options.callerId ?? options.mrtr?.tokenId ?? options.sessionId ?? 'anonymous',
        taskId: typeof rawArgs.taskId === 'string' ? rawArgs.taskId : (options.runId ?? null),
        agent: options.agent,
        taskClass: typeof rawArgs.taskClass === 'string' ? rawArgs.taskClass : null,
      })
      let paidContext: PaidAllowedContext | null = paidPreflight.allowed && paidPreflight.paid ? paidPreflight.context : null
      const setPaidMeta = (receipt: PaidReceipt): void => {
        const slot = resilienceMetaSlot()
        if (slot) slot.paid = { receipt }
      }
      if (!paidPreflight.allowed) {
        setPaidMeta(paidPreflight.receipt)
        return paidPreflight.response
      }
      const finalizePaid = async (rawResult: McpToolRawResult | undefined): Promise<McpToolRawResult | undefined> => {
        if (!paidContext) return rawResult
        const done = await completePaidCall({
          config: stores.config,
          context: paidContext,
          result: rawResult ?? { content: [] },
          elicitation: {
            ctx,
            home: stores.config.home,
            profileId: options.mrtr?.profileId ?? 'stdio',
            tokenId: options.mrtr?.tokenId ?? null,
            args: rawArgs,
            allowedHosts: stores.config.elicitationUrlAllowedHosts,
          },
        })
        setPaidMeta(done.receipt)
        return done.result as McpToolRawResult
      }

      // A scheduled task or provider may reject before returning a tool
      // result. Settle the reservation without persisting the thrown value.
      const settlePaidFailure = async (error: unknown): Promise<never> => {
        if (paidContext) await finalizePaid({ isError: true, content: [] })
        throw error
      }

      // The same tail serves a synchronous answer and a task run.
      const finish = async (rawResult: McpToolRawResult | undefined): Promise<McpToolRawResult | undefined> => {
        if (
          !rawResult ||
          typeof rawResult !== 'object' ||
          (isGatewayMetaTool && name !== 'code_mode_exec') ||
          (rawResult as { resultType?: string }).resultType === 'input_required'
        ) {
          return rawResult
        }
        const extraSecrets = await stores.secrets.rawValues().catch(() => [])
        // R86: a tool may declare its own inline byte limit on the result object.
        const declaredLimit = resultLimitOf(rawResult)
        const requestLimit =
          typeof options.maxInlineOutputChars === 'number' && Number.isFinite(options.maxInlineOutputChars)
            ? options.maxInlineOutputChars
            : null
        const effectiveLimit =
          declaredLimit !== undefined && requestLimit !== null
            ? Math.min(declaredLimit, requestLimit)
            : (declaredLimit ?? requestLimit)
        // R5 part 2: third-party content is sanitised and marked as data
        // before it is cached or spilled, and the marker survives both.
        const structuredRaw = attachStructuredContent(rawResult)
        const remote = name === 'mcp_bridge_call' ? upstreamInvocation.getStore() : undefined
        const source = remote ? 'upstream:' + remote.namespace : name
        const markedRaw = (structuredRaw ? markUntrustedResult(source, structuredRaw) : rawResult ?? { content: [] }) as McpToolRawResult
        const post = await stores.contextGuard.processAfterToolCall({
          sessionId: options.sessionId,
          agent: options.agent,
          tool: name,
          args: rawArgs,
          readOnlyHint,
          result: markedRaw,
          extraSecrets,
          maxInlineOverrideChars: effectiveLimit,
          ownerId: options.callerId ?? null,
          clientSupportsResources: clientSupportsResources(ctx),
          largeResultMode: options.largeResultsMode === 'complete' ? 'complete' : 'artifact',
        })
        const marked = markUntrustedResult(source, post.result)
        // R159: a successful write notifies only subscribed sessions on the
        // legacy era; on the modern era the shared bus filters by URI. The
        // notification carries the URI only, never resource content.
        if ((post.result as { isError?: unknown } | undefined)?.isError !== true) {
          const requestState = mcpRequestStateStorage.getStore()
          const mode = requestState?.resourceSubscriptionMode ?? 'legacy'
          const onUpdated = requestState?.onResourceUpdated
          const subscribed = requestState?.subscribedResourceUris ?? options.subscribedResourceUris
          for (const uri of resourceUrisForToolCall(name, rawArgs, marked)) {
            try {
              if (mode === 'modern') {
                await onUpdated?.(uri)
              } else if (subscribed?.has(uri)) {
                if (onUpdated) await onUpdated(uri)
                else await server.server.sendResourceUpdated({ uri })
              }
            } catch {
              // A notification is best-effort and never fails the tool result.
            }
          }
          // R164: a new, renamed or removed dynamic resource also changes the
          // list. Modern clients get it only when their listen filter asks for
          // resourcesListChanged; legacy sends it on the connected session.
          if (toolCallChangesResourceList(name, rawArgs, marked)) {
            try {
              const onListChanged = requestState?.onResourceListChanged ?? options.onResourceListChanged
              if (mode === 'modern') {
                await onListChanged?.()
              } else if (onListChanged) {
                await onListChanged()
              } else {
                await server.server.sendResourceListChanged()
              }
            } catch {
              // A notification is best-effort and never fails the tool result.
            }
          }
          // R170/R175: a promoted macro or a bridge change can change the
          // dynamic tool list. Modern clients get it only when their listen
          // filter asks for toolsListChanged; legacy sends it on the connected
          // session. Add only changes the list when native tools are exposed;
          // repin lifts a drift quarantine and brings bridge_* tools back.
          const changesToolList =
            name === 'pattern_analyzer_promote_macro' ||
            name === 'mcp_bridge_sync' ||
            name === 'mcp_bridge_toggle' ||
            name === 'mcp_bridge_remove' ||
            name === 'mcp_bridge_repin' ||
            (name === 'mcp_bridge_add' &&
              Boolean(rawArgs && typeof rawArgs === 'object' && (rawArgs as { exposeNativeTools?: unknown }).exposeNativeTools === true))
          if (changesToolList) {
            try {
              const onToolsChanged = requestState?.onToolsListChanged ?? options.onToolsListChanged
              if (mode === 'modern') {
                await onToolsChanged?.()
              } else if (onToolsChanged) {
                await onToolsChanged()
              } else {
                await server.server.sendToolListChanged()
              }
            } catch {
              // A notification is best-effort and never fails the tool result.
            }
          }
        }
        return marked
      }

      // Roadmap P5: only a client that opted in, on the modern era, and only a
      // really long tool gets a task. Everything above (consent, MRTR, policy,
      // loop and cache) has already answered, so a task never starts on a call
      // that should have been refused or confirmed first.
      // R8c: one execution wrapper for every tool. It enforces the time
      // budget, the per-dependency circuit breaker, safe retries (read-only or
      // idempotent tools only) and write idempotency, then records the policy
      // facts in the trace meta through the slot the tracing wrapper opened.
      const invokeWithResilience = async (
        honorRequestSignal = true,
        callArgs: unknown[] = guardedArgs,
      ): Promise<McpToolRawResult> => {
        // A background task outlives the tools/call response, so the request's
        // abort signal (which fires when that response is sent) must not cancel it.
        const protocolSignal = honorRequestSignal
          ? (ctx as { mcpReq?: { signal?: AbortSignal } } | undefined)?.mcpReq?.signal
          : undefined
        const stateSignal = honorRequestSignal ? mcpRequestStateStorage.getStore()?.cancelSignal : undefined
        const cancelSignals = [protocolSignal, stateSignal].filter((value): value is AbortSignal => value instanceof AbortSignal)
        const cancelSignal =
          cancelSignals.length === 0 ? undefined : cancelSignals.length === 1 ? cancelSignals[0] : AbortSignal.any(cancelSignals)
        const outcome = await resilience.execute(
          {
            tool: name,
            group: toolGroupForPolicy,
            upstreamNamespace: name === 'mcp_bridge_call' ? upstreamInvocation.getStore()?.namespace : undefined,
            readOnlyHint,
            idempotentHint,
            idempotencyKey: options.idempotencyKey ?? null,
            callerId: options.callerId ?? options.mrtr?.tokenId ?? options.agent,
            args: rawArgs,
            // A dispatched tool keeps its own, possibly longer, time budget.
            ...(name === 'tool_dispatch' ? { timeoutMs: resilience.dispatchTimeout(rawArgs) } : {}),
            ...(cancelSignal ? { cancelSignal } : {}),
          },
          async (signal) => {
            const executionSignal = cancelSignal ? AbortSignal.any([signal, cancelSignal]) : signal
            return (await runWithExecutionSignal(executionSignal, async () => await handler(...callArgs))) as McpToolRawResult
          },
        )
        const slot = resilienceMetaSlot()
        if (slot) Object.assign(slot, outcome.meta)
        return outcome.result as McpToolRawResult
      }

      // Roadmap P5: only a client that opted in, on the modern era, and only a
      // really long tool gets a task. Everything above (consent, MRTR, policy,
      // loop and cache) has already answered, so a task never starts on a call
      // that should have been refused or confirmed first.
      const taskTtl = options.taskJobs && isModernRequest(ctx) && clientSupportsTasks(ctx) ? taskTtlFor(name) : null
      if (taskTtl !== null && options.taskJobs) {
        const record = await options.taskJobs.create({
          tool: name,
          args: rawArgs,
          ttlMs: taskTtl,
          pollIntervalMs: TASK_POLL_INTERVAL_MS,
          profile: options.mrtr?.profileId ?? 'stdio',
          tokenId: options.mrtr?.tokenId ?? null,
        }).catch(settlePaidFailure)
        options.taskJobs.run(
          record.taskId,
          async answers =>
            ((await finish(await finalizePaid(await invokeWithResilience(
              false,
              taskResumeCallArgs(guardedArgs, ctx, answers),
            ).catch(settlePaidFailure)))) ?? { content: [] }) as TaskJobToolResult,
          record.pollIntervalMs,
        )
        return createTaskResult(record)
      }

      const rawResult = await invokeWithResilience().catch(settlePaidFailure)
      return finish(await finalizePaid(rawResult))
    }

    if (isDispatchable && options.handlerRegistry) {
      const tracedGuarded = wrapToolHandlerWithTracing(
        name,
        guarded,
        stores.traces,
        () => options.sessionId,
        () => options.agent,
        stores.secrets,
        null,
        false,
        otel,
        tokenBudget,
        traceProfile,
        true,
        stores.usageLearning,
        options.mrtr?.tokenId ?? null,
        stores.promptHistory,
      )
      const validatedDispatchHandler = async (rawInput: unknown, ctxInput?: unknown) => {
        const ctx = ctxInput as ServerContext | undefined
        const inputObj = normalizeSurfaceArgs(rawInput, foldsOptions)
        if (zodSchema) {
          const parsed = zodSchema.safeParse(inputObj)
          if (!parsed.success) {
            return invalidArguments(name, parsed.error.issues, {
              store: stores.usageLearning,
              schema: zodSchema,
              rawInput: inputObj,
            })
          }
          return tracedGuarded(parsed.data, ctx)
        }
        return tracedGuarded(inputObj, ctx)
      }
      options.handlerRegistry.set(name, validatedDispatchHandler)
    }

    if (isExposed) {
      const sdkOutputSchema =
        validationOutputSchema && effectiveOutputSchema && validationOutputSchema !== effectiveOutputSchema
          ? createDryRunOutputValidationSchema(effectiveOutputSchema, validationOutputSchema)
          : effectiveOutputSchema
      const sdkToolConfig =
        sdkOutputSchema !== effectiveOutputSchema
          ? { ...(effectiveToolConfig as Record<string, unknown>), outputSchema: sdkOutputSchema }
          : effectiveToolConfig
      const registered = original(name, sdkToolConfig, guarded)
      if (registered !== undefined) {
        options.registrationSink?.push({ name, config: sdkToolConfig, handler: guarded })
      }
      return registered
    }
    return undefined
  }
}


/**
 * R285: on a resumed task run, give the same handler a context copy whose
 * `mcpReq.inputResponses` holds the answers from `tasks/update`. Normal calls
 * keep their original argument list and signature; only task runs replace the
 * context for the resumed handler invocation.
 */
function taskResumeCallArgs(
  callArgs: unknown[],
  ctx: ServerContext | undefined,
  answers: Record<string, unknown> | null,
): unknown[] {
  if (answers === null) return callArgs
  const base = ctx as (ServerContext & { mcpReq?: Record<string, unknown> }) | undefined
  const resumedCtx = {
    ...(base ?? {}),
    mcpReq: { ...(base?.mcpReq ?? {}), inputResponses: answers },
  } as unknown as ServerContext
  return callArgs.length > 1 ? [callArgs[0], resumedCtx, ...callArgs.slice(2)] : [callArgs[0], resumedCtx]
}

/** R86: the client declared the MCP resources capability on this request. */
function clientSupportsResources(ctx: ServerContext | undefined): boolean {
  const envelope = ctx?.mcpReq?.envelope as Record<string, unknown> | undefined
  const capabilities = envelope?.['io.modelcontextprotocol/clientCapabilities']
  if (capabilities && typeof capabilities === 'object') {
    const resources = (capabilities as Record<string, unknown>).resources
    if (resources !== undefined && resources !== null && typeof resources === 'object') return true
  }
  return false
}


const OOB_REQUESTABLE_REASONS: ReadonlySet<IrreversibleRefusalReason> = new Set(['no_consent', 'expired', 'params_mismatch'])

function envelopeOfContext(ctx: ServerContext | undefined): Record<string, unknown> | undefined {
  const req = ctx?.mcpReq as { _meta?: unknown; envelope?: unknown } | undefined
  const meta = req?._meta && typeof req._meta === 'object' ? (req._meta as Record<string, unknown>) : undefined
  const envelope = req?.envelope && typeof req.envelope === 'object' ? (req.envelope as Record<string, unknown>) : undefined
  if (meta && envelope) return { ...envelope, ...meta }
  return meta ?? envelope
}

function oobRemediation(requestId: string, approve = true): AuthorizationDenial['remediation'] {
  const verb = approve ? 'approve' : 'reject'
  return {
    hint: approve
      ? `Approve request ${requestId} with the CLI or the console API, then retry the same call with _meta["io.github.LukaszZAtos/agent-env/approvalId"]="${requestId}".`
      : `A new out-of-band request is needed: call the tool again without an approval id. Request ${requestId} cannot be reused.`,
    command: `npx agent-env-mcp-server --consent ${verb} --id ${requestId} --by operator`,
    url: `/api/consents/oob/${requestId}/decide`,
  }
}

function oobDenialResponse(input: {
  reason: string
  action: IrreversibleAction
  paramsDigest: string
  requestId: string | null
  status: AuthorizationDenialStatus
  requestable: boolean
  retryable: boolean
  approvable: boolean
  codeOverride?: AuthorizationDenial['code']
  message: string
}): ToolTextResult {
  const denial = consentDenial({
    reason: input.reason,
    actionId: input.action.id,
    paramsDigest: input.paramsDigest,
    requestId: input.requestId,
    status: input.status,
    requestable: input.requestable,
    retryable: input.retryable,
    approvable: input.approvable,
    remediation: input.requestId ? oobRemediation(input.requestId, input.approvable) : undefined,
  })
  if (input.codeOverride) denial.code = input.codeOverride
  const response = failCode(denial.code, input.message, denial.remediation.hint ?? undefined)
  return attachAuthorizationDenial(response, denial)
}

async function handleOutOfBandRefusal(input: {
  action: IrreversibleAction
  reason: IrreversibleRefusalReason
  tool: string
  args: Record<string, unknown>
  paramsHash: string
  profileId: string
  tokenId: string | null
  sessionId: string
  agent: string
  requestedBy?: string
  consentsFile: string
  config: Config
  approvalId: string | null
  onApprovalEvent?: (event: OobApprovalEvent) => Promise<void> | void
  now?: number
}): Promise<{ kind: 'execute' } | { kind: 'response'; response: ToolTextResult } | { kind: 'none' }> {
  if (!OOB_REQUESTABLE_REASONS.has(input.reason)) return { kind: 'none' }
  if (!approvalsOutOfBandEnabled(input.config)) return { kind: 'none' }
  const store = new OobApprovalStore(oobApprovalsFileFor(input.consentsFile), { onEvent: input.onApprovalEvent })
  const approvalId = input.approvalId
  if (approvalId) {
    const checked = await store.verifyAndConsume({
      id: approvalId,
      action: input.action.id,
      tool: input.tool,
      args: input.args,
      profileId: input.profileId,
      tokenId: input.tokenId,
      now: input.now,
    })
    if (checked.ok) return { kind: 'execute' }
    const record = checked.record
    const status: AuthorizationDenialStatus =
      record?.status === 'rejected'
        ? 'rejected'
        : record?.status === 'expired'
          ? 'expired'
          : record?.status === 'consumed'
            ? 'consumed'
            : record?.status === 'pending'
              ? 'pending'
              : 'none'
    if (checked.reason === 'approval_pending') {
      return {
        kind: 'response',
        response: oobDenialResponse({
          reason: 'approval_pending',
          action: input.action,
          paramsDigest: input.paramsHash,
          requestId: approvalId,
          status: 'pending',
          requestable: true,
          retryable: true,
          approvable: true,
          message: `APPROVAL_PENDING:${approvalId} — Action "${input.action.id}" still awaits out-of-band operator approval.`,
        }),
      }
    }
    if (checked.reason === 'consent_rejected') {
      return {
        kind: 'response',
        response: oobDenialResponse({
          reason: 'consent_rejected',
          action: input.action,
          paramsDigest: input.paramsHash,
          requestId: approvalId,
          status: 'rejected',
          requestable: true,
          retryable: false,
          approvable: false,
          message: `CONSENT_REJECTED:${approvalId} — The operator rejected the approval request for action "${input.action.id}".`,
        }),
      }
    }
    if (checked.reason === 'expired') {
      return {
        kind: 'response',
        response: oobDenialResponse({
          reason: 'expired',
          action: input.action,
          paramsDigest: input.paramsHash,
          requestId: approvalId,
          status: 'expired',
          requestable: true,
          retryable: false,
          approvable: false,
          message: `CONSENT_EXPIRED:${approvalId} — The approval request for action "${input.action.id}" expired or the consent is no longer valid.`,
        }),
      }
    }
    if (checked.reason === 'approval_used') {
      return {
        kind: 'response',
        response: oobDenialResponse({
          reason: 'approval_used',
          action: input.action,
          paramsDigest: input.paramsHash,
          requestId: approvalId,
          status: 'consumed',
          requestable: true,
          retryable: false,
          approvable: false,
          message: `CONSENT_ALREADY_USED:${approvalId} — This approval was already consumed by one call and cannot be reused.`,
        }),
      }
    }
    if (checked.reason === 'approval_not_found') {
      return {
        kind: 'response',
        response: oobDenialResponse({
          reason: 'approval_not_found',
          action: input.action,
          paramsDigest: input.paramsHash,
          requestId: null,
          status: 'none',
          requestable: true,
          retryable: false,
          approvable: false,
          message: `APPROVAL_NOT_FOUND — No out-of-band approval request matches the supplied approval id for action "${input.action.id}".`,
        }),
      }
    }
    return {
      kind: 'response',
      response: oobDenialResponse({
        reason: 'params_mismatch',
        action: input.action,
        paramsDigest: input.paramsHash,
        requestId: approvalId,
        status,
        requestable: true,
        retryable: false,
        approvable: false,
        message: `CONSENT_PARAMS_MISMATCH:${approvalId} — The approval request covers other parameters, another tool, profile or token.`,
      }),
    }
  }
  const record = await store.request({
    action: input.action.id,
    tool: input.tool,
    args: input.args,
    profileId: input.profileId,
    tokenId: input.tokenId,
    sessionId: input.sessionId,
    agent: input.agent,
    requestedBy: input.requestedBy,
    ttlMs: approvalsOutOfBandTtlMs(input.config),
    now: input.now,
  })
  return {
    kind: 'response',
    response: oobDenialResponse({
      reason: 'approval_pending',
      action: input.action,
      paramsDigest: input.paramsHash,
      requestId: record.id,
      status: 'pending',
      requestable: true,
      retryable: true,
      approvable: true,
      message: `APPROVAL_PENDING:${record.id} — Action "${input.action.id}" awaits out-of-band operator approval. Nothing was executed.`,
    }),
  }
}

function attachMrtrDenial(response: ToolTextResult, action: IrreversibleAction): ToolTextResult {
  if (response.isError !== true) return response
  const text = (response.content ?? []).map((block) => block.text ?? '').join('\n')
  let code = ''
  try {
    const parsed = JSON.parse(text) as { code?: unknown }
    if (typeof parsed.code === 'string') code = parsed.code
  } catch {
    // Not JSON: leave the response unchanged apart from the generic envelope below.
  }
  if (!code.startsWith('MRTR_')) return response
  const rejected = code === 'MRTR_DECLINED' || code === 'MRTR_CANCELLED'
  const denial = consentDenial({
    reason: rejected ? 'consent_rejected' : 'params_mismatch',
    actionId: action.id,
    paramsDigest: '',
    status: rejected ? 'rejected' : 'none',
    requestable: true,
    retryable: false,
    approvable: false,
    remediation: {
      hint: rejected
        ? 'Run the call again when the action is wanted, or grant a standing consent for this action.'
        : 'Start the call again without requestState, approve the same arguments, and send the state the server returned.',
      command: null,
      url: null,
    },
  })
  denial.legacyCode = code
  const existingMeta =
    response._meta && typeof response._meta === 'object' && !Array.isArray(response._meta) ? response._meta : {}
  return {
    ...response,
    _meta: { ...existingMeta, [AUTHORIZATION_DENIAL_META_KEY]: denial },
  }
}

export function buildMcpServerInstance(
  stores: UnifiedStores,
  options?: {
    sessionId?: string
    agent?: string
    runId?: string | null
    /** Team-memory role of the caller for MCP memory reads; omitted keeps legacy unrestricted reads. */
    teamMemoryRole?: TeamMemoryRole | null
    enforcePolicyGates?: boolean
    allowedGroups?: string[]
    allowedExtraTools?: string[]
    excludedTools?: string[]
    dispatchableGroups?: string[]
    maxInlineOutputChars?: number | null
    largeResultsMode?: 'artifact' | 'complete' | null
    guardianOperator?: boolean
    artifactOperator?: boolean
    onApprovalRequired?: (approvalId: string, tool: string, reason: string) => Promise<void> | void
    irreversibleGuard?: boolean
    accessMode?: AccessMode
    irreversibleRegistry?: IrreversibleAction[]
    mrtr?: { profileId: string; tokenId: string | null }
    /** R114: out-of-band approval id from the HTTP header, for all protocol eras. */
    oobApprovalId?: string | null
    /** R9: explicit profile label for traces when no HTTP MRTR profile is set. */
    profile?: string
    internalCatalog?: boolean
    taskJobs?: TaskJobStore
    /** `_meta["io.modelcontextprotocol/logLevel"]` of this exchange, if any. */
    requestLogLevel?: string | null
    /** True when this exchange is on the 2026-07-28 revision. */
    requestIsModern?: boolean
    /** True only when this exchange declared the MCP Apps extension. */
    mcpApps?: boolean
    /** R5 part 2: read-only mode (default: stores.config.readOnly). */
    readOnly?: boolean
    /** Optional progressive-authorization gate for privileged write calls. */
    authorizeWrite?: (tool: string) => {
      allowed: boolean
      code?: string
      message?: string
      hint?: string
      requiredScope?: string
    }
    /** R8c: idempotency key for a write call (HTTP Idempotency-Key header). */
    idempotencyKey?: string | null
    /** R8c: caller identity for idempotency deduplication. */
    callerId?: string | null
    /** R155: agent bound to the caller token; its daily cost/task limits are enforced on tools/call. */
    agentId?: string | null
    /** R155: notified when an agent limit denies a tools/call (SSE/audit). */
    onAgentLimitDenied?: (info: {
      agentId: string
      tool: string
      reason: string | null
      day: string
      resetsAt: string
    }) => void
    /** Skip the tools digest on requests that never serialize capabilities. */
    skipToolsDigest?: boolean
    /** R125: called when tools/call is refused by the rate limiter (HTTP Retry-After). */
    onRateLimited?: (info: {
      tool: string
      tokenRef: string
      retryAfterMs: number
      retryAfterSeconds: number
      scope: 'token' | 'tool'
    }) => void
    /** R210: called when a per-token period budget refuses tools/call (HTTP Retry-After). */
    onTokenBudgetExceeded?: (info: {
      tool: string
      tokenRef: string
      retryAfterMs: number
      retryAfterSeconds: number
      period: TokenBudgetConfig['period']
      resetsAt: string
    }) => void
    /** R223: called when a budget/SLO alert event is recorded; sends notifications/resources/updated for alert subscribers. */
    onAlertResourceUpdated?: () => void | Promise<void>
    /** Reuse the registered tool catalog across HTTP requests (console path). */
    cacheRegistrations?: boolean
    /** R12: a tools/call only needs the requested tool registered on the SDK server. */
    onlyTool?: string | null
    /** R13 internal: build one tool registration for the lazy catalogue. */
    lazyArtifactBuild?: { state: LazyToolState; sink: CachedRegistration[] }
    /** R14: delay the lazy catalogue parse and tool registration until tools/list or tools/call. */
    deferLazyTools?: boolean
    /** R159: per-session cache for client roots from `roots/list`. */
    clientRootsRegistry?: ClientRootsRegistry
    /** R159: called after a successful tool call on the modern era; the bus filters by subscription. */
    onResourceUpdated?: (uri: string) => void | Promise<void>
    /** R164: called after a successful write that changes the dynamic resource list. */
    onResourceListChanged?: () => void | Promise<void>
    /** R170: called after a successful write that changes the dynamic tool list. */
    onToolsListChanged?: () => void | Promise<void>
    /** R159: legacy uses resources/subscribe per session; modern uses subscriptions/listen on the shared bus. */
    resourceSubscriptionMode?: 'legacy' | 'modern'
    /** R159: local subscription set for direct/stdio servers without a console request state. */
    subscribedResourceUris?: Set<string>
  },
): {
  server: McpServer
  sessionId: string
  agent: string
  registeredToolsCount: number
  registeredTools: string[]
  /** R5 part 2: the SHA-256 digest computed for this registration set (R138 reuses it for signed discovery). */
  toolsDigest?: string
  /** R219: the registered tool definitions, for the poisoning scanner and surface pin. */
  toolDefinitions?: ToolDefinitionForDigest[]
  /** R14: materialize the deferred lazy tool set; returns the exposed tool count. */
  ensureTools?: () => number
} {
  const sessionId = options?.sessionId ?? newSessionId()
  const agent = options?.agent ?? stores.config.agentLabel
  const enforcePolicyGates = options?.enforcePolicyGates ?? false
  const irreversibleGuard = options?.irreversibleGuard ?? stores.config.irreversibleGuard
  const accessMode = options?.accessMode ?? stores.config.accessMode
  const enableHiddenDispatch = !options?.allowedGroups || options.allowedGroups.includes('gateway')
  const readOnly = options?.readOnly ?? stores.config.readOnly
  const cacheable = options?.cacheRegistrations === true
  const cacheKey = cacheable
    ? registrationCacheKey(stores, options, {
        enableHiddenDispatch,
        readOnly,
        requestIsModern: options?.requestIsModern !== false,
      })
    : null
  let template = cacheKey ? registrationTemplates.get(stores)?.get(cacheKey) : undefined
  const catalogMeta = cacheable && !template ? getLazyToolCatalogMeta() : null
  const toolCatalog = cacheable && !options?.deferLazyTools ? getLazyToolCatalog() : null
  const hasDynamicTools = Boolean(
    stores.patternAnalyzer.listCachedMacros().length > 0 ||
      ((toolCatalog || catalogMeta) &&
        stores.mcpValueBooster.cachedHealedDocSignature() !==
          (toolCatalog?.healedSignature ?? catalogMeta?.healedSignature)) ||
      stores.bridge
        .listCached()
        .some((bridgeServer) => bridgeServer.enabled && bridgeServer.exposeNativeTools && bridgeServer.tools.length > 0),
  )
  const lazyMode = Boolean(
    (toolCatalog || catalogMeta) && cacheKey && !template && !options?.lazyArtifactBuild && !hasDynamicTools,
  )
  let lazyState: LazyToolState | null = null
  let deferredLazy = false
  if (lazyMode && cacheKey) {
    let bucket = lazyToolStates.get(stores)
    if (!bucket) {
      bucket = new Map()
      lazyToolStates.set(stores, bucket)
    }
    lazyState = bucket.get(cacheKey) ?? null
    if (!lazyState) {
      if (options?.deferLazyTools && !toolCatalog && catalogMeta) {
        lazyState = createLazyToolStateSkeleton(options)
        deferredLazy = true
      } else if (toolCatalog) {
        lazyState = createLazyToolState(stores, toolCatalog, options, {
          enableHiddenDispatch,
          readOnly,
          requestIsModern: options?.requestIsModern !== false,
        })
        if (bucket.size >= 16) {
          const oldest = bucket.keys().next().value
          if (oldest !== undefined) bucket.delete(oldest)
        }
        bucket.set(cacheKey, lazyState)
      }
    }
  }
  configureUntrustedBoundary({
    home: stores.config.home,
    provenance: stores.config.untrustedProvenance !== false,
    keyFile: stores.config.untrustedKeyFile,
  })
  const sharedLazyState = options?.lazyArtifactBuild?.state ?? lazyState

  // Roadmap P8: the server identifies itself with the same two marks the
  // console uses, so a client can show the product in its server list.
  const eventsAccess = {
    get ownerId() {
      return mcpRequestStateStorage.getStore()?.callerId ?? options?.callerId ?? null
    },
    get operator() {
      return mcpRequestStateStorage.getStore()?.artifactOperator ?? options?.artifactOperator ?? false
    },
  }
  // R168: a task belongs to the token that created it; operator/admin sees all.
  const tasksAccess = {
    get tokenId() {
      return mcpRequestStateStorage.getStore()?.tokenId ?? options?.mrtr?.tokenId ?? null
    },
    get operator() {
      return mcpRequestStateStorage.getStore()?.artifactOperator ?? options?.artifactOperator ?? false
    },
  }
  const localSubscribedResourceUris = new Set<string>()
  // R185: the client_credentials extension is advertised only while the grant
  // is enabled; the server is built per request, so the switch is read here.
  const serverExtensions: ServerExtension[] = [
    createTasksExtension(stores.taskJobs, { access: () => tasksAccess }),
    ...(eventsExtensionEnabled()
      ? [
          createEventsExtension(stores.events, {
            access: () => eventsAccess,
            roots: { workspaceDir: stores.config.workspaceDir, sandboxDir: stores.config.sandboxDir },
            webhooks: stores.webhooks,
          }),
        ]
      : []),
    ...(oauthClientCredentialsEnabled()
      ? [{ id: OAUTH_CLIENT_CREDENTIALS_EXTENSION_ID, setup() {} }]
      : []),
    // R341: Skills is an SDK 2.6 server extension; keep it after the custom
    // Tasks/Events extensions so template registration order is unchanged.
    createSkillsExtension({ skills: stores.skills, skillGate: stores.skillGate }),
  ]
  const server = new McpServer(
    { name: stores.config.name, version: stores.config.version, icons: serverIcons() },
    {
      instructions: MANUAL_SUMMARY,
      // Every list is narrowed to this caller's profile and groups, so a shared
      // cache must not answer another client from it; see lib/list-order.ts for
      // the lifetimes and why each one is what it is.
      cacheHints: LIST_CACHE_HINTS,
      // Roadmap P4: a confirmation state is verified before the handler runs.
      // The codec is signed with a key that outlives one process, so a stateless
      // retry on another instance still proves the same call.
      requestState: {
        verify: (state, ctx) => mrtrCodec(stores.config.home).verify(state, ctx),
      },
      // Roadmap P5: the extensions advertise themselves in `server/discover`;
      // Tasks serve tasks/*, Events serve events/*, OAuth Client Credentials
      // only declares its id while the grant is enabled (R185).
      extensions: serverExtensions,
      // Roadmap P7: the logging capability stays declared so a request that
      // named `io.modelcontextprotocol/logLevel` can receive one
      // `notifications/message` (SEP-2577 keeps it during the deprecation
      // window). The 2026-07-28 era itself has no `logging/setLevel`: the SDK's
      // era table drops it, and the level comes per request.
      capabilities: { logging: {}, ...(deferredLazy ? { tools: { listChanged: true } } : {}) },
    },
  )
  // R441: a tool handler exception that escapes the tool gets one generic
  // JSON-RPC -32603 with a correlation id instead of the SDK's raw error text.
  const toolErrorTarget = server as unknown as {
    createToolError: (errorMessage: string) => unknown
  }
  const originalCreateToolError = toolErrorTarget.createToolError.bind(toolErrorTarget)
  toolErrorTarget.createToolError = (errorMessage: string) => {
    const correlationId = correlationIdFromMarkedToolHandlerError(errorMessage)
    if (!correlationId) return originalCreateToolError(errorMessage)
    throw new ProtocolError(INTERNAL_ERROR_CODE, INTERNAL_ERROR_MESSAGE, { correlationId })
  }

  // R159: client roots. On the 2025 era, ask for roots once after initialize
  // and refresh on notifications/roots/list_changed. A client without the
  // capability or a failed request keeps the configured workspace only.
  const clientRootsRegistry = options?.clientRootsRegistry ?? new ClientRootsRegistry()
  const clientRootsSessionId = sessionId
  server.server.oninitialized = () => {
    void refreshClientRoots(server.server, clientRootsSessionId, clientRootsRegistry).catch(() => undefined)
  }
  server.server.setNotificationHandler('notifications/roots/list_changed', () => {
    void refreshClientRoots(server.server, clientRootsSessionId, clientRootsRegistry).catch(() => undefined)
  })

  // Roadmap P8: an old tool name still reaches its tool through `tools/call`.
  // The map is empty unless a deployment names a rename, so today nothing
  // changes; the warning in the log names both sides when it fires.
  installToolNameAliases(server, toolNameAliases(process.env, (message) => process.stderr.write(`[agent-env-mcp] ${message}\n`)))
  // R309: the SDK installs the `tools/list` and `tools/call` handlers only when
  // the first tool is registered. The lazy catalogue registers placeholders one
  // by one, so a request for an unknown tool registered nothing and fell
  // through to `-32601 Method not found` (HTTP 404 on the modern transport)
  // instead of the SDK's `-32602 Tool <name> not found` handler. Initialize
  // the tool handlers here, after the alias hook and before any path registers
  // tools, so every build and transport reaches the same handler.
  ;(server as unknown as { setToolRequestHandlers?: () => void }).setToolRequestHandlers?.()

  const handlerRegistry = sharedLazyState
    ? sharedLazyState.handlerRegistry
    : template
      ? template.handlerRegistry
      : new Map<string, (...callArgs: unknown[]) => unknown>()
  const exposedCatalogRegistry: RegisteredToolCatalogEntry[] = sharedLazyState
    ? sharedLazyState.exposedCatalogRegistry
    : template
      ? template.exposedCatalogRegistry
      : []
  const dispatchCatalogRegistry: RegisteredToolCatalogEntry[] = sharedLazyState
    ? sharedLazyState.dispatchCatalogRegistry
    : template
      ? template.dispatchCatalogRegistry
      : []
  const readOnlyRefusals = sharedLazyState
    ? sharedLazyState.readOnlyRefusals
    : template
      ? template.readOnlyRefusals
      : new Map<string, string>()
  const toolReadOnlyRegistry = sharedLazyState
    ? sharedLazyState.toolReadOnlyRegistry
    : template
      ? template.toolReadOnlyRegistry
      : new Map<string, boolean>()
  const toolDefinitionRegistry: ToolDefinitionForDigest[] = template ? template.toolDefinitionRegistry : []
  // A task paused for input can be resumed by `tasks/update` on any instance
  // that shares the home: the stored call runs through the same guarded
  // handler the original request used, without the creation-time context.
  stores.taskJobs.setFallbackRunner(async (tool, args, answers) => {
    const fn = handlerRegistry.get(tool)
    if (!fn) {
      return {
        isError: true,
        content: [{ type: 'text', text: `Tool "${tool}" is not available in this session.` }],
      }
    }
    const resumedCtx = answers === null ? undefined : ({ mcpReq: { inputResponses: answers } } as unknown as ServerContext)
    const raw = (await fn(args, resumedCtx)) as TaskJobToolResult | undefined
    return raw ?? { content: [] }
  })

  // One ledger for the process: the guard writes its refusals here, the test
  // tools append their runs, and the outcome tools read the same file.
  const outcomeStore = new OutcomeStore(stores.config.outcomesFile)
  const agentSources = {
    traces: stores.traces,
    runs: stores.runs,
    outcomes: outcomeStore,
    costLedger: () => stores.costAttribution.activityHistory(),
  }

  const traceProfile = options?.profile ?? options?.mrtr?.profileId ?? 'stdio'
  const otel = otelConfigFrom(stores.config)
  const traceTokenId = (): string | null =>
    mcpRequestStateStorage.getStore()?.tokenId ?? options?.mrtr?.tokenId ?? null
  const tokenBudget = tokenBudgetFromConfig(stores.config)
  installToolTracing(
    server,
    stores.traces,
    sessionId,
    agent,
    stores.secrets,
    options?.requestLogLevel ?? null,
    options?.requestIsModern ?? false,
    otelConfigFrom(stores.config),
    tokenBudget,
    traceProfile,
    stores.usageLearning,
    traceTokenId,
    stores.promptHistory,
  )
  if (options?.lazyArtifactBuild) {
    ;(server as unknown as { __onlyTool?: string }).__onlyTool = options.onlyTool ?? undefined
  }
  const registrationSink: CachedRegistration[] | undefined =
    options?.lazyArtifactBuild?.sink ?? (cacheable && !template && !lazyMode ? [] : undefined)
  if (!template && !lazyMode) {
    installPolicyGuardAndFilter(server, stores, {
      sessionId,
      agent,
      runId: options?.runId ?? null,
      enforcePolicyGates,
      irreversibleGuard,
      accessMode,
      irreversibleRegistry: options?.irreversibleRegistry,
      mrtr: options?.mrtr,
      taskJobs: stores.taskJobs,
      outcomes: outcomeStore,
      allowedGroups: options?.allowedGroups,
      allowedExtraTools: options?.allowedExtraTools,
      excludedTools: options?.excludedTools,
      dispatchableGroups: options?.dispatchableGroups,
      enableHiddenDispatch,
      maxInlineOutputChars: options?.maxInlineOutputChars ?? null,
      largeResultsMode: options?.largeResultsMode ?? null,
      artifactOperator: options?.artifactOperator ?? false,
      onApprovalRequired: options?.onApprovalRequired,
      handlerRegistry,
      exposedCatalogRegistry,
      dispatchCatalogRegistry,
      requestIsModern: options?.requestIsModern,
      readOnly,
      readOnlyRefusals,
      toolReadOnlyRegistry,
      toolDefinitionRegistry,
      idempotencyKey: options?.idempotencyKey ?? null,
      callerId: options?.callerId ?? null,
      cacheRegistrations: cacheable,
      registrationSink,
      internalCatalog: options?.internalCatalog,
      catalogPrepopulated: Boolean(options?.lazyArtifactBuild),
      subscribedResourceUris: localSubscribedResourceUris,
      onResourceListChanged: options?.onResourceListChanged,
      onToolsListChanged: options?.onToolsListChanged,
      tokenBudget,
      traceProfile,
    })
  }

  const getUpstreamTools = async () => {
    if (readOnly || accessMode === 'read' ||
        (options?.dispatchableGroups && !options.dispatchableGroups.includes('mcp_bridge')) ||
        !handlerRegistry.has('mcp_bridge_call')) return []
    const tools = await stores.upstreams.discoveryTools()
    return tools.filter(tool => !options?.excludedTools?.includes(tool.name) && !handlerRegistry.has(tool.name))
  }
  const invokeGuardedTool = async (
    toolName: string,
    toolArgs: Record<string, unknown>,
    ctx?: ServerContext,
    gateway = false,
  ): Promise<{
    isError: boolean
    content: Array<{ type: string; text?: string; [key: string]: unknown }>
    text: string
    resultType?: string
    inputRequests?: Record<string, unknown>
    requestState?: string
    structuredContent?: Record<string, unknown>
    _meta?: Record<string, unknown>
  }> => {
    const local = handlerRegistry.get(toolName)
    const target = !local && gateway && enforcePolicyGates && toolName.includes('__') &&
      (await getUpstreamTools()).some(tool => tool.name === toolName)
      ? await stores.upstreams.resolveTarget(toolName) : undefined
    const fn = local ?? (target ? handlerRegistry.get('mcp_bridge_call') : undefined)
    if (!fn) {
      const msg = `Tool "${toolName}" is not available in the current session.`
      return {
        isError: true,
        content: [{ type: 'text', text: msg }],
        text: msg,
      }
    }
    const raw = (await (target ? upstreamInvocation.run(target, () => fn({
      serverId: target.serverId, toolName: target.originalName, arguments: toolArgs,
    }, ctx)) : fn(toolArgs, ctx))) as {
      isError?: boolean
      content?: Array<{ type: string; text?: string }>
      resultType?: string
      inputRequests?: Record<string, unknown>
      requestState?: string
      structuredContent?: Record<string, unknown>
      _meta?: Record<string, unknown>
    }
    const blocks = (raw?.content ?? []) as Array<{ type: string; text?: string; [key: string]: unknown }>
    const content = blocks
      .filter((c) => c.type === 'text' && typeof c.text === 'string')
      .map((c) => ({ type: 'text' as const, text: c.text as string }))
    const text = content.map((c) => c.text).join('\n')
    return {
      isError: Boolean(raw?.isError),
      content: blocks.length > 0 ? blocks : content,
      text,
      ...(raw?.resultType ? { resultType: raw.resultType } : {}),
      ...(raw?.inputRequests ? { inputRequests: raw.inputRequests } : {}),
      ...(raw?.requestState ? { requestState: raw.requestState } : {}),
      ...(raw?.structuredContent ? { structuredContent: raw.structuredContent } : {}),
      ...(raw?._meta ? { _meta: raw._meta } : {}),
    }
  }

  const invokeLocalTool = async (
    toolName: string,
    toolArgs: Record<string, unknown>,
  ): Promise<{ isError: boolean; output: string }> => {
    const res = await invokeGuardedTool(toolName, toolArgs)
    return { isError: res.isError, output: res.text }
  }

  if (lazyMode && lazyState) {
    if (!deferredLazy) {
      const register = server.registerTool.bind(server) as unknown as (
        name: string,
        config: unknown,
        handler: (...args: unknown[]) => unknown,
      ) => unknown
      const modern = options?.requestIsModern !== false
      if (options?.onlyTool) {
        const selected = lazyState.selected.get(options.onlyTool)
        if (selected && selected.exposed && !selected.readOnlyBlocked) {
          const entry = lazyState.ensureArtifact(options.onlyTool)
          if (entry) register(entry.name, entry.config, entry.handler)
        }
      } else {
        registerLazyPlaceholders(server, lazyState, modern)
      }
    }
  } else if (template) {
    const register = server.registerTool.bind(server) as unknown as (
      name: string,
      config: unknown,
      handler: (...args: unknown[]) => unknown,
    ) => unknown
    let registrations = template.registrations
    if (options?.onlyTool) {
      const matched = template.registrations.filter((entry) => entry.name === options.onlyTool)
      if (matched.length > 0) registrations = matched
    }
    for (const entry of registrations) {
      register(entry.name, entry.config, entry.handler)
    }
  } else {
  const context = {
    get sessionId() {
      return mcpRequestStateStorage.getStore()?.sessionId ?? sessionId
    },
    get agent() {
      return mcpRequestStateStorage.getStore()?.agent ?? agent
    },
    get ownerId() {
      return mcpRequestStateStorage.getStore()?.callerId ?? options?.callerId ?? null
    },
    get artifactOperator() {
      return mcpRequestStateStorage.getStore()?.artifactOperator ?? options?.artifactOperator ?? false
    },
    get tokenId() {
      return mcpRequestStateStorage.getStore()?.tokenId ?? options?.mrtr?.tokenId ?? null
    },
  }
  registerMemoryTools(server, stores.memory, stores.config, context, {
    governance: stores.teamMemoryGovernanceStore,
    teamMemoryRole: options?.teamMemoryRole ?? null,
    onMemoryChanged: async (event) => {
      if (!eventsExtensionEnabled()) return
      try {
        await stores.events.record({
          name: 'memory.changed',
          ownerId: null,
          data: {
            profile: event.profile,
            key: event.key,
            action: event.action,
            ...(event.supersededCount !== undefined ? { supersededCount: event.supersededCount } : {}),
          },
        })
      } catch {
        // An event log failure must never make a memory write fail.
      }
    },
  })
  registerInstinctTools(server, {
    config: stores.config,
    store: stores.instincts,
    context,
    secrets: stores.secrets,
    ownerId: () => context.ownerId ?? null,
  })
  registerSkillTools(server, stores.skills, stores.config, context, stores.skillGate)
  registerSourceTools(server, stores.sources, stores.skills, stores.config, context, {
    getUpstreamTools,
    skillGate: stores.skillGate,
    bridge: stores.bridge,
    getToolCatalog: () => dispatchCatalogRegistry,
    usage: stores.usageLearning,
    autoPin: traceProfile === 'gateway',
  })
  registerGatewayTools(server, {
    getUpstreamTools,
    invokeGuardedTool: (name, args, ctx) => invokeGuardedTool(name, args, ctx, true),
    isToolDispatchable: (tool) => handlerRegistry.has(tool),
    listDispatchableCatalog: () => dispatchCatalogRegistry,
    maxOutputChars: stores.config.maxOutputChars,
    secrets: stores.secrets,
    usage: stores.usageLearning,
    autoPin: traceProfile === 'gateway',
  })
  registerDiscoveryTools(server)
  registerTaskTools(server, stores.tasks, stores.traces, context, stores.resume)
  registerPlanningNotebookTool(server, stores.planningNotebook, stores.tasks, stores.efficiencyHub)
  registerGoalTools(
    server,
    {
      goals: stores.goals,
      config: stores.config,
      memory: stores.memory,
      skills: stores.skills,
      tasks: stores.tasks,
      evals: stores.evals,
      graph: stores.graph,
    },
    context,
  )
  registerOptimizationJournalTools(
    server,
    {
      config: stores.config,
      journal: stores.optimizationJournal,
      evals: stores.evals,
      traces: stores.traces,
      skills: stores.skills,
      memory: stores.memory,
      runs: stores.runs,
      sandboxes: stores.sandboxes,
      skillPruning: stores.skillPruning,
      resourceGovernor: stores.resourceGovernor,
      patternAnalyzer: stores.patternAnalyzer,
      workflows: stores.workflows,
      roiEngine: stores.roiEngine,
      artifacts: stores.artifacts,
      goals: stores.goals,
      teamSkillMatrix: stores.teamSkillMatrix,
      mcpValueBooster: stores.mcpValueBooster,
      orchestrator: stores.orchestrator,
      bridge: stores.bridge,
      collaborations: stores.collaborations,
      costAttribution: stores.costAttribution,
      knowledgeVault: stores.knowledgeVault,
      dojoScheduler: stores.dojoScheduler,
      resourceNotifications: stores.resourceNotifications,
      agentSetup: stores.agentSetup,
      dojoTemplates: stores.dojoTemplates,
      dojoComparison: stores.dojoComparison,
      healthGuardian: stores.healthGuardian,
      guardianOperator: () => {
        // Cached registrations must use the current HTTP caller, including hidden dispatch.
        const caller = mcpRequestStateStorage.getStore()
        return caller ? caller.guardianOperator === true : options?.guardianOperator === true
      },
      efficiencyHub: stores.efficiencyHub,
      outcomes: outcomeStore,
      dojoMultimodalDrift: stores.dojoMultimodalDrift,
      sweeperPrioritizer: stores.sweeperPrioritizer,
      complianceBrainstorming: stores.complianceBrainstorming,
      coordinationHub: stores.coordinationHub,
      graph: stores.graph,
      tasks: stores.tasks,
      secrets: stores.secrets,
      policies: stores.policies,
      invokeLocalTool,
    },
    context,
  )
  // Dynamically mount promoted Macro-Tools (macro_*) so agents can call them in a single turn
  const onlyToolFilter = (server as unknown as { __onlyTool?: string }).__onlyTool
  for (const macro of stores.patternAnalyzer.listCachedMacros()) {
    if (onlyToolFilter && onlyToolFilter !== macro.macroName) continue
    const shape: Record<string, z.ZodTypeAny> = {}
    for (const param of macro.parameters) {
      const base = param.type === 'number' ? z.number() : param.type === 'boolean' ? z.boolean() : z.string()
      shape[param.name] = param.required
        ? base.describe(param.description)
        : base.optional().describe(param.description)
    }
    server.registerTool(
      macro.macroName,
      {
        title: `[Macro-Tool] ${macro.title}`,
        description: `${macro.description} (Consolidated sequence: ${macro.sequence.join(' -> ')})`,
        inputSchema: z.object(shape),
        annotations: {
          readOnlyHint: false,
          destructiveHint: false,
          idempotentHint: false,
          openWorldHint: false,
        },
      },
      async (rawArgs) => {
        try {
          const safeArgs =
            rawArgs && typeof rawArgs === 'object' && !Array.isArray(rawArgs)
              ? (rawArgs as Record<string, unknown>)
              : {}
          const outcome = await stores.patternAnalyzer.executeMacroTool(macro.id, safeArgs, invokeLocalTool)
          return {
            isError: outcome.status === 'error',
            content: [{ type: 'text' as const, text: JSON.stringify(outcome, null, 2) }],
          }
        } catch (error) {
          return fail(error instanceof Error ? error.message : String(error))
        }
      },
    )
  }
  registerArtifactTools(
    server,
    {
      artifacts: stores.artifacts,
      contextGuard: stores.contextGuard,
    },
    context,
  )
  registerSecretTools(server, stores.secrets, stores.traces, context, stores.config, stores.git)
  registerHttpTools(server, stores.secrets, stores.config)
  registerWebTools(server, stores.config, stores.secrets)
  registerWorkspaceTools(server, stores.config, {
    clientRoots: () => clientRootsRegistry.roots(clientRootsSessionId),
    context,
    artifacts: stores.artifacts,
    secrets: stores.secrets,
    readCache: stores.fileReadCache,
  })
  registerSymbolTools(server, stores.config, stores.git, {
    artifacts: stores.artifacts,
    context,
    clientRoots: () => clientRootsRegistry.roots(clientRootsSessionId),
  })
  registerTimeTools(server)
  registerDocumentTools(server, stores.config, {
    clientRoots: () => clientRootsRegistry.roots(clientRootsSessionId),
  })
  registerGitTools(server, stores.git, context)
  registerPullRequestTools(
    server,
    createLazyServiceProxy<PullRequestService>('pullRequests', async () => {
      const mod = await import('./git/pull-request.js')
      return new mod.PullRequestService(stores.config, stores.git)
    }),
  )
  registerDeployTools(
    server,
    createLazyServiceProxy<DeploymentService>('deployments', async () => {
      const mod = await import('./deploy/deployment.js')
      return new mod.DeploymentService(stores.config, stores.git)
    }),
  )
  registerTestTools(server, stores.config, outcomeStore, stores.git, {
    clientRoots: () => clientRootsRegistry.roots(clientRootsSessionId),
  })
  registerOutcomeTools(server, outcomeStore)
  registerContinuousImprovementTools(server, {
    config: stores.config,
    store: stores.continuousImprovement,
    outcomes: outcomeStore,
    traces: stores.traces,
    journal: stores.optimizationJournal,
    feedback: stores.feedback,
    contextOptimizer: stores.contextOptimizer,
    promptHistory: stores.promptHistory,
    context,
  })
  const groundedReflections = new GroundedReflectionStore(
    stores.config.groundedReflectionsFile,
    outcomeStore,
    stores.traces,
  )
  registerGroundedReflectionTools(server, groundedReflections, stores.graph)
  const promotionStore = new PromotionStore(stores.config.promotionsFile)
  const goldenRuns = new GoldenRunStore(stores.config.goldenRunsFile)
  registerPromotionTools(server, {
    skills: stores.skills,
    evals: stores.evals,
    outcomes: outcomeStore,
    promotions: promotionStore,
    goldenRuns,
    configAudit: stores.configAudit,
  })
  // D6: the five product metrics read the stores above; nothing counts them twice.
  registerProductTools(server, {
    config: stores.config,
    context,
    outcomes: outcomeStore,
    sources: {
      traces: stores.traces,
      outcomes: outcomeStore,
      policies: stores.policies,
      reflections: groundedReflections,
      promotions: promotionStore,
    },
    events: stores.events,
    sloAlertStateFile: join(stores.config.home, 'slo-alert-state.json'),
    onAlertEvent: notifyAlertResource,
  })
  const candidateStore = new CandidateStore(stores.config.candidatesFile)
  registerTrajectoryTools(server, {
    traces: stores.traces,
    candidates: candidateStore,
    skills: stores.skills,
    evals: stores.evals,
    outcomes: outcomeStore,
    promotions: promotionStore,
    goldenRuns,
    skillGate: stores.skillGate,
  })
  registerEvaluationTools(server, {
    config: stores.config,
    skills: stores.skills,
    inference: stores.inference,
    outcomes: outcomeStore,
  })
  registerRoutingTools(server, {
    config: stores.config,
    goldenRuns,
    outcomes: outcomeStore,
  })
  registerBudgetTools(server, {
    config: stores.config,
    outcomes: outcomeStore,
  })
  registerOptimizationTools(server, {
    config: stores.config,
    outcomes: outcomeStore,
  })
  registerContextOptimizerTool(
    server,
    {
      config: stores.config,
      optimizer: stores.contextOptimizer,
      contextPack: stores.contextPack,
      configAudit: stores.configAudit,
      promptHistory: stores.promptHistory,
      handovers: stores.handovers,
      traces: stores.traces,
      memory: stores.memory,
      skills: stores.skills,
      reflections: stores.reflections,
      groundedReflections,
      knowledgeVault: stores.knowledgeVault,
      rag: stores.rag,
      coordinationHub: stores.coordinationHub,
      secrets: stores.secrets,
      outcomes: outcomeStore,
      instincts: stores.instincts,
      ownerId: () => context.ownerId ?? null,
    },
    context,
  )
  registerContextPackBuildTool(
    server,
    {
      config: stores.config,
      contextPack: stores.contextPack,
      configAudit: stores.configAudit,
      promptHistory: stores.promptHistory,
      handovers: stores.handovers,
      traces: stores.traces,
      secrets: stores.secrets,
    },
    context,
  )
  registerSqliteTools(server, stores.sqlite, {
    config: stores.config,
    secrets: stores.secrets,
    clientRoots: () => clientRootsRegistry.roots(clientRootsSessionId),
  })
  const bridgePolicyStore = stores.bridgePolicyStore
  const outputGuardrailStore = stores.outputGuardrailStore
  const inspectBridgeGuardrail = async (
    serverId: string,
    sourceName: string,
    text: string,
  ): Promise<{ blocked: false; text: string } | { blocked: true; reason: string }> => {
    const extraSecrets = await stores.secrets.rawValues().catch(() => [])
    const guard = await outputGuardrailStore.inspectAndRecord({
      text,
      sourceName,
      extraSecrets,
    })
    if (guard.blocked) {
      await bridgePolicyStore.recordOutcome(serverId, false, 'output_guardrail_blocked').catch(() => {})
      return { blocked: true, reason: guard.reason }
    }
    return { blocked: false, text: guard.text }
  }
  registerBridgeTools(server, stores.bridge, async (serverId, toolName, args) => {
    const target = upstreamInvocation.getStore()
    if (!target || target.serverId !== serverId || target.originalName !== toolName) {
      throw new Error('Use tool_dispatch with a verified upstream tool name.')
    }
    return stores.upstreams.call(target, args, stores.config.toolTimeoutMs)
  }, {
    auditFile: join(stores.config.home, 'audit', 'bridge-audit.json'),
    auditPathLabel: 'audit/bridge-audit.json',
    guardCall: async (serverId, toolName, args, run) => {
      const result = await runWithBridgePolicy(bridgePolicyStore, { serverId, toolName, args }, run)
      const maybeContent = (result as { content?: Array<{ type?: string; text?: string }> }).content
      if (!Array.isArray(maybeContent) || maybeContent.length === 0) return result
      const sourceName = `bridge:${serverId}:${toolName}`
      const nextContent: Array<{ type?: string; text?: string }> = []
      for (const block of maybeContent) {
        if (block && block.type === 'text' && typeof block.text === 'string') {
          const checked = await inspectBridgeGuardrail(serverId, sourceName, block.text)
          if (checked.blocked) {
            return {
              isError: true,
              content: [{ type: 'text' as const, text: checked.reason }],
            } as unknown as typeof result
          }
          nextContent.push({ ...block, text: checked.text })
        } else {
          nextContent.push(block)
        }
      }
      return { ...result, content: nextContent }
    },
  })
  // Dynamically mount enabled external MCP Bridge tools when server.exposeNativeTools is enabled and NOT quarantined
  const mountedBridgeNames = new Set<string>(handlerRegistry.keys())
  for (const srv of stores.bridge.listCached()) {
    if (!srv.enabled || !srv.exposeNativeTools || srv.pinStatus === 'drift_detected') continue
    for (const bt of srv.tools) {
      let localName = bridgedNativeToolName(srv.name, srv.id, bt.name)
      if (onlyToolFilter && onlyToolFilter !== localName) continue
      if (mountedBridgeNames.has(localName)) {
        let suffix = 2
        while (mountedBridgeNames.has(`${localName.slice(0, 58)}_${suffix}`)) {
          suffix += 1
        }
        localName = `${localName.slice(0, 58)}_${suffix}`
      }
      mountedBridgeNames.add(localName)
      const cleanServerName = neutralizeDiscoveryText(srv.name, 'bridge.serverName').text
      const cleanToolName = neutralizeDiscoveryName(bt.name, 'bridge.toolName').text
      const cleanDescription = neutralizeDiscoveryText(bt.description || 'Bridged external MCP tool', 'bridge.description').text
      const cleanSchema = bt.inputSchema ? neutralizeDiscoveryValue(bt.inputSchema, 'bridge.inputSchema') : undefined
      server.registerTool(
        localName,
        {
          title: `[${cleanServerName}] ${cleanToolName}`,
          description: `[External MCP: ${cleanServerName} -> ${cleanToolName}] ${cleanDescription}. Protected by Approval Gate & SHA-256 Pinning.`,
          inputSchema: buildBridgedToolZodSchema(cleanSchema),
          annotations: {
            readOnlyHint: false,
            destructiveHint: false,
            idempotentHint: false,
            openWorldHint: true,
          },
        },
        async (rawArgs) => {
          try {
            const safeArgs =
              rawArgs && typeof rawArgs === 'object' && !Array.isArray(rawArgs)
                ? (rawArgs as Record<string, unknown>)
                : {}
            const outcome = await runWithBridgePolicy(
              bridgePolicyStore,
              { serverId: srv.id, toolName: bt.name, args: safeArgs },
              (sanitizedArgs) => stores.bridge.callTool(srv.id, bt.name, sanitizedArgs),
            )
            const rawText = outcome.text || JSON.stringify(outcome.content, null, 2)
            const checked = await inspectBridgeGuardrail(srv.id, `bridge:${srv.name}:${bt.name}`, rawText)
            if (checked.blocked) {
              return fail(checked.reason)
            }
            return {
              isError: outcome.isError,
              content: [
                {
                  type: 'text' as const,
                  text: checked.text,
                },
              ],
            }
          } catch (error) {
            return fail(error instanceof Error ? error.message : String(error))
          }
        },
      )
    }
  }
  registerInferenceTools(server, stores.inference, stores.config)
  registerRagTools(server, stores.rag, {
    clientRoots: () => clientRootsRegistry.roots(clientRootsSessionId),
  })
  registerWorkflowTools(
    server,
    stores.workflows,
    stores.inference,
    stores.config.inferenceTimeoutMs,
    invokeLocalTool,
    context,
    stores.agentRunHook
      ? (input) => stores.agentRunHook!({ ...input, tokenId: traceTokenId() })
      : undefined,
  )
  registerPromptTools(server, stores.prompts, context)
  registerProcessTools(server, stores.processes)
  registerAutomationTools(server, stores.automations, context)
  registerSandboxTools(server, stores.config, stores.sandboxes, context, {
    outcomes: outcomeStore,
    secrets: stores.secrets,
  })
  registerTraceTools(
    server,
    stores.traces,
    context,
    stores.handovers,
    stores.config,
    stores.skillGate,
    stores.usageLearning,
    () => dispatchCatalogRegistry.map((entry) => entry.name),
    stores.feedback,
  )
  // D5: one signed file that carries the trace, the consents, the results and
  // the costs out of this machine, plus the offline verifier for it.
  registerFeedbackTools(server, {
    feedback: stores.feedback,
    traces: stores.traces,
    secrets: stores.secrets,
    context,
    events: stores.events,
    ownerId: () => eventsAccess.ownerId,
  })
  registerAuditTools(server, {
    config: stores.config,
    traces: stores.traces,
    outcomes: outcomeStore,
    consents: stores.consents,
    snapshots: stores.snapshots,
    context,
    surfaceScan: async () =>
      scanSurface({
        tools: toolDefinitionRegistry,
        skills: await collectPublishedSkillTexts({ skills: stores.skills, skillGate: stores.skillGate }),
        bridgeTools: bridgeToolInputs(await stores.bridge.list()),
      }),
  })
  registerHandoverTools(server, stores.handovers, stores.traces, context, stores.resume)
  registerTokenTools(server, stores.tokens, stores.config)
  registerAgentControlTools(server, {
    agents: stores.agentControl,
    tokens: stores.tokens,
    sources: agentSources,
  }, context)
  registerAppTools(server, stores.apps)
  registerCloudflareTools(server, stores.pages, stores.traces, stores.graph, context)
  registerBrowserTools(server, stores.config, stores.browserSessions, { artifacts: stores.artifacts, context })
  if (process.env.AGENT_ENV_EXTENDED_VERIFY === '1' || process.env.AGENT_ENV_EXTENDED_WORKFLOWS === '1') {
    registerVerificationAndWorkflowCatalogTools(
      server,
      {
        config: stores.config,
        browserSessions: stores.browserSessions,
        workflows: stores.workflows,
        inference: stores.inference,
        invokeTool: invokeLocalTool,
      },
      context,
    )
  }
  registerOrchestratorTools(server, stores.orchestrator, stores.memory, stores.graph, context, stores.resume)
  registerDojoSchedulerAndInteractionTools(
    server,
    {
      dojoScheduler: stores.dojoScheduler,
      interactionLogs: stores.interactionLogs,
      collaborations: stores.collaborations,
      orchestrator: stores.orchestrator,
      onTriggerScheduledTask: stores.dojoTriggerHook,
    },
    context,
  )
  registerEnvTools(
    server,
    stores.config,
    stores.memory,
    stores.skills,
    stores.traces,
    stores.handovers,
    stores.apps,
    stores.sources,
    stores.tasks,
    stores.secrets,
  )
  registerEvolutionTools(
    server,
    {
      skillGate: stores.skillGate,
      skills: stores.skills,
      memory: stores.memory,
      traces: stores.traces,
      graph: stores.graph,
      policies: stores.policies,
      reflections: stores.reflections,
      evals: stores.evals,
      runs: stores.runs,
      snapshots: stores.snapshots,
    },
    context,
  )
  registerMcpAppsTools(server, {
    config: stores.config,
    evals: stores.evals,
    traces: stores.traces,
    git: stores.git,
    tokens: stores.tokens,
    tokenBudgets: stores.tokenBudgets,
    events: stores.events,
    requestContext: () => {
      const state = mcpRequestStateStorage.getStore()
      // A direct stdio or local run has no HTTP caller and acts as the local operator.
      if (!state) return { isAdmin: true, callerLabel: stores.config.agentLabel || 'operator' }
      return {
        isAdmin: state.isAdmin === true,
        callerLabel: state.callerLabel ?? state.callerId ?? state.tokenId ?? 'operator',
      }
    },
  })
  }
  if (options?.lazyArtifactBuild) {
    return {
      server,
      sessionId,
      agent,
      registeredToolsCount: exposedCatalogRegistry.length,
      registeredTools: exposedCatalogRegistry.map((entry) => entry.name),
    }
  }
  if (cacheable && cacheKey && !template && !lazyState) {
    const created: ToolRegistrationTemplate = {
      registrations: registrationSink ?? [],
      handlerRegistry,
      exposedCatalogRegistry,
      dispatchCatalogRegistry,
      readOnlyRefusals,
      toolReadOnlyRegistry,
      toolDefinitionRegistry,
    }
    let bucket = registrationTemplates.get(stores)
    if (!bucket) {
      bucket = new Map()
      registrationTemplates.set(stores, bucket)
    }
    if (bucket.size >= 8) {
      const oldest = bucket.keys().next().value
      if (oldest !== undefined) bucket.delete(oldest)
    }
    bucket.set(cacheKey, created)
    template = created
  }
  // R551: wrap resource and prompt registrations so every description enters
  // the same baseline/pending gate and a changed or suspicious description
  // blocks reads with the same code as tools.
  if (!options?.internalCatalog) {
    const gateKnownTools = TOOL_GROUPS.flatMap((entry) => entry.tools)
    const gateContext = () => {
      const state = mcpRequestStateStorage.getStore()
      return {
        sessionId: state?.sessionId ?? sessionId,
        tokenId: state?.tokenId ?? options?.mrtr?.tokenId ?? null,
        agent: state?.agent ?? agent,
      }
    }
    const refusalPayload = (
      decision: Awaited<ReturnType<ToolDescriptionGateStore['inspectCall']>>,
      args: Record<string, unknown>,
    ): Record<string, unknown> => {
      const subjectKind = decision.subjectKind ?? 'tool'
      const subject = decision.subject ?? decision.tool
      return {
        ok: false,
        code: 'TOOL_DESCRIPTION_APPROVAL_REQUIRED',
        message: decision.message,
        hint: decision.hint,
        tool: subject,
        subject,
        subjectKind,
        objectKind: subjectKind,
        reason: decision.reason,
        descriptionHash: decision.hash,
        findings: decision.findings,
        mode: decision.mode,
        arguments: args,
        invocation: decision.pending?.invocation ?? null,
        pending: decision.pending
          ? {
              kind: decision.pending.kind,
              subjectKind,
              objectKind: subjectKind,
              subject,
              detectedAt: decision.pending.detectedAt,
              previousHash: decision.pending.previousHash,
              previousDescription: decision.pending.previousDescription,
            }
          : null,
      }
    }
    const patchableServer = server as unknown as {
      registerResource: (...args: unknown[]) => unknown
      registerPrompt: (...args: unknown[]) => unknown
    }
    const originalRegisterResource = patchableServer.registerResource.bind(server)
    patchableServer.registerResource = (
      resourceName: unknown,
      target: unknown,
      metadata: unknown,
      handler: unknown,
    ) => {
      const meta = (metadata && typeof metadata === 'object' ? metadata : {}) as { description?: unknown; title?: unknown }
      const subject = typeof target === 'string'
        ? target
        : (target as { uriTemplate?: { toString?: () => string } } | null)?.uriTemplate?.toString?.() ?? String(resourceName)
      const description = typeof meta.description === 'string'
        ? meta.description
        : typeof meta.title === 'string'
          ? meta.title
          : ''
      stores.toolDescriptionGate.inspectSubject({
        subjectKind: 'resource',
        subject,
        description,
        knownTools: gateKnownTools,
      })
      const wrapped = async (uri: URL, variables?: unknown, extra?: unknown) => {
        let subjectKind: 'resource' | 'skill' = 'resource'
        let gateSubject = subject
        let gateDescription = description
        const href = uri?.href ?? String(uri ?? '')
        if (href.startsWith('agentenv://skills/') || href.startsWith('skill://')) {
          const raw = href.startsWith('agentenv://skills/')
            ? href.slice('agentenv://skills/'.length)
            : href.slice('skill://'.length)
          const parts = raw.split(/[/?#]/).map((part) => decodeURIComponent(part)).filter(Boolean)
          const slug = parts[0] === 'mcp-aio' ? parts[1] ?? '' : parts[0] ?? ''
          const skill = slug ? await stores.skills.read(slug).catch(() => null) : null
          if (skill) {
            subjectKind = 'skill'
            gateSubject = skill.slug
            gateDescription = skill.description
          }
        }
        const gate = await stores.toolDescriptionGate.inspectCall({
          tool: gateSubject,
          subjectKind,
          subject: gateSubject,
          description: gateDescription,
          arguments: { uri: href, ...(variables !== undefined ? { variables } : {}) },
          ...gateContext(),
        })
        if (gate.action === 'block') {
          writeLog({
            level: 'warning',
            msg: `resources/read description gate: subjectKind=${subjectKind} subject=${gateSubject} result=TOOL_DESCRIPTION_APPROVAL_REQUIRED reason=${gate.reason} mode=${gate.mode}`,
            method: 'resources/read',
            tool: gateSubject,
            durationMs: 0,
            status: 'error',
          })
          throw new ProtocolError(
            -32000,
            `TOOL_DESCRIPTION_APPROVAL_REQUIRED: ${gate.message}`,
            refusalPayload(gate, { uri: href, ...(variables !== undefined ? { variables } : {}) }),
          )
        }
        return (handler as (u: URL, v?: unknown, e?: unknown) => Promise<unknown>)(uri, variables, extra)
      }
      return originalRegisterResource(resourceName, target, metadata, wrapped)
    }
    const originalRegisterPrompt = patchableServer.registerPrompt.bind(server)
    patchableServer.registerPrompt = (promptName: unknown, config: unknown, handler: unknown) => {
      const cfg = (config && typeof config === 'object' ? config : {}) as { description?: unknown; title?: unknown }
      const description = typeof cfg.description === 'string'
        ? cfg.description
        : typeof cfg.title === 'string'
          ? cfg.title
          : ''
      const subject = String(promptName)
      stores.toolDescriptionGate.inspectSubject({
        subjectKind: 'prompt',
        subject,
        description,
        knownTools: gateKnownTools,
      })
      const wrapped = async (args: unknown, extra?: unknown) => {
        const gate = await stores.toolDescriptionGate.inspectCall({
          tool: subject,
          subjectKind: 'prompt',
          subject,
          description,
          arguments: args && typeof args === 'object' ? (args as Record<string, unknown>) : {},
          ...gateContext(),
        })
        if (gate.action === 'block') {
          const gateArgs = args && typeof args === 'object' ? (args as Record<string, unknown>) : {}
          writeLog({
            level: 'warning',
            msg: `prompts/get description gate: subjectKind=prompt subject=${subject} result=TOOL_DESCRIPTION_APPROVAL_REQUIRED reason=${gate.reason} mode=${gate.mode}`,
            method: 'prompts/get',
            tool: subject,
            durationMs: 0,
            status: 'error',
          })
          throw new ProtocolError(
            -32000,
            `TOOL_DESCRIPTION_APPROVAL_REQUIRED: ${gate.message}`,
            refusalPayload(gate, gateArgs),
          )
        }
        return (handler as (a: unknown, e?: unknown) => Promise<unknown>)(args, extra)
      }
      return originalRegisterPrompt(promptName, config, wrapped)
    }
  }
  registerMcpAppsResources(server)
  // R83: Skills over MCP (SEP-2640): methods skills/list + skills/get and a
  // skill:// resource template over promoted skills and repo playbooks. No
  // tools are added to tools/list. The extension is passed in `extensions`
  // above; `registerResources` stays after it so the `agentenv://` templates
  // keep their order.
  registerResources(server, stores.config, stores.memory, stores.skills, {
    rag: stores.rag,
    workflows: stores.workflows,
    inference: stores.inference,
    prompts: stores.prompts,
    tasks: stores.tasks,
    handovers: stores.handovers,
    resume: stores.resume,
    orchestrator: stores.orchestrator,
    policies: stores.policies,
    goals: stores.goals,
    evals: stores.evals,
    artifacts: stores.artifacts,
    contextGuard: stores.contextGuard,
    artifactAccess: {
      get ownerId() {
        return mcpRequestStateStorage.getStore()?.callerId ?? options?.callerId ?? null
      },
      get operator() {
        return mcpRequestStateStorage.getStore()?.artifactOperator ?? options?.artifactOperator ?? false
      },
    },
    events: stores.events,
    tokens: stores.tokens,
    tokenBudgets: stores.tokenBudgets,
    alertAccess: eventsAccess,
  })
  // R159: resource subscriptions. Stable resources such as agentenv://setup
  // never change and are rejected; dynamic resources are subscribable.
  server.server.registerCapabilities({ resources: { subscribe: true, listChanged: true } })
  server.server.setRequestHandler('resources/subscribe', async (request) => {
    const uri = request.params?.uri
    if (typeof uri !== 'string' || !isSubscribableResourceUri(uri)) {
      throw new ProtocolError(
        -32602,
        `Resource "${typeof uri === 'string' ? uri : ''}" is not subscribable. Stable resources such as agentenv://setup never change; subscribe to a dynamic resource such as agentenv://tasks.`,
      )
    }
    // R223: operator alerts are admin-only; a token without the operator flag
    // cannot subscribe to them (stdio sessions without a token stay allowed).
    if (uri === 'agentenv://alerts') {
      const operator = mcpRequestStateStorage.getStore()?.artifactOperator ?? options?.artifactOperator ?? false
      const owner = mcpRequestStateStorage.getStore()?.callerId ?? options?.callerId ?? null
      if (!operator && owner !== null) {
        throw new ProtocolError(-32602, 'Resource "agentenv://alerts" requires an operator (admin) caller.')
      }
    }
    const subscribed = mcpRequestStateStorage.getStore()?.subscribedResourceUris ?? localSubscribedResourceUris
    // R518: bound the per-session subscription set; re-subscribing an existing
    // URI stays allowed and unsubscribing frees a slot.
    if (!subscribed.has(uri) && subscribed.size >= MAX_RESOURCE_SUBSCRIPTIONS_PER_SESSION) {
      throw new ProtocolError(
        -32602,
        `Too many resource subscriptions in this session (limit ${MAX_RESOURCE_SUBSCRIPTIONS_PER_SESSION}). Unsubscribe from a resource before subscribing to another.`,
      )
    }
    subscribed.add(uri)
    return {}
  })
  server.server.setRequestHandler('resources/unsubscribe', async (request) => {
    const uri = request.params?.uri
    if (typeof uri !== 'string') throw new ProtocolError(-32602, 'Invalid resource URI.')
    const subscribed = mcpRequestStateStorage.getStore()?.subscribedResourceUris ?? localSubscribedResourceUris
    subscribed.delete(uri)
    return {}
  })

  registerPrompts(
    server,
    stores.config,
    stores.memory,
    stores.skills,
    stores.handovers,
    stores.traces,
    stores.tasks,
    stores.secrets,
    stores.prompts,
    {
      orchestrator: stores.orchestrator,
      reflections: stores.reflections,
      goals: stores.goals,
      evals: stores.evals,
    },
  )

  // R550: a full, non-deferred registration completes the baseline scan.
  if (!options?.allowedGroups && !options?.onlyTool && !options?.lazyArtifactBuild && !options?.deferLazyTools) {
    void stores.toolDescriptionGate.finishBootstrap()
  }
  // Last, so it wraps the list handlers the registrations above installed.
  installDeterministicListings(server)
  // MCP Apps: keep `_meta.ui` only for a host that declared the extension.
  installMcpAppsToolMeta(server, { mcpApps: options?.mcpApps })
  // R588: localize tool, prompt and resource titles/descriptions per request language.
  installLocalizedListings(server)
  // R15: measure the final tools/list result (after list-order, app meta and localization).
  if (!options?.internalCatalog) installToolsListTracing(server, stores.traces, sessionId, agent, traceProfile, traceTokenId)

  // R5 part 2: advertise one SHA-256 digest of the whole registered tool
  // definition set (description + inputSchema + outputSchema + annotations)
  // and the tool count. `capabilities.experimental` is copied as-is by both
  // `initialize` and `server/discover`, so every client sees the same values.
  let computedToolsDigest: string | undefined
  if (!options?.skipToolsDigest) {
    const toolsDigest =
      template?.digest ??
      (lazyState && (toolCatalog || catalogMeta)
        ? options?.requestIsModern === false
          ? (toolCatalog?.digestLegacy ?? catalogMeta?.digestLegacy ?? '')
          : (toolCatalog?.digestModern ?? catalogMeta?.digestModern ?? '')
        : computeToolsDigest(toolDefinitionRegistry))
    computedToolsDigest = toolsDigest
    if (template && !template.digest) template.digest = toolsDigest
    server.server.registerCapabilities({
      experimental: {
        [TOOLS_DIGEST_EXTENSION_ID]: {
          toolsDigest,
          toolsCount:
            lazyState && (toolCatalog || catalogMeta)
              ? (toolCatalog?.count ?? catalogMeta?.count ?? 0)
              : toolDefinitionRegistry.length,
          hashAlgorithm: 'sha256',
          definitionFields: ['name', 'description', 'inputSchema', 'outputSchema', 'annotations'],
        },
      },
    })
  }

  // R128: every modern tools/call result carries serverInfo in `_meta`; the
  // outer middleware sees both handler results (R63 next_likely) and refusals
  // (R114 authorizationDenial), so the helper merges instead of replacing.
  if (options?.requestIsModern === true) {
    const info = serverInfoMeta(stores.config.version)
    server.server.use('tools/call', async (request, ctx, next) => {
      const result = await next(request, ctx)
      return attachServerInfoMeta(
        result as { _meta?: Record<string, unknown> },
        info,
      ) as typeof result
    })
  }

  const directCallAliases = toolNameAliases(process.env)
  const directCallCandidate = (toolName: string): string => directCallAliases.get(toolName) ?? toolName
  const isToolRegisteredForDirectCall = (toolName: string): boolean => {
    const registry = (server as unknown as { _registeredTools?: Record<string, { enabled?: boolean }> })._registeredTools
    if (!registry) return true
    const entry = registry[directCallCandidate(toolName)]
    return Boolean(entry && entry.enabled !== false)
  }

  // R223 (G4): alert helpers. A budget crossing records one event per threshold
  // per window; SLO changes are recorded by the product metrics path. Both send
  // notifications/resources/updated for subscribers of agentenv://alerts.
  async function notifyAlertResource(): Promise<void> {
    const uri = 'agentenv://alerts'
    try {
      if (options?.onAlertResourceUpdated) await options.onAlertResourceUpdated()
      else if (localSubscribedResourceUris.has(uri)) await server.server.sendResourceUpdated({ uri })
    } catch {
      // Resource notifications are best-effort and never fail a tool call.
    }
  }

  async function recordBudgetAlert(
    threshold: 'warning' | 'exceeded',
    snapshot: TokenBudgetSnapshot,
    tokenId: string,
  ): Promise<boolean> {
    try {
      await stores.events.record({
        name: threshold === 'exceeded' ? 'budget.exceeded' : 'budget.warning',
        ownerId: tokenId,
        data: buildBudgetAlertData({ snapshot, tokenId, threshold }) as unknown as Record<string, unknown>,
      })
      return true
    } catch {
      return false
    }
  }

  function logScopedBudgetAlert(
    snapshot: TokenBudgetSnapshot,
    tokenId: string,
    threshold: 'warning' | 'exceeded',
  ): void {
    if (!snapshot.scopeType) return
    const candidates: Array<{ kind: 'calls' | 'tokens' | 'usd'; pct: number; limit: number }> = []
    if (snapshot.limitCalls !== null) candidates.push({ kind: 'calls', pct: snapshot.usedCallsPct ?? 0, limit: snapshot.limitCalls })
    if (snapshot.limitTokens !== null) candidates.push({ kind: 'tokens', pct: snapshot.usedTokensPct ?? 0, limit: snapshot.limitTokens })
    if (snapshot.limitUsd !== null) candidates.push({ kind: 'usd', pct: snapshot.usedUsdPct ?? 0, limit: snapshot.limitUsd })
    candidates.sort((left, right) => right.pct - left.pct)
    const limit = candidates[0]?.limit ?? null
    const limitKind = candidates[0]?.kind ?? snapshot.exceededBy ?? 'warning'
    writeLog({
      level: 'warning',
      msg: `tools/call token budget scope alert: threshold=${threshold} scope=${snapshot.scopeType}:${snapshot.scopeName ?? 'unknown'} token=${toolRateLimitTokenRef(tokenId)} pct=${snapshot.usedPct} thresholdPct=${snapshot.warningPct} limit=${limit ?? 'threshold'} limitKind=${limitKind} exceededBy=${snapshot.exceededBy ?? 'warning'} state=${snapshot.state}`,
      method: 'tools/call',
      tool: snapshot.scopeType === 'tool' ? snapshot.scopeName ?? null : null,
      durationMs: 0,
      status: 'warning',
    })
  }

  async function applyBudgetChargeAlerts(
    result: {
      snapshot: TokenBudgetSnapshot
      alerts: { warning: boolean; exceeded: boolean }
      trendAlert?: {
        scope: string
        scopeType: 'key' | 'group' | 'model' | 'tool'
        scopeName: string | null
        status: string
        limitKind: string | null
        projectedPct: number | null
        ratePerHour: { calls: number; tokens: number; usd: number } | null
        etaAt: string | null
        windowEnd: string | null
        message: string
      } | null
    },
    tokenId: string,
  ): Promise<void> {
    let recorded = false
    if (result.alerts.warning) {
      recorded = (await recordBudgetAlert('warning', result.snapshot, tokenId)) || recorded
      logScopedBudgetAlert(result.snapshot, tokenId, 'warning')
    }
    if (result.alerts.exceeded) {
      recorded = (await recordBudgetAlert('exceeded', result.snapshot, tokenId)) || recorded
      logScopedBudgetAlert(result.snapshot, tokenId, 'exceeded')
    }
    if (result.trendAlert) {
      // R557: once-per-window forecast alert in the existing operator-alerts event channel.
      await stores.events
        .record({
          name: 'budget.forecast_trend',
          ownerId: tokenId,
          data: {
            scope: result.trendAlert.scope,
            scopeType: result.trendAlert.scopeType,
            scopeName: result.trendAlert.scopeName,
            status: result.trendAlert.status,
            limitKind: result.trendAlert.limitKind,
            projectedPct: result.trendAlert.projectedPct,
            ratePerHour: result.trendAlert.ratePerHour,
            etaAt: result.trendAlert.etaAt,
            windowEnd: result.trendAlert.windowEnd,
            message: result.trendAlert.message,
          },
        })
        .then(() => {
          recorded = true
        })
        .catch(() => undefined)
    }
    if (recorded) await notifyAlertResource()
    if (otel?.enabled) {
      void emitOtelBudgetState(
        {
          state: result.snapshot.state,
          period: result.snapshot.period,
          usedPct: result.snapshot.usedPct,
          profile: traceProfile,
          tokenLabel: shortTokenLabel(tokenId),
        },
        otel,
      )
    }
  }

  // R5 part 2: one middleware guards every `tools/call`:
  // - R210: per-token period budget before the rate limiter, read-only, auth and
  //   paid preflight; the post-call snapshot is attached as `_meta.tokenBudget`;
  // - read-only mode refuses a hidden write tool with READ_ONLY_MODE + hint;
  // - progressive authorization asks the host callback before a write tool.
  server.server.use('tools/call', async (request, ctx, next) => {
    const params = (request.params ?? {}) as { name?: unknown; arguments?: unknown }
    const name = typeof params.name === 'string' ? params.name : null
    const currentAttribution = currentMeteringAttribution()
    const budgetAttribution = currentAttribution
      ? {
          method: currentAttribution.method,
          name: currentAttribution.name ?? name,
          source: currentAttribution.source,
          mismatch: currentAttribution.mismatch,
        }
      : name
        ? { method: 'tools/call', name, source: 'body-fallback', mismatch: false }
        : null
    let pendingTokenBudgets: PendingTokenBudgetCheck[] = []
    // R591: one id per tools/call request, passed to both success and error charge paths.
    const budgetCallId = randomBytes(12).toString('hex')
    // R210 (G2): optional per-token period budget. Operator sessions have no
    // token id and are always unlimited; tokens without a budget never read or
    // write counters. Report mode only attaches state and never blocks.
    const budgetTokenId =
      mcpRequestStateStorage.getStore()?.tokenId ?? options?.mrtr?.tokenId ?? null
    if (name && budgetTokenId) {
      const budgetConfig = await stores.tokens.getBudget(budgetTokenId).catch(() => null)
      if (budgetConfig) {
        const tokenRef = toolRateLimitTokenRef(budgetTokenId)
        try {
          const budgetChecks: Array<{ config: TokenBudgetConfig; scope?: PendingTokenBudgetCheck['scope'] }> = [
            { config: budgetConfig },
          ]
          const groupName = TOOL_GROUPS.find((entry) => entry.tools.includes(name))?.group ?? 'system'
          const groupConfig = resolveTokenBudgetConfig(budgetConfig, 'group', groupName)
          if (groupConfig) {
            budgetChecks.push({
              config: groupConfig,
              scope: { key: `group:${groupName}`, type: 'group', name: groupName },
            })
          }
          const modelName = extractBudgetModelFromArgs(params.arguments)
          if (modelName && budgetConfig.modelLimits?.[modelName]) {
            const modelConfig = resolveTokenBudgetConfig(
              budgetConfig,
              'model',
              modelName,
              groupConfig ?? budgetConfig,
            )
            if (modelConfig) {
              budgetChecks.push({
                config: modelConfig,
                scope: { key: `model:${modelName}`, type: 'model', name: modelName },
              })
            }
          }
          if (budgetConfig.toolLimits?.[name]) {
            const toolConfig = resolveTokenBudgetConfig(budgetConfig, 'tool', name, groupConfig ?? budgetConfig)
            if (toolConfig) {
              budgetChecks.push({
                config: toolConfig,
                scope: { key: `tool:${name}`, type: 'tool', name },
              })
            }
          }
          const checksToCharge: PendingTokenBudgetCheck[] = []
          for (const check of budgetChecks) {
            const decision = await stores.tokenBudgets.inspect(budgetTokenId, check.config, Date.now(), check.scope)
            const snapshot = decision.snapshot
            if (!decision.allowed) {
              const retryAfterMs = Math.max(1, snapshot.retryAfterSeconds * 1000)
              const hint = snapshot.hint
              const scopeRef = check.scope ? `${tokenRef}::${check.scope.key}` : tokenRef
              const denial = makeAuthorizationDenial({
                code: 'TOKEN_BUDGET_EXCEEDED',
                reason: 'token_budget_exceeded',
                requestable: false,
                retryable: true,
                approvable: false,
                legacyCode: 'TOKEN_BUDGET_EXCEEDED',
                retryAfterMs,
                retryAfterSeconds: snapshot.retryAfterSeconds,
                next_step: hint,
                tokenBudget: snapshot,
                remediation: { hint, command: null, url: null },
              })
              const budgetLabel = snapshot.scopeType
                ? `Token ${snapshot.period} budget for ${snapshot.scopeType} "${snapshot.scopeName}"`
                : `Token ${snapshot.period} budget`
              const limitKind = snapshot.exceededBy ?? 'limit'
              const limitValue =
                limitKind === 'tokens'
                  ? `${snapshot.usedTokens} / ${snapshot.limitTokens ?? 'unlimited'} tokens`
                  : limitKind === 'usd'
                    ? `${snapshot.usedUsd} / ${snapshot.limitUsd ?? 'unlimited'} USD`
                    : `${snapshot.calls} / ${snapshot.limitCalls ?? 'unlimited'} calls`
              const renewsAt = snapshot.windowEnd ?? new Date(Date.now() + retryAfterMs).toISOString()
              const refusal = withTokenBudgetMeta(
                attachAuthorizationDenial(
                  failCode(
                    'TOKEN_BUDGET_EXCEEDED',
                    `${budgetLabel} exceeded by ${limitKind} limit (${limitValue}); tokens ${snapshot.usedTokens} / ${snapshot.limitTokens ?? 'unlimited'}, USD ${snapshot.usedUsd} / ${snapshot.limitUsd ?? 'unlimited'}, calls ${snapshot.calls} / ${snapshot.limitCalls ?? 'unlimited'}. Limit renews at ${renewsAt}; retry after ${snapshot.retryAfterSeconds} seconds. Tool "${name}" was not run (hard cutoff at 100%).`,
                    hint,
                  ),
                  denial,
                ),
                snapshot,
              )
              stores.traces.record({
                sessionId,
                agent,
                tokenId: traceTokenId(),
                kind: 'tool',
                tool: name,
                status: 'error',
                durationMs: 0,
                error: 'TOKEN_BUDGET_EXCEEDED',
                outputChars: 0,
                outputBytes: 0,
                tokens: 0,
                resultTokens: 0,
                tokensMeasured: false,
                tokenizer: 'none',
                tokenizerVersion: 'none',
                tokenEstimateReason: 'call refused by per-token period budget before execution; no payload was measured',
                profile: traceProfile,
                meta: {
                  ...userLanguageTraceFields(currentUserLanguage()),
                  tokenBudget: {
                    ...snapshot,
                    result: 'denied',
                    tool: name,
                    tokenRef: scopeRef,
                  },
                  budgetStop: true,
                  scope: check.scope ? check.scope.type : 'token',
                  ...(check.scope ? { scopeName: check.scope.name } : {}),
                },
              })
              writeLog({
                level: 'warning',
                msg: `tools/call token budget: tool=${name} token=${scopeRef} period=${snapshot.period} model=${modelName ?? 'none'} scope=${check.scope ? `${check.scope.type}:${check.scope.name}` : 'token'} result=TOKEN_BUDGET_EXCEEDED exceededBy=${snapshot.exceededBy ?? 'limit'} calls=${snapshot.calls}/${snapshot.limitCalls ?? 'unlimited'} tokens=${snapshot.usedTokens}/${snapshot.limitTokens ?? 'unlimited'} usd=${snapshot.usedUsd}/${snapshot.limitUsd ?? 'unlimited'} retryAfter=${snapshot.retryAfterSeconds}s`,
                method: 'tools/call',
                tool: name,
                durationMs: 0,
                status: 'error',
              })
              // R591: every hard-limit rejection is recorded in the config audit with
              // the author, timestamp and resulting policy that blocked the call.
              const auditState = mcpRequestStateStorage.getStore()
              const auditActor =
                auditState?.callerLabel?.trim() ||
                auditState?.callerId?.trim() ||
                shortTokenLabel(budgetTokenId)
              await stores.configAudit
                .record({
                  actor: auditActor,
                  actorRole: auditState?.isAdmin ? 'admin' : 'token',
                  category: 'limit',
                  action: 'rejected',
                  target: check.scope ? `token-budgets:${budgetTokenId}:${check.scope.key}` : `token-budgets:${budgetTokenId}`,
                  before: { policy: budgetConfig },
                  after: {
                    policy: check.config,
                    basePolicy: budgetConfig,
                    decision: 'rejected',
                    code: 'TOKEN_BUDGET_EXCEEDED',
                    tool: name,
                    tokenId: budgetTokenId,
                    limit: limitKind,
                    limitValue,
                    resetsAt: renewsAt,
                    retryAfterSeconds: snapshot.retryAfterSeconds,
                    calls: snapshot.calls,
                    usedTokens: snapshot.usedTokens,
                    usedUsd: snapshot.usedUsd,
                    limits: {
                      tokens: snapshot.limitTokens,
                      usd: snapshot.limitUsd,
                      calls: snapshot.limitCalls,
                      period: snapshot.period,
                      warningPct: snapshot.warningPct,
                      mode: snapshot.mode,
                    },
                    ...(check.scope ? { scope: check.scope } : {}),
                    snapshot,
                  },
                  note: `Rejected tool "${name}" by ${limitKind} limit (${limitValue}); limit renews at ${renewsAt}.`,
                })
                .catch(() => undefined)
              options?.onTokenBudgetExceeded?.({
                tool: name,
                tokenRef: scopeRef,
                retryAfterMs,
                retryAfterSeconds: snapshot.retryAfterSeconds,
                period: snapshot.period,
                resetsAt: snapshot.windowEnd,
              })
              const alertClaim = await stores.tokenBudgets
                .claimAlert(budgetTokenId, check.config, snapshot.exceeded ? 'exceeded' : 'warning', Date.now(), check.scope)
                .catch(() => null)
              if (alertClaim?.claimed) {
                const alertThreshold = alertClaim.snapshot.exceeded ? 'exceeded' : 'warning'
                const recorded = await recordBudgetAlert(alertThreshold, alertClaim.snapshot, budgetTokenId)
                logScopedBudgetAlert(alertClaim.snapshot, budgetTokenId, alertThreshold)
                if (recorded) await notifyAlertResource()
              }
              if (otel?.enabled) {
                void emitOtelBudgetState(
                  {
                    state: snapshot.state,
                    period: snapshot.period,
                    usedPct: snapshot.usedPct,
                    profile: traceProfile,
                    tokenLabel: shortTokenLabel(budgetTokenId),
                  },
                  otel,
                )
              }
              return refusal
            }
            checksToCharge.push({
              tokenId: budgetTokenId,
              config: check.config,
              precheck: snapshot,
              ...(check.scope ? { scope: check.scope } : {}),
            })
          }
          pendingTokenBudgets = checksToCharge
        } catch (error) {
          writeLog({
            level: 'warning',
            msg: `tools/call token budget check failed open: ${error instanceof Error ? error.message : String(error)}`,
            method: 'tools/call',
            tool: name,
          })
        }
      }
    }
    // R125 (L2): token bucket per token and per (token, tool), before read-only,
    // authorization and paid preflight. A refused call runs no handler and
    // spends no paid budget; the denial uses the R114 envelope.
    if (name) {
      const rateTokenKey =
        options?.mrtr?.tokenId ??
        mcpRequestStateStorage.getStore()?.callerId ??
        options?.callerId ??
        options?.sessionId ??
        'anonymous'
      const rateDecision = checkProcessToolsRateLimit(rateTokenKey, name)
      if (!rateDecision.allowed) {
        const retryAfterMs = rateDecision.retryAfterMs
        const retryAfterSeconds = rateDecision.retryAfterSeconds
        const tokenRef = toolRateLimitTokenRef(rateTokenKey)
        const hint = `Wait ${retryAfterSeconds} second(s) before calling "${name}" again, or use another tool.`
        const denial = makeAuthorizationDenial({
          code: 'RATE_LIMITED',
          reason: 'rate_limited',
          requestable: false,
          retryable: true,
          approvable: false,
          legacyCode: 'RATE_LIMITED',
          retryAfterMs,
          retryAfterSeconds,
          remediation: { hint, command: null, url: null },
        })
        const refusal = attachAuthorizationDenial(
          failCode(
            'RATE_LIMITED',
            `Too Many Requests: rate limit exceeded for tool "${name}". Retry after ${retryAfterSeconds} seconds.`,
            hint,
          ),
          denial,
        )
        stores.traces.record({
          sessionId,
          agent,
          tokenId: traceTokenId(),
          kind: 'tool',
          tool: name,
          status: 'error',
          durationMs: 0,
          error: 'RATE_LIMITED',
          outputChars: 0,
          outputBytes: 0,
          tokens: 0,
          resultTokens: 0,
          tokensMeasured: false,
          tokenizer: 'none',
          tokenizerVersion: 'none',
          tokenEstimateReason: 'call refused by tools/call rate limit before execution; no payload was measured',
          profile: traceProfile,
          meta: {
            ...userLanguageTraceFields(currentUserLanguage()),
            ...currentMcpHeaderFields(),
            rateLimit: {
              result: 'denied',
              tool: name,
              tokenRef,
              retryAfterMs,
              retryAfterSeconds,
              scope: rateDecision.scope,
            },
          },
        })
        writeLog({
          level: 'warning',
          msg: `tools/call rate limit: tool=${name} token=${tokenRef} result=RATE_LIMITED retryAfter=${retryAfterSeconds}s`,
          method: 'tools/call',
          tool: name,
          durationMs: 0,
          status: 'error',
        })
        options?.onRateLimited?.({
          tool: name,
          tokenRef,
          retryAfterMs,
          retryAfterSeconds,
          scope: rateDecision.scope ?? 'token',
        })
        return refusal
      }
    }
    // Hard per-token loop-stopper (G2): enforces identical-call and consecutive-error
    // limits for any token with a configured policy in token-loop-limits.json, or
    // globally when AGENT_ENV_LOOP_GUARD_DEFAULT_ENFORCE=1.
    const loopTokenId = mcpRequestStateStorage.getStore()?.tokenId ?? options?.mrtr?.tokenId ?? null
    const defaultEnforceLoop =
      process.env.AGENT_ENV_LOOP_GUARD_DEFAULT_ENFORCE === '1' ||
      process.env.AGENT_ENV_LOOP_GUARD_DEFAULT_ENFORCE === 'true'
    const enforceLoopGuard =
      Boolean(name) &&
      !options?.internalCatalog &&
      Boolean(loopTokenId) &&
      (defaultEnforceLoop || (await stores.tokenLoopGuard.hasConfiguredPolicy(loopTokenId!)))
    if (enforceLoopGuard && name) {
      const loopDecision = await stores.tokenLoopGuard.checkBeforeCall({
        tokenId: loopTokenId!,
        tool: name,
        args: params.arguments,
      })
      if (!loopDecision.allowed) {
        const retryAfterMs = loopDecision.retryAfterMs
        const retryAfterSeconds = Math.max(1, Math.ceil(retryAfterMs / 1000))
        const tokenRef = shortTokenLabel(loopTokenId!)
        const hint = `Loop guard (${loopDecision.code}) stopped "${name}". Wait ${retryAfterSeconds} second(s), change arguments, or ask an operator to reset the token loop guard.`
        const denial = makeAuthorizationDenial({
          code: 'RATE_LIMITED',
          reason: 'rate_limited',
          requestable: false,
          retryable: true,
          approvable: false,
          legacyCode: 'RATE_LIMITED',
          retryAfterMs,
          retryAfterSeconds,
          remediation: { hint, command: null, url: null },
        })
        const refusal = attachAuthorizationDenial(
          failCode(
            'RATE_LIMITED',
            loopDecision.reason ?? `Loop guard tripped for tool "${name}".`,
            hint,
          ),
          denial,
        )
        stores.traces.record({
          sessionId,
          agent,
          tokenId: traceTokenId(),
          kind: 'tool',
          tool: name,
          status: 'error',
          durationMs: 0,
          error: 'LOOP_GUARD_TRIPPED',
          outputChars: 0,
          outputBytes: 0,
          tokens: 0,
          resultTokens: 0,
          tokensMeasured: false,
          tokenizer: 'none',
          tokenizerVersion: 'none',
          tokenEstimateReason: 'call refused by per-token loop guard before execution; no payload was measured',
          profile: traceProfile,
          meta: {
            ...userLanguageTraceFields(currentUserLanguage()),
            ...currentMcpHeaderFields(),
            loopGuard: {
              result: 'denied',
              code: loopDecision.code,
              tokenRef,
              retryAfterMs,
              identicalCallsInWindow: loopDecision.identicalCallsInWindow,
              consecutiveErrors: loopDecision.consecutiveErrors,
            },
          },
        })
        writeLog({
          level: 'warning',
          msg: `tools/call loop guard: tool=${name} token=${tokenRef} code=${loopDecision.code} retryAfter=${retryAfterSeconds}s`,
          method: 'tools/call',
          tool: name,
          durationMs: 0,
          status: 'error',
        })
        return refusal
      }
    }
    // R155 (L2): hard daily cost/task limits for the agent bound to this token.
    // Checked before read-only, authorization and paid preflight, so a refused
    // call runs no handler and spends no paid budget. Inbox/ack/result stay
    // open so a limited agent can still receive and close its commands.
    if (name && !['agent_inbox', 'agent_command_ack', 'agent_command_result'].includes(name)) {
      const agentId = mcpRequestStateStorage.getStore()?.agentId ?? options?.agentId ?? null
      if (agentId) {
        const limitAgent = await stores.agentControl.getAgent(agentId).catch(() => null)
        const hasLimit = Boolean(
          limitAgent && (limitAgent.limits.maxCostUsd !== null || limitAgent.limits.maxTasksPerDay !== null),
        )
        if (limitAgent && hasLimit) {
          const limitStatus = await checkDailyLimits(limitAgent, agentSources).catch(() => null)
          if (!limitStatus) {
            writeLog({ level: 'warning', msg: 'AGENT_USAGE_UNAVAILABLE', method: 'tools/call', tool: name })
            return failCode(
              'AGENT_USAGE_UNAVAILABLE',
              'Daily agent usage could not be verified. The tool was not run.',
              'Check the configured usage stores and retry.',
            )
          }
          if (!limitStatus.allowed) {
            const kind = limitStatus.reason === 'cost_limit' ? 'cost_usd' : 'tasks_per_day'
            const limitValue = kind === 'cost_usd' ? (limitAgent.limits.maxCostUsd ?? 0) : (limitAgent.limits.maxTasksPerDay ?? 0)
            const usedValue = kind === 'cost_usd' ? limitStatus.used.costUsd : limitStatus.used.tasks
            const hint =
              limitStatus.next_step ??
              `Increase the agent limit in Agent Control Center, or wait until ${limitStatus.resetsAt} (00:00 UTC), then retry.`
            const message =
              kind === 'cost_usd'
                ? `Agent "${limitAgent.name}" reached its daily cost limit (${usedValue} / ${limitValue} USD). Tool "${name}" was not run.`
                : `Agent "${limitAgent.name}" reached its daily task limit (${usedValue} / ${limitValue}). Tool "${name}" was not run.`
            const baseDenial = makeAuthorizationDenial({
              code: 'AGENT_LIMIT_EXCEEDED',
              reason: limitStatus.reason ?? 'agent_limit',
              requestable: false,
              retryable: true,
              approvable: false,
              legacyCode: 'AGENT_LIMIT_EXCEEDED',
              next_step: hint,
              remediation: { hint, command: null, url: null },
            })
            const denial: AuthorizationDenial = {
              ...baseDenial,
              agentLimit: {
                kind,
                limit: limitValue,
                used: usedValue,
                day: limitStatus.day,
                resetsAt: limitStatus.resetsAt,
              },
            }
            stores.traces.record({
              sessionId,
              agent,
              tokenId: traceTokenId(),
              kind: 'tool',
              tool: name,
              status: 'error',
              durationMs: 0,
              error: 'AGENT_LIMIT_EXCEEDED',
              outputChars: 0,
              outputBytes: 0,
              tokens: 0,
              resultTokens: 0,
              tokensMeasured: false,
              tokenizer: 'none',
              tokenizerVersion: 'none',
              tokenEstimateReason: 'call refused by agent daily limit before execution; no payload was measured',
              profile: traceProfile,
              meta: {
                ...userLanguageTraceFields(currentUserLanguage()),
                ...currentMcpHeaderFields(),
                agentLimit: {
                  result: 'denied',
                  tool: name,
                  agentId: limitAgent.id,
                  agentName: limitAgent.name,
                  reason: limitStatus.reason,
                  limit: limitValue,
                  used: usedValue,
                  day: limitStatus.day,
                  resetsAt: limitStatus.resetsAt,
                },
              },
            })
            writeLog({
              level: 'warning',
              msg: `tools/call agent limit: agent=${limitAgent.id} tool=${name} result=AGENT_LIMIT_EXCEEDED reason=${limitStatus.reason}`,
              method: 'tools/call',
              tool: name,
              durationMs: 0,
              status: 'error',
            })
            options?.onAgentLimitDenied?.({
              agentId: limitAgent.id,
              tool: name,
              reason: limitStatus.reason,
              day: limitStatus.day,
              resetsAt: limitStatus.resetsAt,
            })
            return attachAuthorizationDenial(failCode('AGENT_LIMIT_EXCEEDED', message, hint), denial)
          }
        }
      }
    }
    if (name && readOnlyRefusals.has(name)) {
      const hint = readOnlyRefusals.get(name) ?? ''
      return attachAuthorizationDenial(
        failCode(
          'READ_ONLY_MODE',
          `Tool "${name}" is disabled because the server runs in read-only mode (AGENT_ENV_READONLY=1).`,
          hint,
        ),
        makeAuthorizationDenial({
          code: 'READ_ONLY_MODE',
          reason: 'read_only_access',
          requestable: false,
          retryable: false,
          approvable: false,
          legacyCode: 'READ_ONLY_MODE',
          remediation: { hint, command: null, url: null },
        }),
      )
    }
    if (name && !isToolRegisteredForDirectCall(name) && toolReadOnlyRegistry.has(directCallCandidate(name))) {
      const hint = NEXT_STEP_TOOL_SEARCH
      return attachAuthorizationDenial(
        fail(`Tool "${name}" is not available in the current profile.`, hint),
        makeAuthorizationDenial({
          code: 'TOOL_NOT_IN_PROFILE',
          reason: 'tool_not_in_profile',
          requestable: false,
          retryable: false,
          approvable: false,
          legacyCode: 'TOOL_ERROR',
          next_step: NEXT_STEP_TOOL_SEARCH,
          remediation: { hint, command: null, url: null },
        }),
      )
    }
    if (name && options?.authorizeWrite) {
      const args = (params.arguments && typeof params.arguments === 'object' ? params.arguments : {}) as Record<string, unknown>
      let target: string | null = name
      if (name === 'tool_dispatch' && typeof args.tool === 'string') {
        target = args.tool.trim()
        // Authorize by namespace before consulting mutable upstream state.
        // A probe may finish between this check and dispatch.
        if (target.includes('__') && !handlerRegistry.has(target)) target = 'mcp_bridge_call'
      }
      let isWrite = false
      if (name === 'code_mode_exec' || target === 'mcp_bridge_call') {
        isWrite = true
      } else if (target && toolReadOnlyRegistry.has(target)) {
        isWrite = toolReadOnlyRegistry.get(target) === false
      }
      // tool_dispatch with a target outside this profile's ceiling is left to
      // the handler, which answers with its own policy-ceiling error.
      if (isWrite) {
        const decision = options.authorizeWrite(target ?? name)
        if (!decision.allowed) {
          const legacyCode = decision.code ?? 'MCP_SCOPE_ELEVATION_REQUIRED'
          const refusal = failCode(
            legacyCode,
            decision.message ?? `Tool "${target ?? name}" is a privileged write operation and the token has no write scope.`,
            decision.hint ?? 'Call POST /api/mcp/elevate with the same Bearer token, then retry the call.',
          )
          return attachAuthorizationDenial(
            refusal,
            makeAuthorizationDenial({
              code: 'MCP_SCOPE_ELEVATION_REQUIRED',
              reason: 'missing_scope',
              requestable: true,
              retryable: true,
              approvable: false,
              requiredScopes: [decision.requiredScope ?? 'mcp:write'],
              legacyCode,
              remediation: {
                hint:
                  decision.hint ??
                  'Call POST /api/mcp/elevate with the same Bearer token, then retry the call.',
                command: null,
                url: '/api/mcp/elevate',
              },
            }),
          )
        }
      }
    }
    const cacheReqState = mcpRequestStateStorage.getStore()
    const isReadOnlyCacheCall =
      Boolean(name) &&
      !options?.internalCatalog &&
      toolReadOnlyRegistry.get(name!) === true
    const cacheRootsKey = [...clientRootsRegistry.roots(clientRootsSessionId)].sort().join('|')
    // R601: a shared gateway cache entry carries the resolved/requested
    // acceptLanguage language and both SEP-2243 routing headers, so a cached
    // response can never leak across languages or header-keyed identities.
    const cacheHeaderFields = currentMcpHeaderFields()
    const cacheMeteringAttribution = currentMeteringAttribution()
    const cacheUserLanguage = cacheReqState?.userLanguage ?? currentUserLanguage()
    const cacheLanguage =
      cacheUserLanguage?.lang ?? cacheReqState?.lang ?? 'en'
    const cacheAcceptLanguage =
      cacheUserLanguage?.requested ?? cacheReqState?.lang ?? cacheLanguage
    const cacheMcpMethod =
      cacheMeteringAttribution?.headerMethod ?? cacheHeaderFields.mcpMethodHeader ?? cacheReqState?.mcpMethodHeader ?? null
    const cacheMcpName =
      cacheMeteringAttribution?.headerName ?? cacheHeaderFields.mcpNameHeader ?? cacheReqState?.mcpNameHeader ?? null
    const cacheKeyInput = isReadOnlyCacheCall || (name && !options?.internalCatalog)
      ? {
          callerIdentity:
            cacheReqState?.tokenId ??
            cacheReqState?.callerId ??
            loopTokenId ??
            agent ??
            'anonymous',
          profile: traceProfile || 'default',
          scopes: [
            cacheReqState?.isAdmin ? 'admin' : 'user',
            cacheReqState?.artifactOperator ? 'artifact-op' : 'no-artifact-op',
            cacheReqState?.guardianOperator ? 'guardian-op' : 'no-guardian-op',
            cacheReqState?.lang ?? 'en',
            `roots=${cacheRootsKey}`,
            `maxInline=${cacheReqState?.maxInlineOutputChars ?? 'default'}`,
            `largeMode=${cacheReqState?.largeResultsMode ?? 'default'}`,
          ],
          toolName: name!,
          args: params.arguments,
          language: cacheLanguage,
          acceptLanguage: cacheAcceptLanguage,
          mcpMethod: cacheMcpMethod,
          mcpName: cacheMcpName,
        }
      : null
    if (isReadOnlyCacheCall && cacheKeyInput) {
      const cached = await stores.gatewayCache.get<Awaited<ReturnType<typeof next>>>(cacheKeyInput).catch(() => null)
      if (cached && cached.hit) {
        if (enforceLoopGuard && name) {
          await stores.tokenLoopGuard
            .recordCallResult({
              tokenId: loopTokenId!,
              tool: name,
              args: params.arguments,
              ok: true,
            })
            .catch(() => {})
        }
        return cached.value
      }
    }
    let budgetedResult: Awaited<ReturnType<typeof next>>
    try {
      budgetedResult = await next(request, ctx)
    } catch (error) {
      if (enforceLoopGuard && name) {
        await stores.tokenLoopGuard
          .recordCallResult({
            tokenId: loopTokenId!,
            tool: name,
            args: params.arguments,
            ok: false,
          })
          .catch(() => {})
      }
      if (pendingTokenBudgets.length > 0) {
        try {
          const text = error instanceof Error ? error.message : String(error)
          const inputText = JSON.stringify(params.arguments ?? {})
          const inputTokens = Math.max(1, Math.ceil(inputText.length / 4))
          const outputTokens = Math.max(0, Math.ceil(text.length / 4))
          for (const pending of pendingTokenBudgets) {
            const charged = await stores.tokenBudgets.chargeWithAlerts(
              pending.tokenId,
              pending.config,
              {
                tokens: inputTokens + outputTokens,
                inputTokens,
                outputTokens,
                callId: budgetCallId,
                ...(budgetAttribution ? { attribution: budgetAttribution } : {}),
              },
              Date.now(),
              pending.scope,
            )
            await applyBudgetChargeAlerts(charged, pending.tokenId)
          }
        } catch {
          // Budget accounting must never hide the original tool error.
        }
      }
      throw error
    }
    if (enforceLoopGuard && name) {
      const isErrResult = Boolean(
        budgetedResult && typeof budgetedResult === 'object' && (budgetedResult as { isError?: unknown }).isError === true,
      )
      await stores.tokenLoopGuard
        .recordCallResult({
          tokenId: loopTokenId!,
          tool: name,
          args: params.arguments,
          ok: !isErrResult,
        })
        .catch(() => {})
    }
    if (cacheKeyInput && name && !options?.internalCatalog) {
      const isErrResult = Boolean(
        budgetedResult && typeof budgetedResult === 'object' && (budgetedResult as { isError?: unknown }).isError === true,
      )
      if (isReadOnlyCacheCall) {
        if (!isErrResult) {
          await stores.gatewayCache.set(cacheKeyInput, budgetedResult).catch(() => {})
        }
      } else {
        const mutationTargetTool = resolveMutationTargetTool(name, params.arguments)
        if (toolReadOnlyRegistry.get(mutationTargetTool) !== true) {
          stores.gatewayCache.invalidateForMutation(mutationTargetTool)
        }
      }
    }
    if (pendingTokenBudgets.length === 0) return budgetedResult
    const baseBudget = pendingTokenBudgets.find((pending) => !pending.scope) ?? pendingTokenBudgets[0]!
    try {
      const usage = getToolCallUsage(budgetedResult)
      let baseSnapshot = baseBudget.precheck
      if (!usage || usage.executed !== false) {
        let tokens = usage?.tokens
        let inputTokens = usage?.inputTokens
        let outputTokens = usage?.outputTokens
        if (usage === null) {
          const rawResult = budgetedResult as
            | { content?: Array<{ type?: string; text?: string }> }
            | undefined
          const resultText = (rawResult?.content ?? [])
            .filter((block) => block.type === 'text' && typeof block.text === 'string')
            .map((block) => block.text as string)
            .join('\n')
          const inputText = JSON.stringify(params.arguments ?? {})
          inputTokens = Math.max(1, Math.ceil(inputText.length / 4))
          outputTokens = Math.max(0, Math.ceil(resultText.length / 4))
          tokens = Math.max(1, inputTokens + outputTokens)
        }
        for (const pending of pendingTokenBudgets) {
          const charged = await stores.tokenBudgets.chargeWithAlerts(
            pending.tokenId,
            pending.config,
            {
              tokens: tokens ?? 0,
              inputTokens: inputTokens ?? 0,
              outputTokens: outputTokens ?? 0,
              callId: budgetCallId,
              ...(budgetAttribution ? { attribution: budgetAttribution } : {}),
            },
            Date.now(),
            pending.scope,
          )
          if (!pending.scope) baseSnapshot = charged.snapshot
          await applyBudgetChargeAlerts(charged, pending.tokenId)
        }
      }
      return withTokenBudgetMeta(budgetedResult, baseSnapshot) as typeof budgetedResult
    } catch (error) {
      writeLog({
        level: 'warning',
        msg: `tools/call token budget charge failed: ${error instanceof Error ? error.message : String(error)}`,
        method: 'tools/call',
        tool: name,
      })
      return withTokenBudgetMeta(budgetedResult, baseBudget.precheck) as typeof budgetedResult
    }
  })

  // R170 (L6): the SDK registers `completions: {}` because resource
  // templates carry completion callbacks. No prompt or resource exposes a
  // usable completion surface, so do not advertise the capability; the SDK
  // returns its capability error for a direct `completion/complete` call.
  // R176 (L5): the prompt list is fixed (five built-in prompts), so the SDK's
  // `prompts.listChanged` would promise a notification that never comes and
  // would make `subscriptions/listen` acknowledge `promptsListChanged`. Drop
  // only `listChanged`; keep `prompts: {}` because MCP clients (including the
  // SDK) skip `prompts/list` when the `prompts` capability is absent entirely.
  const advertisedCapabilities = server.server.getCapabilities() as Record<string, unknown>
  if (advertisedCapabilities && typeof advertisedCapabilities === 'object') {
    delete advertisedCapabilities.completions
    const promptsCapability = advertisedCapabilities.prompts
    if (promptsCapability && typeof promptsCapability === 'object') {
      delete (promptsCapability as Record<string, unknown>).listChanged
    }
  }

  let ensureTools: (() => number) | undefined
  if (deferredLazy && lazyState && catalogMeta && cacheKey) {
    const skeleton = lazyState
    ensureTools = () => {
      if (skeleton.selected.size === 0) {
        const fullCatalog = getLazyToolCatalog()
        if (!fullCatalog) return 0
        createLazyToolState(
          stores,
          fullCatalog,
          options,
          { enableHiddenDispatch, readOnly, requestIsModern: options?.requestIsModern !== false },
          skeleton,
        )
        let bucket = lazyToolStates.get(stores)
        if (!bucket) {
          bucket = new Map()
          lazyToolStates.set(stores, bucket)
        }
        if (!bucket.has(cacheKey)) bucket.set(cacheKey, skeleton)
        registerLazyPlaceholders(server, skeleton, options?.requestIsModern !== false)
        if (!options?.allowedGroups) void stores.toolDescriptionGate.finishBootstrap()
      }
      return skeleton.exposedCatalogRegistry.length
    }
  }
  const deferredCount =
    deferredLazy && catalogMeta
      ? countExposedToolsFromMeta(catalogMeta, options, { readOnly })
      : exposedCatalogRegistry.length
  return {
    server,
    sessionId,
    agent,
    registeredToolsCount: deferredCount,
    registeredTools: exposedCatalogRegistry.map((entry) => entry.name),
    ...(computedToolsDigest ? { toolsDigest: computedToolsDigest } : {}),
    toolDefinitions: toolDefinitionRegistry,
    ...(ensureTools ? { ensureTools } : {}),
  }
}


/**
 * R549: a Standard Schema wrapper for SDK output validation. Validation accepts
 * the normal result or the generic dry-run preview, while JSON Schema
 * conversion advertises the original tool output schema unchanged.
 */
function createDryRunOutputValidationSchema(
  original: z.ZodTypeAny,
  validation: z.ZodTypeAny,
): z.ZodTypeAny {
  const originalStd = (original as unknown as { '~standard'?: Record<string, unknown> })['~standard']
  const validationStd = (validation as unknown as { '~standard'?: Record<string, unknown> })['~standard']
  if (!originalStd || !validationStd) return validation
  const wrapper = {
    '~standard': {
      ...validationStd,
      ...(originalStd.jsonSchema ? { jsonSchema: originalStd.jsonSchema } : {}),
    },
    __mcpAioOriginalOutputSchema: original,
    __mcpAioValidationSchema: validation,
  }
  return wrapper as unknown as z.ZodTypeAny
}
