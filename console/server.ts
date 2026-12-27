import 'dotenv/config'
import { ComparisonRunNotFoundError } from './agent-env-mcp-server/src/store/dojo-comparison-guardian.js'
import { isLegacySwarmSimulation } from './agent-env-mcp-server/src/store/runs.js'
import { AsyncLocalStorage } from 'node:async_hooks'
import { spawn } from 'node:child_process'
import { createHash, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { appendFile, readdir, stat, unlink } from 'node:fs/promises'
import { createServer as createHttpServer } from 'node:http'
import { isIP } from 'node:net'
import { basename, dirname, extname, join, resolve } from 'node:path'
import { parse as parseQueryString } from 'node:querystring'
import { fileURLToPath } from 'node:url'
import { createBrotliDecompress, createGunzip, createInflate, gzipSync, type BrotliDecompress, type Gunzip, type Inflate } from 'node:zlib'
import { createRequire } from 'node:module'
import { workspaceProbe } from './src/server/workspace-probe.js'
import {
  diagnoseProjectBinding,
  listAllowedProjects,
  resolveAllowedProjectPath,
  verifyWriteBinding,
} from './src/server/project-binding.js'
import { createCatalogCache } from './src/server/catalog-cache.js'
import { installAsyncRouteErrorForwarding } from './src/server/async-route-errors.js'
import type { Client } from '@modelcontextprotocol/client'
import { createMcpHandler, InMemoryServerEventBus, InMemoryTransport, WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/server'
import express, { type NextFunction, type Request, type Response } from 'express'
import { z } from 'zod'

import { fetchProviderModels, runInferenceChatTurn, testInferenceProvider } from './agent-env-mcp-server/src/ai/router.js'
import { browserInfo } from './agent-env-mcp-server/src/browser/engine.js'
import { config as defaultConfig, type Config } from './agent-env-mcp-server/src/config.js'
import { runCodeDiagnostics, type DiagnosticsTool } from './agent-env-mcp-server/src/lib/code-diagnostics.js'
import { validateWorkspaceConfigs } from './agent-env-mcp-server/src/lib/config-validate.js'
import { DEV_TOOLKIT_OPS, runDevUtilityAsync } from './agent-env-mcp-server/src/lib/dev-toolkit.js'
import { buildWorkspaceImportGraph } from './agent-env-mcp-server/src/lib/import-graph.js'
import { runWorkspaceDoctor } from './agent-env-mcp-server/src/lib/workspace-doctor.js'
import { validateWorkspaceLinks } from './agent-env-mcp-server/src/lib/workspace-links.js'
import { auditWorkspaceEnvKeys } from './agent-env-mcp-server/src/lib/env-audit.js'
import { computeProjectMetrics } from './agent-env-mcp-server/src/lib/project-metrics.js'
import { auditWorkspaceDependencies } from './agent-env-mcp-server/src/lib/dep-audit.js'
import { auditWorkspaceLicenses } from './agent-env-mcp-server/src/lib/license-audit.js'
import { generateProjectSbom } from './agent-env-mcp-server/src/lib/project-sbom.js'
import {
  getMcpPreset,
  inspectPresetSecrets,
  prepareOrInstallPreset,
  recommendMcpPresetsForTask,
  searchMcpCatalog,
} from './agent-env-mcp-server/src/lib/mcp-catalog.js'
import { ResumableRunStore } from './agent-env-mcp-server/src/lib/resumable-run.js'
import {
  buildAgentPanelReport,
  buildPeriodValueReport,
} from './agent-env-mcp-server/src/lib/period-value-report.js'
import {
  buildApiContractDocument,
  diffApiContracts,
} from './agent-env-mcp-server/src/lib/api-contract.js'
import {
  generateHostSetupSnippet,
  listSupportedSetupHosts,
  validateHostClientConfig,
} from './agent-env-mcp-server/src/lib/host-setup-generator.js'
import { ToolHookStore } from './agent-env-mcp-server/src/lib/tool-hooks.js'
import {
  EvalReceiptStore,
  issueEvalReceipt,
  verifyEvalReceipt,
} from './agent-env-mcp-server/src/lib/eval-receipt.js'
import {
  EVAL_V1_GROUPS,
  loadEvalV1Tasks,
  scoreEvalV1Results,
} from './agent-env-mcp-server/src/lib/eval-v1-scorer.js'
import {
  buildSkillTriggerManifest,
  resolveSkillTriggers,
} from './agent-env-mcp-server/src/lib/skill-triggers.js'
import {
  compareSkillVersions,
  computeSkillEffectiveness,
  filterOutcomesToOwnedSessions,
} from './agent-env-mcp-server/src/lib/skill-effectiveness.js'
import {
  applyRepoSkillCandidate,
  evaluateRepoSkillCandidates,
  repoSkillSlug,
  scanSkillInstructions,
} from './agent-env-mcp-server/src/lib/skill-repo-preview.js'
import {
  SkillProvenanceStore,
  verifySkillManifest,
} from './agent-env-mcp-server/src/lib/skill-provenance.js'
import {
  filterVisibleMemoryRecords,
  isValidTeamMemoryRole,
  TeamMemoryGovernanceStore,
  type TeamMemoryProposalStatus,
  type TeamMemoryRole,
} from './agent-env-mcp-server/src/lib/team-memory-policy.js'
import { FleetCoordinatorStore } from './agent-env-mcp-server/src/lib/fleet-coordinator.js'
import {
  ModelBenchmarkStore,
  renderLeaderboardMarkdown,
} from './agent-env-mcp-server/src/lib/model-benchmark.js'
import {
  inspectToolOutput,
} from './agent-env-mcp-server/src/lib/output-guardrail.js'
import { evaluateSecurityPosture } from './agent-env-mcp-server/src/lib/security-posture.js'
import { analyzeTraceAnomalies } from './agent-env-mcp-server/src/lib/trace-anomaly.js'
import { buildToolObservability, toolGroupFor, type ToolObservabilityRow } from './agent-env-mcp-server/src/lib/tool-observability.js'
import { EFFECT_STATUSES } from './agent-env-mcp-server/src/lib/observability-effect.js'
import { SlaDeliveryService, SLA_DELIVERY_MAX_RECORDS, SLA_QUEUE_HISTORY_MAX, SLA_DELIVERY_RECORD_MAX_AGE_MS, SLA_QUEUE_HISTORY_MAX_AGE_MS, SLA_QUEUE_MAX_JOBS, SLA_DEAD_LETTER_MAX, SLA_DEAD_LETTER_MAX_AGE_MS, SLA_DELIVERY_DEDUPE_TTL_MS } from './agent-env-mcp-server/src/lib/sla-delivery.js'
import { buildSlaMetricsExport, renderSlaMetricsContent, slaMetricsSigningPayload, trimSlaMetricsChain, verifySlaMetricsChain, verifySlaMetricsExport, SLA_EXPORT_CHAIN_MAX_ENTRIES, SLA_EXPORT_CHAIN_MAX_AGE_MS, SLA_EXPORT_DIR_MAX_BYTES, SLA_EXPORT_FILE_MAX_COUNT, SLA_EXPORT_ORPHAN_MAX_AGE_MS, type SlaMetricsFormat } from './agent-env-mcp-server/src/lib/sla-metrics-export.js'
import { resolveSlaRoute } from './agent-env-mcp-server/src/lib/sla-routing.js'
import { buildOsirisFeedbackReadModel, buildOsirisTaskLoop } from './agent-env-mcp-server/src/lib/osiris-feedback.js'
import {
  REGRESSION_TRIGGERS,
  buildTaskRegression,
  buildTaskTrend,
  buildTaskVerification,
  buildRecommendationEffectivenessTimeline,
  buildSlaDigest,
  renderSlaDigestMarkdown,
  renderRecommendationEffectivenessCsv,
  renderRecommendationEffectivenessMarkdown,
  renderTaskInvestigationMarkdown,
  sortTasksByRegression,
  taskQueueSla,
  type TaskTrend,
} from './agent-env-mcp-server/src/lib/task-trend.js'
import {
  emitOtelObservabilityEvent,
  otelConfigFrom,
  type OtelObservabilityEventInput,
} from './agent-env-mcp-server/src/lib/otel.js'
import {
  buildFeedbackReadModel,
  buildFeedbackSummary,
  buildRecommendationsCsvRows,
  buildToolObservabilityCsv,
  buildToolRecommendations,
  listFeedbackReports,
  validateFeedbackReport,
  RECOMMENDATION_CSV_HEADER,
  RECOMMENDATION_KINDS,
  TOOL_LEARNING_FEEDBACK_FORMAT,
  encodeRecommendationCursor,
  parseRecommendationCursor,
  recommendationCursorMatchesContext,
  recommendationFilterContext,
  recommendationSortKey,
  type ToolObservabilityCsvEffectRow,
  type ToolObservabilityCsvFeedback,
  type ToolSchemaInfo,
} from './agent-env-mcp-server/src/lib/tool-learning.js'
import { FEEDBACK_MAX_REPORT_BYTES } from './agent-env-mcp-server/src/store/observability-feedback.js'
import { listTaskArchiveFiles, readTaskArchiveEntries } from './agent-env-mcp-server/src/lib/task-archive.js'
import {
  pruneObservabilityTasks,
  TASK_MAX_STORED,
  TASK_MAX_AGE_DAYS,
  validateTaskEvidence,
  type ObservabilityTask,
  type TaskQueueInput,
  type TaskRegressionInput,
  type TaskSurfacePin,
} from './agent-env-mcp-server/src/store/observability-tasks.js'
import {
  fetchPrivateRepoSkillText,
  validateRepoUrlNoEmbeddedCredentials,
} from './agent-env-mcp-server/src/lib/private-repo-auth.js'
import {
  buildOfflineSkillBundle,
  verifyOfflineSkillBundle,
} from './agent-env-mcp-server/src/lib/skill-offline-bundle.js'
import {
  previewSkillUpdateDiff,
  searchUnifiedCatalog,
  type CatalogProvider,
  type UnifiedCatalogInput,
} from './agent-env-mcp-server/src/lib/unified-catalog.js'
import { probeHostCli } from './agent-env-mcp-server/src/lib/host-cli-probe.js'
import { HostCliOpError, HostCliOpLedger } from './agent-env-mcp-server/src/lib/host-cli-ops.js'
import { previewCronSchedule } from './agent-env-mcp-server/src/lib/schedule-preview.js'
import {
  buildClientCompatibilityReport,
  exportSanitizedSettings,
  runPostUpdateSelfDiagnostics,
} from './agent-env-mcp-server/src/lib/operator-export.js'
import { lookupLibraryDocs } from './agent-env-mcp-server/src/lib/docs-lookup.js'
import { queryForgeApi } from './agent-env-mcp-server/src/lib/forge-api.js'
import { inspectNetworkTarget } from './agent-env-mcp-server/src/lib/net-inspect.js'
import { fetchWebIntel } from './agent-env-mcp-server/src/lib/research-feeds.js'
import { discoverMcpRegistryServers } from './agent-env-mcp-server/src/lib/registry-discover.js'
import { runWebSearch, type WebSearchProvider } from './agent-env-mcp-server/src/lib/web-search.js'
import { checkToolchain } from './agent-env-mcp-server/src/env/toolchain.js'
import { runDueGoldenEvaluations } from './agent-env-mcp-server/src/eval/nightly.js'
import { renderHostConfig } from './agent-env-mcp-server/src/hostconfig.js'
import {
  MCP_AUTH,
  MCP_ENDPOINT,
  MCP_PROTOCOL_ERAS,
  MCP_REGISTRY_NAME,
  MCP_SERVER_NAME,
  MCP_TRANSPORT,
  AGENT_FEEDBACK_LINK,
  AGENT_FEEDBACK_MEDIA_TYPE,
  agentFeedbackDiscovery,
  SERVER_CARD_NAME,
  protectedResourceMetadataUrl,
  readProductVersion,
} from './src/server/well-known.js'
import {
  AI_CATALOG_MEDIA_TYPE,
  AI_CATALOG_PATH,
  DISCOVERY_CACHE_CONTROL,
  MCP_SETUP_MEDIA_TYPE,
  MCP_SETUP_PATH,
  SERVER_CARD_MEDIA_TYPE,
  SERVER_CARD_PATH,
  acceptsMediaType,
  buildAiCatalog,
  buildMcpSetup,
  buildServerCard,
  etagFor,
  ifNoneMatchMatches,
} from './src/server/server-card.js'
import {
  buildServerManifestSignatureFields,
  manifestSigningPayload,
  type ServerManifestSignatureFields,
} from './src/server/server-manifest.js'
import { localDiscoveryBaseUrl, probeDiscovery } from './src/server/discovery.js'
import {
  classifyDeliveryListError,
  classifyReplayError,
  emptySummary,
  parseDeliveriesQuery,
  parseReplayBody,
  sanitizeDeliveries,
  sanitizeSubscription,
  sanitizeSummary,
  type SafeDelivery,
} from './src/server/event-deliveries.js'
import { encodeEventCursor } from './agent-env-mcp-server/src/store/events.js'
import { webhooksEnabled } from './agent-env-mcp-server/src/store/webhooks.js'
import { OAuthService, type OAuthResult, type OAuthSession } from './src/server/oauth.js'
import { dpopRequestUrl } from './src/server/oauth-dpop.js'
import {
  DEFAULT_LEGACY_MCP_LIMITS,
  LegacyEventBuffer,
  type LegacyMcpLimits,
} from './src/server/legacy-mcp.js'
import { reserveSseTicket, SSE_TICKETS_PER_CALLER, SseStreamLimiter } from './src/server/sse-tickets.js'
import { reserveScopeElevation } from './src/server/scope-elevations.js'
import { ModernBusPool } from './src/server/modern-bus-pool.js'
import { demoMode, hasSeedRows, stripSeedEntries } from './agent-env-mcp-server/src/lib/demo.js'
import { discoverComposeFiles, listHostContainers } from './agent-env-mcp-server/src/lib/container-inspect.js'
import { engineInfo } from './agent-env-mcp-server/src/lib/docker.js'
import { ensureDir, PathError, readTextFile, resolveInsideReal, walk, writeFileAtomic } from './agent-env-mcp-server/src/lib/fsx.js'
import { withLock } from './agent-env-mcp-server/src/lib/lock.js'
import { installStderrRedaction, redactMessage, redactText, redactTextKeepingFreshToken } from './agent-env-mcp-server/src/lib/redact.js'
import { auditCsv, buildAudit, parseAuditQuery } from './audit.js'
import { parseFeedbackQuery } from './src/server/feedback-query.js'
import {
  FEEDBACK_MAX_MESSAGE_CHARS,
  FEEDBACK_MAX_PER_HOUR,
  FEEDBACK_REVIEW_STATUSES,
  FEEDBACK_TYPES,
  type FeedbackEntry,
  type FeedbackReviewStatus,
} from './agent-env-mcp-server/src/store/feedback.js'
import { markUntrustedObject } from './agent-env-mcp-server/src/lib/untrusted.js'
import { describeError } from './agent-env-mcp-server/src/lib/result.js'
import { logSafeError } from './agent-env-mcp-server/src/lib/safe-log.js'
import {
  DEFAULT_REQUEST_LIMITS,
  bodyLimitForPath,
  formatByteLimit,
  requestLimitsHealthSummary,
  resolveRequestLimits,
  type RequestLimits,
} from './agent-env-mcp-server/src/lib/request-limits.js'
import {
  describeUnexpectedError,
  internalErrorResponse,
  newCorrelationId,
} from './agent-env-mcp-server/src/lib/handler-error.js'
import { LIST_CACHE_HINTS, LIST_PAGE_SIZE } from './agent-env-mcp-server/src/lib/list-order.js'
import { collectProductReport } from './agent-env-mcp-server/src/product/metrics.js'
import { evaluateSloAlertChanges } from './agent-env-mcp-server/src/product/slo-alerts.js'
import { localizeSeed } from './agent-env-mcp-server/src/lib/seed-lang.js'
import { resolveMcpLang, resolveServerLang, st } from './src/server/i18n-server.js'
import { buildProbeCatalog, probeToolSearch } from './src/server/tool-search-probe.js'
import { isProbeLang } from './src/lib/tool-search-probe.js'
import { localizeServerErrorPayload, localizeServerText } from './src/server/error-i18n.js'
import { registerConsolidatedRoutes } from './src/server/consolidated-routes.js'
import { previousAssets } from './src/server/previous-assets.js'
import { storagePressure } from './src/server/storage-pressure.js'
import { startupTiming } from './src/server/startup-timing.js'
import { observeDashboardRead } from './src/server/dashboard-read.js'
import { AutoUpdateManager, type AutoUpdateDeps } from './src/server/auto-update.js'
import { buildMcpServerInstance, createUnifiedStores, runWithMcpRequestState, type UnifiedStores } from './agent-env-mcp-server/src/runtime.js'
import { ClientRootsRegistry } from './agent-env-mcp-server/src/lib/client-roots.js'
import { consoleRoot, shippedAsset, stdioEntry } from './agent-env-mcp-server/src/lib/asset-paths.js'
import { readSurfacePin } from './agent-env-mcp-server/src/lib/surface-pin.js'
import { surfaceDigestEntry } from './agent-env-mcp-server/src/lib/surface-manifest.js'
import { neutralizeDiscoveryValue } from './agent-env-mcp-server/src/lib/discovery-neutralize.js'
import { bridgeServersForOperator } from './agent-env-mcp-server/src/store/bridge.js'
import { clientDeclaresMcpApps } from './agent-env-mcp-server/src/mcp-apps/spec.js'
import { createDemoGitService } from './src/server/demo-git.js'
import { GitService } from './agent-env-mcp-server/src/git/service.js'
import { analyzeCodeHealth, CODE_HEALTH_ACTIONS, CODE_HEALTH_MAX_FINDINGS } from './agent-env-mcp-server/src/lib/code-health.js'
import { parseUnifiedDiff } from './agent-env-mcp-server/src/lib/code-intel.js'
import { GroundedReflectionStore } from './agent-env-mcp-server/src/store/grounded-reflections.js'
import { OutcomeStore } from './agent-env-mcp-server/src/store/outcomes.js'
import {
  buildCycleProposals,
  renderContinuousImprovementReport,
  IMPROVEMENT_CATEGORIES,
  IMPROVEMENT_DECISIONS,
  type ImprovementCategory,
  type ImprovementDecision,
} from './agent-env-mcp-server/src/store/continuous-improvement.js'
import {
  collectCycleInput,
  collectKpiReport,
  type ContinuousImprovementDeps,
} from './agent-env-mcp-server/src/tools/continuous-improvement.js'
import { InvalidRagCollectionError } from './agent-env-mcp-server/src/store/rag.js'
import { RunAdmissionError } from './agent-env-mcp-server/src/store/runs.js'
import {
  AGENT_ID_PATTERNS,
  agentLimitState,
  collectAgentActivity,
  collectFleetReport,
  sequentialCommand,
  SWARM_MODES,
  type AgentActivitySources,
} from './agent-env-mcp-server/src/store/agent-control.js'
import { classifyIrreversibleCall } from './agent-env-mcp-server/src/irreversible/guard.js'
import {
  approvalsOutOfBandEnabled,
  OobApprovalStore,
  oobApprovalsFileFor,
} from './agent-env-mcp-server/src/irreversible/oob-approvals.js'
import {
  APPROVAL_ID_HEADER,
  authDenial,
  consentDenial,
  makeAuthorizationDenial,
  NEXT_STEP_GATEWAY,
  UNKNOWN_PROFILE_MESSAGE,
  type AuthorizationDenial,
} from './agent-env-mcp-server/src/lib/authorization-denial.js'
import { PromotionStore } from './agent-env-mcp-server/src/store/promotions.js'
import {
  INSTINCT_ACTION_MAX,
  INSTINCT_ID_PATTERN,
  INSTINCT_PROJECT_PATTERN,
  INSTINCT_SOURCES,
  INSTINCT_TRIGGER_MAX,
} from './agent-env-mcp-server/src/store/instincts.js'
import { ReceiptStore } from './agent-env-mcp-server/src/store/routing.js'
import { resolvePromptSkill } from './agent-env-mcp-server/src/lib/prompt-skill.js'
import { approvedVersion } from './agent-env-mcp-server/src/lib/skill-vectors.js'
import { catalogSchedule, loadCatalog } from './agent-env-mcp-server/src/sources/catalog.js'
import { SKILL_SYNC_MAX_RUNS, SKILL_SYNC_MAX_BACKOFFS, SKILL_SYNC_MAX_STATE_BYTES, SKILL_SYNC_RUNS_MAX_AGE_MS, SKILL_SYNC_BACKOFF_MAX_AGE_MS, SkillSyncService } from './agent-env-mcp-server/src/sources/sync.js'
import { importFromSource } from './agent-env-mcp-server/src/sources/import.js'
import { previewRepoSkills } from './agent-env-mcp-server/src/sources/repo.js'
import {
  buildAgentExecutiveSummary,
  type DojoTemplateCategory,
} from './agent-env-mcp-server/src/store/dojo-templates-executive.js'
import type { CronJobRecord, WebhookRecord } from './agent-env-mcp-server/src/store/automations.js'
import {
  GOAL_CRITERION_KINDS,
  GOAL_PRIORITIES,
  GOAL_STATUSES,
} from './agent-env-mcp-server/src/store/goals.js'
import { nodeRef, type GraphEntityKind, type GraphRelation } from './agent-env-mcp-server/src/store/graph.js'
import { renderPromptTemplate } from './agent-env-mcp-server/src/store/prompts.js'
import { ReflectionTargetChanged } from './agent-env-mcp-server/src/store/reflection-write.js'
import { TASK_STATUSES, TaskConflictError, type TaskStatus } from './agent-env-mcp-server/src/store/tasks.js'
import { hasScope, SCOPES, type Scope } from './agent-env-mcp-server/src/store/tokens.js'
import { measureFederationContextCost, readyUsage } from './agent-env-mcp-server/src/federation/budget.js'
import { publicUpstreamRecord, type UpstreamStoreOptions } from './agent-env-mcp-server/src/federation/store.js'
import { UPSTREAM_LIMIT, UpstreamError } from './agent-env-mcp-server/src/federation/validation.js'
import { getResilienceService } from './agent-env-mcp-server/src/lib/resilience.js'
import { tokenBudgetFromConfig } from './agent-env-mcp-server/src/lib/token-budget.js'
import { shortTokenLabel } from './agent-env-mcp-server/src/lib/operator-alerts.js'
import { renderPrometheusMetrics, type PrometheusBudgetSample } from './agent-env-mcp-server/src/lib/prometheus-metrics.js'
import {
  TOKEN_BUDGET_DEFAULT_MODE,
  TOKEN_BUDGET_DEFAULT_WARNING_PCT,
  forecastTokenBudget,
} from './agent-env-mcp-server/src/lib/token-period-budget.js'
import {
  CURSOR_TOOL_LIMIT,
  enforceTokenMcpPolicy,
  ESTIMATED_TOKENS_PER_TOOL_SCHEMA,
  MCP_CLIENT_PROFILES,
  MCP_PROFILE_IDS,
  resolveMcpProfileSelection,
  sanitizeAgentLabel,
  sanitizeSessionId,
  TOOL_GROUPS,
  type McpProfileId,
} from './agent-env-mcp-server/src/tools/env.js'
import { buildUsageBudget, newSessionId } from './agent-env-mcp-server/src/tools/telemetry.js'
import { executeWorkflowDefinition } from './agent-env-mcp-server/src/tools/workflows.js'
import {
  AgentRunnerManager,
  evaluateRunAgainstSuite,
  generateSessionReflectionWithGemini,
  indexEntityEmbedding,
  isGeminiConfigured,
  querySemanticEmbeddings,
  ServerEventHub,
} from './src/server/ai-engine.js'
import {
  analyzeAgentExecutionPatterns,
  applyProfilerSuggestion,
  estimateTaskCost,
} from './agent-env-mcp-server/src/lib/profiler.js'
import { buildAgentHealthReport } from './src/server/agent-health.js'
import { BatchRunnerManager } from './src/server/batch-runner.js'
import { CollaborationRunnerManager } from './src/server/collab-runner.js'
import { buildGraphSnapshot, searchMemoryGraph } from './src/server/graph-search.js'
import { buildPerformanceHeatmapReport } from './src/server/performance-heatmap.js'
import { InferenceLatencyMonitorStore } from './src/server/latency-monitor.js'
import { seedInitialWorkspaceIfEmpty } from './src/server/seed.js'
import { reindexAllSkillVectors, semanticSearchSkills } from './src/server/skill-semantic.js'
import { buildAgentTimelineDetail, DojoReplayStore, listTimelineSessions } from './src/server/timeline-debugger.js'
import { MemoryFusionStore } from './src/server/memory-fusion.js'
import { TracePromptOptimizerStore } from './src/server/trace-prompt-optimizer.js'
import { TrainingSessionStore } from './src/server/training-sessions.js'
import { GlobalResourceGovernorService } from './src/server/resource-governor.js'
import { DojoTaskSchedulerService } from './src/server/dojo-scheduler.js'
import { ALL_AUTO_MILESTONES } from './agent-env-mcp-server/src/store/snapshots.js'


interface OperatorAuthRecord {
  version: 1
  salt: string
  hash: string
  claimedAt: string
}

interface ActiveSessionGrant {
  token: string
  role: 'admin' | 'agent'
  label: string
  scopes: Scope[]
  expiresAt: number
  /** R131: TokenStore record behind a login with an OAuth access token, for logout cleanup. */
  tokenId?: string | null
}

interface SseStreamTicket {
  ticket: string
  expiresAt: number
  ownerKey?: string
}

/**
 * The protocol revisions `/mcp` serves. The 2026-07-28 envelope path is the
 * modern era (`server/discover`, `_meta`, `resultType`); a client that opens
 * with `initialize` stays on its 2025-era revision and is answered per request
 * without a session, exactly as before this revision existed. `server/discover`
 * lists only the modern revision by design (2025-era revisions are negotiated
 * in `initialize`), so this table is also what `/api/mcp/profiles` reports.
 */
export { MCP_PROTOCOL_ERAS }

interface AuthenticatedCaller {
  role: 'admin' | 'agent'
  label: string
  scopes: Scope[]
  tokenId?: string | null
  agentId?: string | null
  mcpProfile?: McpProfileId | null
  mcpAllowedGroups?: string[] | null
  defaultSessionId?: string | null
  dpopJkt?: string | null
}

interface McpExchangeState {
  scopeChallengeHeader: string | null
  approvalTriggered: boolean
  /** R125: HTTP Retry-After in seconds when tools/call was rate limited. */
  rateLimitRetryAfterSec: number | null
  /** R210: HTTP Retry-After in seconds when a per-token period budget refused tools/call. */
  tokenBudgetRetryAfterSec: number | null
}

// Per-HTTP-exchange state read by callbacks installed once on a legacy session
// server. AsyncLocalStorage keeps concurrent requests on one session apart.
const mcpExchangeStorage = new AsyncLocalStorage<McpExchangeState>()

interface LegacyMcpSession {
  id: string
  ownerKey: string
  profileId: string
  agent: string
  clampedByToken: boolean
  registeredToolsCount: number
  estimatedSchemaTokens: number
  transport: WebStandardStreamableHTTPServerTransport
  server: { close: () => Promise<void>; connect: (transport: WebStandardStreamableHTTPServerTransport) => Promise<void> }
  /** R159: URIs this session subscribed to with resources/subscribe. */
  subscribedResourceUris: Set<string>
  /** R159: send notifications/resources/updated to this session only. */
  sendResourceUpdated: (uri: string) => Promise<void>
  /** R164: send notifications/resources/list_changed to this session only. */
  sendResourceListChanged: () => Promise<void>
  /** R170: send notifications/tools/list_changed to this session only. */
  sendToolListChanged: () => Promise<void>
  ensureTools?: () => number
  eventView: ReturnType<LegacyEventBuffer['view']>
  createdAt: number
  lastSeenAt: number
}

interface LegacyInFlightEntry {
  key: string
  sessionId: string
  ownerKey: string
  requestId: string | number
  method: string
  controller: AbortController
  startedAt: number
}

interface ExternalMcpSessionSummary {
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

function constantTimeMatch(a: string, b: string): boolean {
  const bufA = Buffer.from(a)
  const bufB = Buffer.from(b)
  if (bufA.length !== bufB.length) return false
  return timingSafeEqual(bufA, bufB)
}

function hashPasscode(passcode: string, saltHex: string): string {
  return scryptSync(passcode, Buffer.from(saltHex, 'hex'), 64).toString('hex')
}

export const SUPPORTED_REQUEST_ENCODINGS = ['gzip', 'deflate', 'br'] as const
export const REQUEST_BODY_JSON_LIMIT_BYTES = DEFAULT_REQUEST_LIMITS.maxBodyBytes
export const REQUEST_BODY_FORM_LIMIT_BYTES = DEFAULT_REQUEST_LIMITS.maxFormBytes

interface RequestBodyError {
  status: number
  error: string
  code: string
  hint: string
  limitBytes?: number
  limitCount?: number
  declaredBytes?: number
  timeoutMs?: number
}

type RequestBodyReadResult = { ok: true; text: string } | { ok: false; error: RequestBodyError }
type RawBodyReadResult = { ok: true } | { ok: false; error: RequestBodyError }
type RequestBodyDecoder = BrotliDecompress | Gunzip | Inflate
type LimitedRequest = Request & { _body?: boolean; _limitRejected?: boolean }

function requestHasBody(req: Request): boolean {
  if (req.headers['transfer-encoding'] !== undefined) return true
  const contentLength = req.headers['content-length']
  if (contentLength === undefined) return false
  const raw = Array.isArray(contentLength) ? contentLength[0] : contentLength
  const parsed = Number.parseInt(String(raw).trim(), 10)
  return Number.isFinite(parsed) && parsed > 0
}

function requestPath(req: Request): string {
  if (typeof req.path === 'string' && req.path) return req.path
  const raw = typeof req.originalUrl === 'string' ? req.originalUrl : req.url
  return String(raw ?? '/').split('?', 1)[0] || '/'
}

function headerContentType(req: Request): string {
  const raw = req.headers['content-type']
  return Array.isArray(raw) ? raw.join(',') : (raw ?? '')
}

/**
 * Send one short JSON error and stop reading the body. Connection: close makes
 * Node close the socket after the response flush, so a refused sender cannot
 * keep a worker busy streaming the rest of a huge body.
 */
function sendRequestBodyError(req: Request, res: Response, error: RequestBodyError): void {
  const request = req as LimitedRequest
  request._limitRejected = true
  if (res.headersSent || res.writableEnded || res.destroyed) return
  res.setHeader('Connection', 'close')
  res.setHeader('Content-Type', 'application/json; charset=utf-8')
  res.setHeader('Cache-Control', 'no-store')
  res.status(error.status).send(
    JSON.stringify({
      error: error.error,
      code: error.code,
      hint: error.hint,
      ...(error.limitBytes !== undefined ? { limitBytes: error.limitBytes } : {}),
      ...(error.limitCount !== undefined ? { limitCount: error.limitCount } : {}),
      ...(error.declaredBytes !== undefined ? { declaredBytes: error.declaredBytes } : {}),
      ...(error.timeoutMs !== undefined ? { timeoutMs: error.timeoutMs } : {}),
    }),
  )
  req.pause()
}

function unsupportedContentEncodingError(encoding: string): RequestBodyError {
  return {
    status: 415,
    error: `Unsupported Content-Encoding "${encoding}". Supported encodings: gzip, deflate, br.`,
    code: 'UNSUPPORTED_CONTENT_ENCODING',
    hint: 'Send the request body with Content-Encoding: gzip, deflate or br, or omit the Content-Encoding header.',
  }
}

function invalidCompressedBodyError(encoding: string): RequestBodyError {
  return {
    status: 400,
    error: `Invalid compressed request body for Content-Encoding: ${encoding}.`,
    code: 'INVALID_CONTENT_ENCODING',
    hint: 'Send a valid gzip, deflate or br stream, or omit the Content-Encoding header.',
  }
}

function tooLargeBodyError(limitBytes: number): RequestBodyError {
  const label = formatByteLimit(limitBytes)
  return {
    status: 413,
    error: `Ciało żądania jest za duże (limit ${label}).`,
    code: 'REQUEST_BODY_TOO_LARGE',
    hint: `Send a request body of at most ${label} after decompression.`,
    limitBytes,
  }
}

function unsupportedMediaTypeError(path: string): RequestBodyError {
  const mcp = path.toLowerCase() === '/mcp'
  return {
    status: 415,
    error: mcp
      ? 'Unsupported Media Type: Content-Type must be application/json.'
      : 'Unsupported Media Type: Content-Type must be application/json or application/x-www-form-urlencoded.',
    code: 'UNSUPPORTED_MEDIA_TYPE',
    hint: mcp
      ? 'Send the request body as application/json.'
      : 'Send the request body as application/json or application/x-www-form-urlencoded.',
  }
}

function invalidJsonError(): RequestBodyError {
  return {
    status: 400,
    error: 'Nieprawidłowy JSON w żądaniu.',
    code: 'INVALID_JSON',
    hint: 'Send a valid JSON object or array.',
  }
}

function unreadableBodyError(): RequestBodyError {
  return {
    status: 400,
    error: 'Nie udało się odczytać ciała żądania.',
    code: 'REQUEST_BODY_UNREADABLE',
    hint: 'Resend the request body.',
  }
}

function slowBodyTimeoutError(timeoutMs: number): RequestBodyError {
  return {
    status: 408,
    error: `Request body was not received in time (slow-body timeout ${timeoutMs} ms).`,
    code: 'SLOW_BODY_TIMEOUT',
    hint: `Send the complete request body within ${timeoutMs} ms.`,
    timeoutMs,
  }
}

function requestTimeoutError(timeoutMs: number): RequestBodyError {
  return {
    status: 408,
    error: `Request timed out (limit ${timeoutMs} ms).`,
    code: 'REQUEST_TIMEOUT',
    hint: 'Retry the request.',
    timeoutMs,
  }
}

function cursorTooLongError(limits: RequestLimits): RequestBodyError {
  return {
    status: 400,
    error: `Cursor is too long (limit ${limits.maxCursorLength} characters).`,
    code: 'CURSOR_TOO_LARGE',
    hint: `Send a cursor of at most ${limits.maxCursorLength} characters.`,
  }
}

function sessionIdTooLongError(limits: RequestLimits): RequestBodyError {
  return {
    status: 400,
    error: `Session id is too long (limit ${limits.maxSessionIdLength} characters).`,
    code: 'SESSION_ID_TOO_LARGE',
    hint: `Send a session id of at most ${limits.maxSessionIdLength} characters.`,
  }
}

function stopRequestBodyUpstream(req: Request, decoder: RequestBodyDecoder | null): void {
  if (decoder) {
    req.unpipe(decoder)
    decoder.destroy()
  }
  req.pause()
}

function readDecodedRequestBody(
  req: Request,
  encoding: string,
  limitBytes: number,
  slowBodyTimeoutMs: number,
): Promise<RequestBodyReadResult> {
  return new Promise((resolve) => {
    let decoder: RequestBodyDecoder | null = null
    if (encoding === 'gzip') decoder = createGunzip()
    else if (encoding === 'deflate') decoder = createInflate()
    else if (encoding === 'br') decoder = createBrotliDecompress()
    const chunks: Buffer[] = []
    let total = 0
    let settled = false
    const timer = setTimeout(() => {
      if (settled) return
      stopRequestBodyUpstream(req, decoder)
      finish({ ok: false, error: slowBodyTimeoutError(slowBodyTimeoutMs) })
    }, slowBodyTimeoutMs)
    timer.unref?.()
    const cleanup = (): void => {
      clearTimeout(timer)
      if (decoder) {
        decoder.removeListener('data', onData)
        decoder.removeListener('end', onEnd)
        decoder.removeListener('error', onDecoderError)
      } else {
        req.removeListener('data', onData)
        req.removeListener('end', onEnd)
      }
      req.removeListener('error', onRequestError)
      req.removeListener('aborted', onRequestError)
    }
    const finish = (result: RequestBodyReadResult): void => {
      if (settled) return
      settled = true
      cleanup()
      resolve(result)
    }
    const onData = (chunk: Buffer | string): void => {
      const buffer = typeof chunk === 'string' ? Buffer.from(chunk) : chunk
      total += buffer.length
      if (total > limitBytes) {
        // Refuse while streaming: the parser never buffers bytes above the cap.
        stopRequestBodyUpstream(req, decoder)
        finish({ ok: false, error: tooLargeBodyError(limitBytes) })
        return
      }
      chunks.push(buffer)
    }
    const onEnd = (): void => {
      finish({ ok: true, text: Buffer.concat(chunks, total).toString('utf8') })
    }
    const onDecoderError = (): void => {
      stopRequestBodyUpstream(req, decoder)
      finish({ ok: false, error: invalidCompressedBodyError(encoding) })
    }
    const onRequestError = (): void => {
      finish({ ok: false, error: unreadableBodyError() })
    }
    if (decoder) {
      decoder.on('error', onDecoderError)
      decoder.on('data', onData)
      decoder.on('end', onEnd)
      req.on('error', onRequestError)
      req.on('aborted', onRequestError)
      req.pipe(decoder)
    } else {
      req.on('error', onRequestError)
      req.on('aborted', onRequestError)
      req.on('data', onData)
      req.on('end', onEnd)
    }
  })
}

/** Drain a body whose content type is not JSON/form, without buffering it. */
function readRawRequestBody(req: Request, limitBytes: number, slowBodyTimeoutMs: number): Promise<RawBodyReadResult> {
  return new Promise((resolve) => {
    let total = 0
    let settled = false
    const timer = setTimeout(() => {
      if (settled) return
      req.pause()
      finish({ ok: false, error: slowBodyTimeoutError(slowBodyTimeoutMs) })
    }, slowBodyTimeoutMs)
    timer.unref?.()
    const cleanup = (): void => {
      clearTimeout(timer)
      req.removeListener('data', onData)
      req.removeListener('end', onEnd)
      req.removeListener('error', onRequestError)
      req.removeListener('aborted', onRequestError)
    }
    const finish = (result: RawBodyReadResult): void => {
      if (settled) return
      settled = true
      cleanup()
      resolve(result)
    }
    const onData = (chunk: Buffer | string): void => {
      total += typeof chunk === 'string' ? Buffer.byteLength(chunk, 'utf8') : chunk.length
      if (total > limitBytes) {
        req.pause()
        finish({ ok: false, error: tooLargeBodyError(limitBytes) })
      }
    }
    const onEnd = (): void => finish({ ok: true })
    const onRequestError = (): void => finish({ ok: false, error: unreadableBodyError() })
    req.on('error', onRequestError)
    req.on('aborted', onRequestError)
    req.on('data', onData)
    req.on('end', onEnd)
  })
}

function parseJsonRequestBody(text: string): unknown {
  if (text.length === 0) return {}
  const first = /^[\x20\x09\x0a\x0d]*([^\x20\x09\x0a\x0d])/.exec(text)?.[1]
  if (first !== '{' && first !== '[') throw new SyntaxError('strict violation')
  return JSON.parse(text)
}

function checkOversizedIdentifiers(parsed: unknown, limits: RequestLimits): RequestBodyError | null {
  const records: Array<Record<string, unknown>> = []
  if (Array.isArray(parsed)) {
    for (const item of parsed) if (item && typeof item === 'object' && !Array.isArray(item)) records.push(item as Record<string, unknown>)
  } else if (parsed && typeof parsed === 'object') {
    records.push(parsed as Record<string, unknown>)
  }
  for (const record of records) {
    const candidates: Array<Record<string, unknown>> = [record]
    for (const key of ['params', 'arguments']) {
      const nested = record[key]
      if (nested && typeof nested === 'object' && !Array.isArray(nested)) candidates.push(nested as Record<string, unknown>)
    }
    for (const candidate of candidates) {
      if (typeof candidate.cursor === 'string' && candidate.cursor.length > limits.maxCursorLength) {
        return cursorTooLongError(limits)
      }
      for (const key of ['session', 'sessionId']) {
        if (typeof candidate[key] === 'string' && (candidate[key] as string).length > limits.maxSessionIdLength) {
          return sessionIdTooLongError(limits)
        }
      }
    }
  }
  return null
}

function queryValueTooLong(value: unknown, maxLength: number): boolean {
  if (typeof value === 'string') return value.length > maxLength
  if (Array.isArray(value)) return value.some((item) => typeof item === 'string' && item.length > maxLength)
  return false
}

function headerValueTooLong(value: string | string[] | undefined, maxLength: number): boolean {
  if (value === undefined) return false
  if (Array.isArray(value)) return value.some((item) => item.length > maxLength)
  return value.length > maxLength
}

/**
 * R475: request-door guard. Header count/bytes, oversized cursor/session ids,
 * the declared Content-Length cap and the overall request timer all run before
 * the body parser, so a declared huge body is refused before any body byte is
 * read.
 */
function createRequestGuard(limits: RequestLimits): (req: Request, res: Response, next: NextFunction) => void {
  return (req, res, next) => {
    const rawHeaders = req.rawHeaders ?? []
    const headerCount = Math.floor(rawHeaders.length / 2)
    if (headerCount > limits.maxHeaderCount) {
      sendRequestBodyError(req, res, {
        status: 431,
        error: `Too many request headers (limit ${limits.maxHeaderCount}).`,
        code: 'TOO_MANY_HEADERS',
        hint: `Send at most ${limits.maxHeaderCount} request headers.`,
        limitCount: limits.maxHeaderCount,
      })
      return
    }
    let headerBytes = 0
    for (let i = 0; i < rawHeaders.length; i += 2) {
      headerBytes +=
        Buffer.byteLength(String(rawHeaders[i] ?? ''), 'utf8') +
        Buffer.byteLength(String(rawHeaders[i + 1] ?? ''), 'utf8') +
        4
    }
    if (headerBytes > limits.maxHeaderBytes) {
      sendRequestBodyError(req, res, {
        status: 431,
        error: `Request headers are too large (limit ${formatByteLimit(limits.maxHeaderBytes)}).`,
        code: 'HEADERS_TOO_LARGE',
        hint: `Send request headers of at most ${formatByteLimit(limits.maxHeaderBytes)}.`,
        limitBytes: limits.maxHeaderBytes,
      })
      return
    }
    let query: Record<string, unknown>
    try {
      query = (req.query && typeof req.query === 'object' ? req.query : {}) as Record<string, unknown>
    } catch {
      sendRequestBodyError(req, res, {
        status: 400,
        error: 'Invalid query string.',
        code: 'MALFORMED_QUERY',
        hint: 'Send a valid query string.',
      })
      return
    }
    for (const key of ['cursor', 'cursorToken']) {
      if (queryValueTooLong(query[key], limits.maxCursorLength)) {
        sendRequestBodyError(req, res, cursorTooLongError(limits))
        return
      }
    }
    for (const key of ['session', 'sessionId']) {
      if (queryValueTooLong(query[key], limits.maxSessionIdLength)) {
        sendRequestBodyError(req, res, sessionIdTooLongError(limits))
        return
      }
    }
    for (const name of ['mcp-session-id', 'x-mcp-session-id']) {
      if (headerValueTooLong(req.headers[name], limits.maxSessionIdLength)) {
        sendRequestBodyError(req, res, sessionIdTooLongError(limits))
        return
      }
    }
    if (headerValueTooLong(req.headers['last-event-id'], limits.maxCursorLength)) {
      sendRequestBodyError(req, res, cursorTooLongError(limits))
      return
    }
    if (requestHasBody(req)) {
      const rawLength = req.headers['content-length']
      if (rawLength !== undefined) {
        const single = Array.isArray(rawLength) ? rawLength[0] : rawLength
        const trimmed = String(single ?? '').trim()
        if (/^\d+$/.test(trimmed)) {
          const declared = Number.parseInt(trimmed, 10)
          if (Number.isSafeInteger(declared)) {
            const pathLimit = bodyLimitForPath(requestPath(req), limits, headerContentType(req))
            if (declared > pathLimit.limitBytes) {
              sendRequestBodyError(req, res, { ...tooLargeBodyError(pathLimit.limitBytes), declaredBytes: declared })
              return
            }
          }
        }
      }
    }
    const timer = setTimeout(() => {
      if (res.headersSent || res.writableEnded || res.destroyed) return
      sendRequestBodyError(req, res, requestTimeoutError(limits.requestTimeoutMs))
    }, limits.requestTimeoutMs)
    timer.unref?.()
    const clear = (): void => clearTimeout(timer)
    res.once('finish', clear)
    res.once('close', clear)
    next()
  }
}

/**
 * R321 + R475: one bounded request-body parser for every route. JSON and form
 * routes keep the decompressed cap (gzip, deflate, br); a non-JSON/form body
 * is drained only up to the same path cap, then gets a clear 415. Every body
 * read has a slow-body deadline and stops reading as soon as the cap is hit.
 */
function createRequestBodyParser(limits: RequestLimits): (req: Request, res: Response, next: NextFunction) => void {
  return (req, res, next) => {
    const request = req as LimitedRequest
    if (request._body) {
      next()
      return
    }
    if (req.body === undefined) req.body = {}
    if (!requestHasBody(req)) {
      next()
      return
    }
    const rawEncoding = req.headers['content-encoding']
    const presentedEncoding = (Array.isArray(rawEncoding) ? rawEncoding.join(',') : (rawEncoding ?? '')).trim().toLowerCase()
    const encoding = presentedEncoding === '' ? 'identity' : presentedEncoding
    if (encoding !== 'identity' && !(SUPPORTED_REQUEST_ENCODINGS as readonly string[]).includes(encoding)) {
      sendRequestBodyError(req, res, unsupportedContentEncodingError(presentedEncoding || 'unknown'))
      return
    }
    const path = requestPath(req)
    const presentedContentType = headerContentType(req)
    const mediaType = presentedContentType.split(';', 1)[0]!.trim().toLowerCase()
    const isJson = mediaType === 'application/json'
    const isForm = mediaType === 'application/x-www-form-urlencoded'
    const pathLimit = bodyLimitForPath(path, limits, presentedContentType)
    if (!isJson && !isForm) {
      void readRawRequestBody(req, pathLimit.limitBytes, limits.slowBodyTimeoutMs).then((result) => {
        if (res.headersSent || request._limitRejected) return
        if (!result.ok) {
          sendRequestBodyError(req, res, result.error)
          return
        }
        sendRequestBodyError(req, res, unsupportedMediaTypeError(path))
      })
      return
    }
    const charset = /;\s*charset\s*=\s*"?([^";\s]+)"?/i.exec(presentedContentType)?.[1]?.toLowerCase() ?? 'utf-8'
    if (!charset.startsWith('utf-')) {
      sendRequestBodyError(req, res, {
        status: 415,
        error: `Unsupported charset "${charset}" for ${mediaType} request body.`,
        code: 'UNSUPPORTED_CHARSET',
        hint: 'Send the request body as UTF-8.',
      })
      return
    }
    void readDecodedRequestBody(req, encoding, pathLimit.limitBytes, limits.slowBodyTimeoutMs).then((result) => {
      if (res.headersSent || request._limitRejected) return
      if (!result.ok) {
        sendRequestBodyError(req, res, result.error)
        return
      }
      let parsed: unknown
      if (isJson) {
        try {
          parsed = parseJsonRequestBody(result.text)
        } catch {
          sendRequestBodyError(req, res, invalidJsonError())
          return
        }
      } else {
        parsed = parseQueryString(result.text)
      }
      const identifierError = checkOversizedIdentifiers(parsed, limits)
      if (identifierError) {
        sendRequestBodyError(req, res, identifierError)
        return
      }
      req.body = parsed
      request._body = true
      next()
    })
  }
}

/**
 * Send the built text assets gzipped.
 *
 * The bundle, the stylesheet and the boot script are text: a gzip stream sends
 * them several times smaller, and the first paint waits for every one of those
 * bytes. Each file is compressed once and the result is kept, so the cost lands
 * on the first request instead of on every request.
 */
function gzipAssets(root: string): (req: Request, res: Response, next: NextFunction) => void {
  const compressed = new Map<string, Buffer>()
  const TEXT_ASSET = /^\/(?:assets\/)?[\w.-]+\.(?:js|css|html|svg|json)$/
  return (req, res, next) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') return next()
    if (!TEXT_ASSET.test(req.path)) return next()
    if (!(req.headers['accept-encoding'] ?? '').includes('gzip')) return next()
    const file = join(root, req.path)
    try {
      let body = compressed.get(file)
      if (!body) {
        body = gzipSync(readFileSync(file), { level: 9 })
        compressed.set(file, body)
      }
      res.setHeader('Content-Encoding', 'gzip')
      res.setHeader('Vary', 'Accept-Encoding')
      res.setHeader('Content-Type', contentTypeFor(req.path))
      res.setHeader('Cache-Control', 'public, max-age=0, must-revalidate')
      res.setHeader('Content-Length', String(body.byteLength))
      res.end(req.method === 'HEAD' ? undefined : body)
    } catch {
      next()
    }
  }
}

function contentTypeFor(file: string): string {
  if (file.endsWith('.js')) return 'text/javascript; charset=utf-8'
  if (file.endsWith('.css')) return 'text/css; charset=utf-8'
  if (file.endsWith('.html')) return 'text/html; charset=utf-8'
  if (file.endsWith('.svg')) return 'image/svg+xml'
  return 'application/json; charset=utf-8'
}

startupDiag('modules-loaded')

function startupDiag(label: string): void {
  if (process.env.AGENT_ENV_STARTUP_DIAGNOSTICS !== '1') return
  const m = process.memoryUsage()
  process.stderr.write(
    `[startup] ${label} t=${performance.now().toFixed(1)}ms rss=${(m.rss / 1048576).toFixed(1)} heapUsed=${(m.heapUsed / 1048576).toFixed(1)} heapTotal=${(m.heapTotal / 1048576).toFixed(1)} external=${(m.external / 1048576).toFixed(1)}\n`,
  )
}

async function createMcpClient(options: ConstructorParameters<typeof import('@modelcontextprotocol/client').Client>[0]): Promise<Client> {
  const { Client } = await import('@modelcontextprotocol/client')
  return new Client(options)
}

/** R110: every untrusted feedback read view goes through the shared content boundary. */
function markFeedbackEntryForRead(entry: FeedbackEntry): FeedbackEntry & { _untrustedContent?: Record<string, unknown> } {
  return markUntrustedObject(entry as unknown as Record<string, unknown>, {
    surface: 'feedback',
    identifier: `feedback:${entry.id}`,
    reviewed: entry.reviewStatus === 'reviewed',
    suspicious: entry.suspicious,
    hashSource: entry.message,
  }) as unknown as FeedbackEntry & { _untrustedContent?: Record<string, unknown> }
}

// R461: the health and cost view reads the measured profile report and runs the
// same code-health analyzer the code_health tool uses, without adding a tool.
const PROFILE_COST_ARTIFACT = 'profile-token-cost.generated.json'

interface ProfileCostArtifactRow {
  id: string
  tools: number
  pages: number | null
  jsonChars: number | null
  estimatedTokens: number
  descriptionChars: number | null
}

interface ProfileCostArtifact {
  available: boolean
  reason: 'report-missing' | 'report-invalid' | null
  generatedAt: string | null
  source: string | null
  tokenEstimate: string | null
  profiles: ProfileCostArtifactRow[]
}

function readProfileTokenCostArtifact(): ProfileCostArtifact {
  const candidates = [
    shippedAsset(`docs/${PROFILE_COST_ARTIFACT}`),
    resolve(consoleRoot(), '..', 'src', PROFILE_COST_ARTIFACT),
    resolve(process.cwd(), 'src', PROFILE_COST_ARTIFACT),
    resolve(process.cwd(), '..', 'src', PROFILE_COST_ARTIFACT),
  ]
  const found = candidates.find((candidate) => existsSync(candidate))
  if (!found) {
    return {
      available: false,
      reason: 'report-missing',
      generatedAt: null,
      source: null,
      tokenEstimate: null,
      profiles: [],
    }
  }
  try {
    const parsed = JSON.parse(readFileSync(found, 'utf8')) as {
      generatedAt?: unknown
      source?: unknown
      tokenEstimate?: unknown
      profiles?: unknown
    }
    if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.profiles)) throw new Error('profiles')
    const rows: ProfileCostArtifactRow[] = []
    for (const raw of parsed.profiles) {
      if (!raw || typeof raw !== 'object') throw new Error('row')
      const row = raw as Record<string, unknown>
      const id = typeof row.id === 'string' ? row.id.trim() : ''
      const tools = typeof row.tools === 'number' && Number.isFinite(row.tools) ? row.tools : null
      const estimatedTokens =
        typeof row.estimatedTokens === 'number' && Number.isFinite(row.estimatedTokens) ? row.estimatedTokens : null
      if (!id || tools === null || estimatedTokens === null) throw new Error('row')
      rows.push({
        id,
        tools,
        pages: typeof row.pages === 'number' && Number.isFinite(row.pages) ? row.pages : null,
        jsonChars: typeof row.jsonChars === 'number' && Number.isFinite(row.jsonChars) ? row.jsonChars : null,
        estimatedTokens,
        descriptionChars:
          typeof row.descriptionChars === 'number' && Number.isFinite(row.descriptionChars) ? row.descriptionChars : null,
      })
    }
    rows.sort((a, b) => a.estimatedTokens - b.estimatedTokens || a.id.localeCompare(b.id))
    return {
      available: true,
      reason: null,
      generatedAt: typeof parsed.generatedAt === 'string' ? parsed.generatedAt : null,
      source: typeof parsed.source === 'string' ? parsed.source : null,
      tokenEstimate: typeof parsed.tokenEstimate === 'string' ? parsed.tokenEstimate : null,
      profiles: rows,
    }
  } catch {
    return {
      available: false,
      reason: 'report-invalid',
      generatedAt: null,
      source: null,
      tokenEstimate: null,
      profiles: [],
    }
  }
}

function isValidChangedSinceRef(ref: string): boolean {
  return (
    ref.length > 0 &&
    ref.length <= 200 &&
    !ref.startsWith('-') &&
    !ref.includes('..') &&
    /^[A-Za-z0-9_./~^@{}+-]+$/.test(ref)
  )
}

async function changedFilesForHealthRef(git: GitService, ref: string): Promise<Set<string>> {
  if (!(await git.isRepo())) throw new Error('NOT_A_GIT_REPO')
  const paths = new Set<string>()
  for (const options of [{ range: `${ref}..HEAD` }, { staged: true }, {}] as const) {
    const diff = await git.rangeDiff(options)
    for (const change of parseUnifiedDiff(diff)) {
      paths.add(change.path)
      if (change.oldPath) paths.add(change.oldPath)
    }
  }
  return paths
}

function unavailableCodeHealthActions(): Record<string, { count: null; truncated: boolean; available: boolean }> {
  return Object.fromEntries(
    CODE_HEALTH_ACTIONS.map((action) => [action, { count: null, truncated: false, available: false }]),
  )
}

installStderrRedaction()

export async function createMcpAioApp(
  customConfig?: Config,
  options?: {
    allowLocalBridge?: boolean
    allowLocalInference?: boolean
    disableScheduler?: boolean
    startupPhase?: ReturnType<typeof startupTiming>
    /** Clock for the login failure window only. */
    authThrottleNow?: () => number
    mcpLegacy?: Partial<LegacyMcpLimits>
    /** R361 test hook: injected upstream probe transport/clock; never used by default. */
    upstreams?: UpstreamStoreOptions
    autoUpdate?: AutoUpdateDeps & { env?: NodeJS.ProcessEnv; config?: { enabled?: boolean; intervalHours?: number; branch?: string; dir?: string } }
  },
) {
  startupDiag('app-enter')
  const baseConfig = customConfig ?? defaultConfig
  // R82: the live server identity and the Server Card share one source.
  const identityConfig: Config = {
    ...baseConfig,
    name: SERVER_CARD_NAME,
    version: readProductVersion(baseConfig.version),
  }
  const stores: UnifiedStores = await createUnifiedStores(identityConfig, {
    allowLocalBridge: options?.allowLocalBridge,
    allowLocalInference: options?.allowLocalInference,
    upstreams: options?.upstreams,
    startupPhase: options?.startupPhase,
  })
  stores.webhooks.start()
  const slaDelivery = new SlaDeliveryService(join(stores.config.home, 'sla-deliveries.json'))
  const skillSync = new SkillSyncService(stores.sources, stores.config, {
    onDiff: async (diff) => {
      await stores.events.record({
        name: 'skills.sync.diff',
        ownerId: null,
        ts: new Date().toISOString(),
        data: {
          runId: diff.runId,
          trigger: diff.trigger,
          sourceId: diff.sourceId,
          sourceKind: diff.sourceKind,
          sourceLabel: diff.sourceLabel,
          baseline: diff.baseline,
          added: diff.added,
          removed: diff.removed,
          changed: diff.changed,
          addedSkills: diff.addedSkills.slice(0, 10),
          removedSkills: diff.removedSkills.slice(0, 10),
          changedSkills: diff.changedSkills.slice(0, 10),
        },
      })
    },
  })
  let slaWatchTimer: ReturnType<typeof setInterval> | null = null
  const autoUpdate = new AutoUpdateManager(baseConfig.home, options?.autoUpdate)
  startupDiag('stores-ready')
  await seedInitialWorkspaceIfEmpty(stores)
  options?.startupPhase?.('seed')
  startupDiag('seed-done')
  // The Git view renders this fixed demo repository, never a diff of the
  // product checkout: that diff depends on the working tree of each machine.
  let demoGitInstance: GitService | null = null
  const getDemoGit = async (): Promise<GitService> => {
    if (!demoGitInstance) demoGitInstance = await createDemoGitService(stores.config)
    return demoGitInstance
  }
  startupDiag('demo-git-done')

  const hub = new ServerEventHub()
  const runner = new AgentRunnerManager(stores, hub)
  const batchRunner = new BatchRunnerManager(stores, runner, hub)
  const collabStore = stores.collaborations
  const collabRunner = new CollaborationRunnerManager(stores, collabStore, hub)
  const trainingSessions = new TrainingSessionStore(stores)
  const latencyMonitor = new InferenceLatencyMonitorStore(stores)
  const dojoReplayStore = new DojoReplayStore(stores.config.home)
  await dojoReplayStore.init()
  const memoryFusionStore = new MemoryFusionStore(stores.config.home)
  await memoryFusionStore.init(stores)
  const tracePromptOptimizer = new TracePromptOptimizerStore(stores.config.home)
  await tracePromptOptimizer.init()
  options?.startupPhase?.('extensions')
  const resourceGovernor = new GlobalResourceGovernorService(stores, collabStore, (runId) => runner.requestCancel(runId))
  runner.setGovernorGuard((runId, sessionId, stepIndex) =>
    resourceGovernor.checkRunExecutionAllowance(runId, sessionId, stepIndex),
  )
  let activeSseClients = 0
  const dojoSchedulerService = new DojoTaskSchedulerService(
    stores,
    runner,
    resourceGovernor,
    hub,
    () => activeSseClients,
  )
  stores.dojoTriggerHook = (taskId, src) => dojoSchedulerService.triggerTaskNow(taskId, src)
  const startWorkflowAgentRun = async (input: {
    title: string
    prompt: string
    providerId?: string | null
    model?: string | null
    allowedToolGroups?: string[]
    skillSlug?: string | null
    maxSteps?: number
    waitForCompletion?: boolean
    tokenId?: string | null
  }) => {
    const started = await runner.startRun({
      title: input.title,
      prompt: input.prompt,
      providerId: input.providerId ?? undefined,
      model: input.model ?? undefined,
      allowedToolGroups: input.allowedToolGroups,
      skillSlug: input.skillSlug ?? undefined,
      maxSteps: input.maxSteps ?? 6,
      tokenId: input.tokenId ?? null,
    })
    let finalRun = started.run
    if (input.waitForCompletion !== false) {
      try {
        finalRun = await runner.waitForCompletion(started.run.id, Math.min(stores.config.inferenceTimeoutMs, 120_000))
      } catch (err) {
        finalRun = (await stores.runs.get(started.run.id)) ?? finalRun
      }
    }
    const finalOutput = finalRun.finalOutput || (finalRun.steps && finalRun.steps.length > 0 ? (finalRun.steps[finalRun.steps.length - 1]?.outputExcerpt || '') : '')
    return {
      runId: finalRun.id,
      summary: `Proces agentowy ${finalRun.id} zakończony z statusem ${finalRun.status}.`,
      finalOutput,
      status: finalRun.status,
    }
  }
  stores.agentRunHook = startWorkflowAgentRun
  if (!options?.disableScheduler) {
    dojoSchedulerService.startBackgroundLoop(15_000)
    void stores.runs.failAbandoned().catch((error) => logSafeError('[runs] closing abandoned runs failed', error))
  }

  const operatorAuthFile = join(stores.config.home, 'operator-auth.json')
  const authLockDir = join(stores.config.home, '.locks')
  const memorySessions = new Map<string, ActiveSessionGrant>()
  const sseTickets = new Map<string, SseStreamTicket>()
  const sseStreamLimiter = new SseStreamLimiter()
  const authFailures = new Map<string, { failures: number; resetAt: number }>()

  // A guessed passcode is a guessed login: after N failures from one client the
  // login endpoint answers 429 until the window ends, so a word list cannot run.
  function authThrottleGate(req: Request): { blocked: boolean; retryAfterSec: number } {
    const key = `${req.ip ?? 'unknown'}:${req.path}`
    const found = authFailures.get(key)
    if (!found) return { blocked: false, retryAfterSec: 0 }
    const now = options?.authThrottleNow?.() ?? Date.now()
    if (found.resetAt <= now) {
      authFailures.delete(key)
      return { blocked: false, retryAfterSec: 0 }
    }
    if (found.failures < stores.config.authMaxFailures) return { blocked: false, retryAfterSec: 0 }
    return { blocked: true, retryAfterSec: Math.max(1, Math.ceil((found.resetAt - now) / 1000)) }
  }

  function noteAuthFailure(req: Request): void {
    const key = `${req.ip ?? 'unknown'}:${req.path}`
    const now = options?.authThrottleNow?.() ?? Date.now()
    const found = authFailures.get(key)
    if (!found || found.resetAt <= now) {
      const maxKeys = Math.max(1, stores.config.authFailureKeysMax)
      if (authFailures.size >= maxKeys) {
        for (const [k, v] of authFailures.entries()) {
          if (v.resetAt <= now) authFailures.delete(k)
        }
        while (authFailures.size >= maxKeys) {
          const oldest = authFailures.keys().next().value
          if (!oldest) break
          authFailures.delete(oldest)
        }
      }
      authFailures.set(key, { failures: 1, resetAt: now + stores.config.authLockMs })
      return
    }
    found.failures += 1
  }

  function clearAuthFailures(req: Request): void {
    authFailures.delete(`${req.ip ?? 'unknown'}:${req.path}`)
  }
  const externalMcpSessions = new Map<string, ExternalMcpSessionSummary>()

  // Legacy 2025-era sessions live only in this process. Sessions, their SSE
  // replay buffer and the in-flight request table all have hard caps and idle
  // expiry so hundreds of clients cannot grow memory without bound. A resume
  // or cancel that reaches another replica gets a clean error (no event / no
  // session there), as documented in docs/transport-conformance.md.
  const legacyLimits: LegacyMcpLimits = {
    sessionTtlMs: Math.max(50, options?.mcpLegacy?.sessionTtlMs ?? DEFAULT_LEGACY_MCP_LIMITS.sessionTtlMs),
    maxSessions: Math.max(1, options?.mcpLegacy?.maxSessions ?? DEFAULT_LEGACY_MCP_LIMITS.maxSessions),
    maxSessionsPerCaller: Math.max(
      1,
      options?.mcpLegacy?.maxSessionsPerCaller ?? DEFAULT_LEGACY_MCP_LIMITS.maxSessionsPerCaller,
    ),
    eventTtlMs: Math.max(20, options?.mcpLegacy?.eventTtlMs ?? DEFAULT_LEGACY_MCP_LIMITS.eventTtlMs),
    maxEvents: Math.max(1, options?.mcpLegacy?.maxEvents ?? DEFAULT_LEGACY_MCP_LIMITS.maxEvents),
    maxEventsPerSession: Math.max(
      1,
      options?.mcpLegacy?.maxEventsPerSession ?? DEFAULT_LEGACY_MCP_LIMITS.maxEventsPerSession,
    ),
    maxEventsPerCaller: Math.max(
      1,
      options?.mcpLegacy?.maxEventsPerCaller ?? DEFAULT_LEGACY_MCP_LIMITS.maxEventsPerCaller,
    ),
    maxEventBytes: Math.max(256, options?.mcpLegacy?.maxEventBytes ?? DEFAULT_LEGACY_MCP_LIMITS.maxEventBytes),
    maxEventBytesPerSession: Math.max(
      256,
      options?.mcpLegacy?.maxEventBytesPerSession ?? DEFAULT_LEGACY_MCP_LIMITS.maxEventBytesPerSession,
    ),
    maxEventBytesPerCaller: Math.max(
      256,
      options?.mcpLegacy?.maxEventBytesPerCaller ?? DEFAULT_LEGACY_MCP_LIMITS.maxEventBytesPerCaller,
    ),
    maxInFlight: Math.max(1, options?.mcpLegacy?.maxInFlight ?? DEFAULT_LEGACY_MCP_LIMITS.maxInFlight),
    maxInFlightPerCaller: Math.max(
      1,
      options?.mcpLegacy?.maxInFlightPerCaller ?? DEFAULT_LEGACY_MCP_LIMITS.maxInFlightPerCaller,
    ),
  }
  const legacyEventBuffer = new LegacyEventBuffer(legacyLimits)
  const legacySessions = new Map<string, LegacyMcpSession>()
  // R159: client roots per legacy session; removed when the session closes.
  const clientRootsRegistry = new ClientRootsRegistry()
  // R159: modern subscriptions/listen streams listen on a bus shared by all
  // requests with the same caller token, so a tool call in one POST notifies
  // a listener opened by another GET. Bounded so tokens cannot grow memory.
  const modernBuses = new ModernBusPool<InMemoryServerEventBus>((_ownerKey) => {
    return new InMemoryServerEventBus((error) => {
      logServerWarning('[mcp] resource event error', error)
    })
  }, 200)
  // R206 (L5): log the error class/code and a redacted message; store secret
  // values are redacted whenever the secret store is readable.
  // R331: the official client omits Mcp-Param-Tool on its first tool_dispatch
  // when tools/list is not cached yet. The SDK answers 400 -32020 (the header
  // is mandatory), then the client refreshes tools/list and retries with the
  // header. That expected recovery is not a handler failure to log; a real
  // header mismatch still reaches onerror.
  const isExpectedParamHeaderRecovery = (error: unknown): boolean => {
    const message = error instanceof Error ? error.message : String(error)
    return message.startsWith('Rejected inbound request (param-header-missing):')
  }
  const logServerWarning = (label: string, error: unknown): Promise<void> =>
    stores.secrets
      .rawValues()
      .then((extraSecrets) => {
        console.warn(`${label}: ${describeUnexpectedError(error, extraSecrets)}`)
      })
      .catch(() => {
        console.warn(`${label}: ${describeUnexpectedError(error)}`)
      })
  const modernBusFor = (ownerKey: string): InMemoryServerEventBus => modernBuses.get(ownerKey)
  // R175: macros and bridge tools are shared by every token/server with the
  // matching group, so a catalog change is broadcast to every connected bus
  // and every active legacy session. The notification carries no tool data
  // and the SDK listen filter still drops clients that did not opt in.
  const notifyToolsListChanged = (): void => {
    for (const bus of modernBuses.values()) {
      bus.publish({ kind: 'tools_list_changed' })
    }
    for (const session of legacySessions.values()) {
      void session.sendToolListChanged().catch(() => undefined)
    }
  }
  // R223 (G4): alert resource notifications for clients without Events. The
  // modern bus filters by subscription; a legacy session is notified only when
  // it subscribed to agentenv://alerts. The frame carries the URI only.
  async function notifyAlertResourceUpdated(): Promise<void> {
    const uri = 'agentenv://alerts'
    for (const bus of modernBuses.values()) {
      try {
        bus.publish({ kind: 'resource_updated', uri })
      } catch {
        // One closed bus must not stop the others.
      }
    }
    for (const session of legacySessions.values()) {
      if (!session.subscribedResourceUris.has(uri)) continue
      void session.sendResourceUpdated(uri).catch(() => undefined)
    }
  }
  const legacyInFlight = new Map<string, LegacyInFlightEntry>()
  const legacyInFlightKey = (sessionId: string, requestId: unknown): string =>
    `${sessionId}\u0000${typeof requestId}:${String(requestId)}`

  const closeLegacySession = (sessionId: string): void => {
    const session = legacySessions.get(sessionId)
    if (!session) return
    legacySessions.delete(sessionId)
    for (const [key, entry] of legacyInFlight) {
      if (entry.sessionId === sessionId) {
        legacyInFlight.delete(key)
        try {
          entry.controller.abort(new Error('legacy MCP session closed'))
        } catch {
          // ignore abort errors
        }
      }
    }
    legacyEventBuffer.removeSession(sessionId)
    clientRootsRegistry.delete(sessionId)
    Promise.resolve(session.transport.close()).catch(() => undefined)
    Promise.resolve(session.server.close()).catch(() => undefined)
  }

  const pruneLegacySessions = (now = Date.now()): void => {
    legacyEventBuffer.prune(now)
    for (const [sessionId, session] of legacySessions) {
      if (now - session.lastSeenAt > legacyLimits.sessionTtlMs) closeLegacySession(sessionId)
    }
    for (const [key, entry] of legacyInFlight) {
      if (now - entry.startedAt > legacyLimits.sessionTtlMs) {
        legacyInFlight.delete(key)
        try {
          entry.controller.abort(new Error('legacy MCP request tracking expired'))
        } catch {
          // ignore abort errors
        }
      }
    }
  }

  const legacyMcpCleanupTimer = setInterval(() => pruneLegacySessions(), 5_000)
  legacyMcpCleanupTimer.unref?.()

  const trackLegacyInFlight = (
    sessionId: string,
    ownerKey: string,
    requestId: string | number,
    method: string,
  ): AbortController => {
    const controller = new AbortController()
    const key = legacyInFlightKey(sessionId, requestId)
    legacyInFlight.set(key, {
      key,
      sessionId,
      ownerKey,
      requestId,
      method,
      controller,
      startedAt: Date.now(),
    })
    return controller
  }

  // R5 part 2: progressive authorization. A token whose scopes carry no write
  // capability starts with read access only. The first privileged (write) tool
  // call is refused with MCP_SCOPE_ELEVATION_REQUIRED, a 403 and a
  // `WWW-Authenticate: Bearer ... scope="mcp:write"` challenge. The caller
  // grants the scope for a short window with POST /api/mcp/elevate; every grant
  // is kept in the elevation log below and exposed at GET /api/mcp/elevations.
  const WRITE_SCOPE = 'mcp:write' as const
  const STANDING_WRITE_SCOPES = new Set(['memory:write', 'traces:write', 'skills:write', 'agents:write', 'agents:command'])
  interface ScopeElevation {
    callerKey: string
    tokenId: string | null
    label: string
    role: string
    scope: typeof WRITE_SCOPE
    grantedAt: string
    expiresAt: number
    ttlSeconds: number
    source: string
  }
  const scopeElevations = new Map<string, ScopeElevation>()
  const elevationLog: Array<ScopeElevation & { id: string; expiresAtIso: string }> = []

  function bearerHash(req: Request): string {
    const header = req.headers.authorization
    const raw = header && header.toLowerCase().startsWith('bearer ') ? header.slice(7).trim() : ''
    return createHash('sha256').update(raw, 'utf8').digest('hex').slice(0, 24)
  }

  // R182/R194: artifacts, traces and runs use the same per-caller view.
  // Admin/operator sees all (including legacy records without tokenId); a token
  // sees only records owned by its tokenId.
  function ownerAccessFor(req: Request): { ownerId: string | null; operator: boolean } {
    const caller = (req as Request & { caller?: AuthenticatedCaller }).caller
    const operator = caller?.role === 'admin'
    if (operator) return { ownerId: null, operator: true }
    const ownerId = caller?.tokenId ?? `tok_${bearerHash(req)}`
    return { ownerId, operator: false }
  }

  function artifactAccessFor(req: Request): { ownerId: string | null; operator: boolean } {
    return ownerAccessFor(req)
  }

  // R194: routes without an owner field on their records stay operator-only.
  function requireOperatorRole(req: Request, res: Response, next: NextFunction): void {
    const caller = (req as Request & { caller?: AuthenticatedCaller }).caller
    const lang = resolveServerLang(req.query.lang, req.header('accept-language'))
    if (!caller) {
      res.status(401).json({ error: localizeServerText('Wymagane uwierzytelnienie sesji operatora lub tokenu Bearer.', lang) })
      return
    }
    if (caller.role !== 'admin') {
      const requiredScope = 'admin'
      res.setHeader('Link', AGENT_FEEDBACK_LINK)
      res.status(403).json({
        error: localizeServerText(`Brak wymaganego uprawnienia (${requiredScope}) dla tego zasobu.`, lang),
        denial: authDenial({
          code: 'AUTH_SCOPE_REQUIRED',
          requiredScopes: ['admin'],
          remediationHint: 'Use an operator session or a token with the admin role.',
        }),
      })
      return
    }
    next()
  }

  // R198: operator metadata routes need the admin scope. The caller has
  // already passed requireScope('traces:read') on these routes; check the
  // parsed caller here so a token with only traces:read gets a clear 403.
  function requireAdminScope(req: Request, res: Response, next: NextFunction): void {
    const caller = (req as Request & { caller?: AuthenticatedCaller }).caller
    const lang = resolveServerLang(req.query.lang, req.header('accept-language'))
    if (!caller) {
      res.status(401).json({ error: localizeServerText('Wymagane uwierzytelnienie sesji operatora lub tokenu Bearer.', lang) })
      return
    }
    const requiredScope = 'admin'
    if (!hasScope(caller, requiredScope)) {
      res.setHeader('Link', AGENT_FEEDBACK_LINK)
      res.status(403).json({
        error: localizeServerText(`Brak wymaganego uprawnienia (${requiredScope}) dla tego zasobu.`, lang),
        denial: authDenial({
          code: 'AUTH_SCOPE_REQUIRED',
          requiredScopes: ['admin'],
          remediationHint: 'Use an operator session or a token with the "admin" scope.',
        }),
      })
      return
    }
    next()
  }

  function hasStandingWriteGrant(caller: AuthenticatedCaller): boolean {
    if (hasScope(caller, WRITE_SCOPE)) return true
    return caller.scopes.some((scope) => STANDING_WRITE_SCOPES.has(scope))
  }

  function activeElevation(req: Request): ScopeElevation | null {
    const key = bearerHash(req)
    const grant = scopeElevations.get(key)
    if (!grant) return null
    if (grant.expiresAt <= Date.now()) {
      scopeElevations.delete(key)
      return null
    }
    return grant
  }

  async function readClaimedAuth(): Promise<OperatorAuthRecord | null> {
    const raw = await readTextFile(operatorAuthFile)
    if (!raw) return null
    try {
      const parsed = JSON.parse(raw) as Partial<OperatorAuthRecord>
      if (typeof parsed.salt === 'string' && typeof parsed.hash === 'string') {
        return {
          version: 1,
          salt: parsed.salt,
          hash: parsed.hash,
          claimedAt: parsed.claimedAt ?? new Date(0).toISOString(),
        }
      }
      return null
    } catch {
      return null
    }
  }

  function mintMemorySession(
    role: 'admin' | 'agent',
    label: string,
    scopes: Scope[],
    tokenId?: string | null,
  ): ActiveSessionGrant {
    // Prune expired sessions, then evict the oldest if the cap is reached.
    const now = Date.now()
    for (const [k, v] of memorySessions.entries()) {
      if (v.expiresAt <= now) memorySessions.delete(k)
    }
    const maxSessions = Math.max(1, stores.config.memorySessionsMax)
    while (memorySessions.size >= maxSessions) {
      const oldest = memorySessions.keys().next().value
      if (!oldest) break
      memorySessions.delete(oldest)
    }
    const token = `sess_${randomBytes(24).toString('hex')}`
    const grant: ActiveSessionGrant = {
      token,
      role,
      label,
      scopes,
      expiresAt: now + 12 * 3600_000,
      ...(tokenId ? { tokenId } : {}),
    }
    memorySessions.set(token, grant)
    return grant
  }

  async function authenticateTokenString(rawToken: string): Promise<AuthenticatedCaller | null> {
    const trimmed = rawToken.trim()
    if (!trimmed) return null

    // 1. Check in-memory operator session token
    const mem = memorySessions.get(trimmed)
    if (mem) {
      if (mem.expiresAt <= Date.now()) {
        memorySessions.delete(trimmed)
        return null
      }
      return { role: mem.role, label: mem.label, scopes: mem.scopes, tokenId: mem.tokenId ?? null }
    }

    // 2. Check configured server env token (AGENT_ENV_UI_TOKEN)
    const envToken = stores.config.uiToken
    if (envToken && constantTimeMatch(trimmed, envToken)) {
      return { role: 'admin', label: 'env-admin', scopes: ['admin'] }
    }

    // 3. Check persistent SHA-256 TokenStore (aenv_... agent/admin tokens)
    const record = await stores.tokens.verify(trimmed)
    if (record) {
      return {
        role: record.role,
        label: record.label,
        scopes: record.scopes,
        tokenId: record.id,
        agentId: record.agentId,
        mcpProfile: record.mcpProfile,
        mcpAllowedGroups: record.mcpAllowedGroups,
        defaultSessionId: record.defaultSessionId,
        dpopJkt: record.dpopJkt,
      }
    }

    return null
  }

  interface CallerAuthFailure {
    error: 'invalid_token' | 'invalid_dpop_proof'
    reason: string
  }

  function firstHeaderValue(value: string | string[] | undefined): string | null {
    if (typeof value === 'string') return value
    if (Array.isArray(value) && typeof value[0] === 'string') return value[0]
    return null
  }

  function dpopFailureDescription(failure: CallerAuthFailure): string {
    if (failure.reason === 'missing_proof') return 'A DPoP proof is required for this token.'
    if (failure.error === 'invalid_token') return 'The DPoP proof key does not match the token binding.'
    return 'The DPoP proof is invalid, expired or already used.'
  }

  function dpopChallenge(failure: CallerAuthFailure): string {
    return `DPoP error="${failure.error}", error_description="${dpopFailureDescription(failure)}"`
  }

  async function extractCallerResult(req: Request): Promise<{ caller: AuthenticatedCaller | null; dpopError?: CallerAuthFailure }> {
    const header = req.headers.authorization
    if (!header || !header.toLowerCase().startsWith('bearer ')) return { caller: null }
    const rawToken = header.slice(7).trim()
    const caller = await authenticateTokenString(rawToken)
    if (!caller) return { caller: null }
    if (caller.dpopJkt && caller.role !== 'admin') {
      const result = await oauthService.verifyDpopForResource({
        proof: firstHeaderValue(req.headers.dpop),
        method: req.method,
        url: dpopRequestUrl(req, requestBaseUrl(req)),
        accessToken: rawToken,
        jkt: caller.dpopJkt,
      })
      if (!result.ok) {
        return { caller: null, dpopError: { error: result.error, reason: result.reason } }
      }
    }
    return { caller }
  }

  async function extractCaller(req: Request): Promise<AuthenticatedCaller | null> {
    return (await extractCallerResult(req)).caller
  }

  function requireAnyScope(scopes: readonly [Scope, ...Scope[]]) {
    return async (req: Request, res: Response, next: NextFunction) => {
      try {
        if (!guardHostAndOrigin(req, res)) return
        const auth = await extractCallerResult(req)
        const caller = auth.caller
        const lang = resolveServerLang(req.query.lang, req.header('accept-language'))
        if (!caller) {
          res.setHeader('Link', AGENT_FEEDBACK_LINK)
          if (auth.dpopError) res.setHeader('WWW-Authenticate', dpopChallenge(auth.dpopError))
          const hasHeader = Boolean(req.headers.authorization && req.headers.authorization.toLowerCase().startsWith('bearer '))
          const denial = authDenial({
            code: hasHeader ? 'AUTH_TOKEN_INVALID' : 'AUTH_TOKEN_MISSING',
            requiredScopes: [...scopes],
            remediationHint: 'Send Authorization: Bearer <aenv_token> with a valid token and one of the required scopes.',
          })
          res.status(401).json({
            error: localizeServerText('Wymagane uwierzytelnienie sesji operatora lub tokenu Bearer.', lang),
            denial,
            ...(auth.dpopError ? { dpopError: auth.dpopError.error } : {}),
          })
          return
        }
        if (!scopes.some((scope) => hasScope(caller, scope))) {
          res.setHeader('Link', AGENT_FEEDBACK_LINK)
          const denial = authDenial({
            code: 'AUTH_SCOPE_REQUIRED',
            requiredScopes: [...scopes],
            remediationHint: `Use a token with one of: ${scopes.join(', ')}; ask the operator to issue one.`,
          })
          res.status(403).json({
            error: localizeServerText(`Brak wymaganego uprawnienia (${scopes.join(' | ')}) dla tego zasobu.`, lang),
            denial,
          })
          return
        }
        ;(req as Request & { caller?: AuthenticatedCaller }).caller = caller
        next()
      } catch (error) {
        res.setHeader('Link', AGENT_FEEDBACK_LINK)
        res.status(500).json({ error: describeError(error) })
      }
    }
  }

  function requireScope(scope: Scope) {
    return requireAnyScope([scope])
  }

  function sendRedactedJson(res: Response, status: number, payload: unknown): void {
    // Every route answers here, so the seeded demo rows are translated once, in
    // one place: an English console never shows a Polish record from any store.
    const lang = resolveServerLang(res.req?.query.lang, res.req?.header('accept-language'))
    const safePayload = localizeSeed(localizeServerErrorPayload(redactMessage(payload), lang), lang)
    const serialized = JSON.stringify(safePayload)
    res.locals.dashboardTiming?.()
    res.status(status).setHeader('Content-Type', 'application/json; charset=utf-8').setHeader('Cache-Control', 'no-store').send(serialized)
  }

  // R269: public URLs never come from unvalidated request headers. APP_URL
  // wins; otherwise X-Forwarded-Proto must be http/https, and
  // X-Forwarded-Host or Host is used only when its host name is on the same
  // allowlist as /mcp Host validation (loopback, configured public origins,
  // AGENT_ENV_HTTP_ALLOWED_HOSTS). A foreign or internal header falls back to
  // the configured deploy URL, so a header cannot point metadata, authorize
  // pages, WWW-Authenticate or discovery links at an attacker host.
  const requestBaseUrl = (req: Request): string => {
    const configured = process.env.APP_URL?.trim()
    if (configured) return configured.replace(/\/+$/, '')
    const forwardedProto = req.headers['x-forwarded-proto']
    const forwardedProtoValue =
      typeof forwardedProto === 'string' ? forwardedProto.split(',')[0]?.trim().toLowerCase() : undefined
    const proto =
      forwardedProtoValue === 'https' || forwardedProtoValue === 'http' ? forwardedProtoValue : req.protocol || 'http'
    const allowedHosts = allowedMcpHostsFor(req)
    const pickAllowedHost = (raw: string | undefined): string | null => {
      if (!raw) return null
      const value = raw.trim().toLowerCase()
      const name = hostNameFromHeader(value)
      const normalized = name ? normalizeAddressLiteral(name) : null
      if (!name || (!allowedHosts.has(name) && !(normalized && allowedHosts.has(normalized)))) return null
      try {
        const probe = new URL(`${proto}://${value}`)
        if (probe.username || probe.password || probe.pathname !== '/' || probe.search || probe.hash) return null
        return value
      } catch {
        return null
      }
    }
    const forwardedHost = req.headers['x-forwarded-host']
    const host = pickAllowedHost(Array.isArray(forwardedHost) ? forwardedHost[0] : forwardedHost) ?? pickAllowedHost(req.headers.host)
    if (host) return `${proto}://${host}`
    const configuredOrigin = stores.config.deployUrl?.trim().replace(/\/+$/, '')
    return configuredOrigin || `${req.protocol || 'http'}://localhost:3000`
  }
  const oauthSessionFromCookie = async (req: Request): Promise<OAuthSession | null> => {
    const raw = req.headers.cookie
    if (!raw) return null
    let token = ''
    for (const part of raw.split(';')) {
      const idx = part.indexOf('=')
      if (idx < 0) continue
      if (part.slice(0, idx).trim() !== 'mcp_aio_oauth_session') continue
      try {
        token = decodeURIComponent(part.slice(idx + 1).trim())
      } catch {
        token = part.slice(idx + 1).trim()
      }
      break
    }
    if (!token) return null
    // OAuth operator sessions live in oauth-state.json, not in this process's
    // memory: a restarted process or another replica sees the same session.
    return oauthService.sessionFromToken(token)
  }
  const oauthClientKey = (req: Request): string => req.ip ?? req.socket.remoteAddress ?? 'unknown'
  const oauthFormBody = (req: Request): Record<string, unknown> =>
    req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? (req.body as Record<string, unknown>) : {}
  const sendOAuthResult = (res: Response, result: OAuthResult): void => {
    const headers: Record<string, string> = { 'Cache-Control': 'no-store', ...(result.headers ?? {}) }
    for (const [key, value] of Object.entries(headers)) res.setHeader(key, value)
    if (result.location) {
      res.setHeader('Location', result.location)
      res.status(result.status).end()
      return
    }
    if (result.html !== undefined) {
      res.setHeader('Content-Type', 'text/html; charset=utf-8')
      res.status(result.status).send(result.html)
      return
    }
    res.setHeader('Content-Type', 'application/json; charset=utf-8')
    res.status(result.status).json(result.json ?? {})
  }
  const oauthService = new OAuthService({
    home: stores.config.home,
    maxClients: stores.config.oauthMaxClients,
    verifyOperatorCredential: async (credential) => {
      const trimmed = credential.trim()
      if (!trimmed) return null
      const direct = await authenticateTokenString(trimmed)
      if (direct && hasScope(direct, 'admin')) return { label: direct.label, role: direct.role }
      if (!stores.config.uiToken) {
        const claimed = await readClaimedAuth()
        if (claimed && constantTimeMatch(hashPasscode(trimmed, claimed.salt), claimed.hash)) {
          return { label: 'operator', role: 'admin' }
        }
      }
      return null
    },
    issueToken: async ({ label, scopes, expiresAt, dpopJkt }) => {
      const created = await stores.tokens.create({
        label,
        role: 'agent',
        scopes,
        ...(expiresAt ? { expiresAt } : {}),
        ...(dpopJkt ? { dpopJkt } : {}),
      })
      return { token: created.token, record: { id: created.record.id, expiresAt: created.record.expiresAt } }
    },
    revokeToken: async (tokenId) => {
      await stores.tokens.revoke(tokenId)
    },
    verifyAccessToken: async (rawToken) => {
      const record = await stores.tokens.verify(rawToken)
      return record ? { id: record.id } : null
    },
    audit: async (event) => {
      stores.traces.record({
        sessionId: 'oauth-idjag',
        agent: 'oauth',
        kind: 'custom',
        tool: 'oauth_idjag',
        status: event.result === 'ok' ? 'ok' : 'error',
        ...(event.reason ? { error: event.reason.slice(0, 200) } : {}),
        meta: {
          result: event.result,
          ...(event.reason ? { reason: event.reason } : {}),
          ...(event.iss ? { iss: event.iss } : {}),
          ...(event.sub ? { sub: event.sub } : {}),
          ...(event.jti ? { jti: event.jti } : {}),
          ...(event.scopes ? { scopes: event.scopes } : {}),
          ...(event.clientId ? { clientId: event.clientId } : {}),
        },
      })
      await stores.traces.waitForPending()
    },
    auditDpop: async (event) => {
      stores.traces.record({
        sessionId: 'oauth-dpop',
        agent: 'oauth',
        kind: 'custom',
        tool: 'oauth_dpop',
        status: event.result === 'ok' ? 'ok' : 'error',
        ...(event.reason ? { error: event.reason.slice(0, 200) } : {}),
        meta: {
          result: event.result,
          ...(event.reason ? { reason: event.reason } : {}),
          ...(event.jkt ? { jkt: event.jkt } : {}),
        },
      })
      await stores.traces.waitForPending()
    },
    auditClientCredentials: async (event) => {
      stores.traces.record({
        sessionId: 'oauth-client-credentials',
        agent: 'oauth',
        kind: 'custom',
        tool: 'oauth_client_credentials',
        status: event.result === 'ok' ? 'ok' : 'error',
        ...(event.reason ? { error: event.reason.slice(0, 200) } : {}),
        meta: {
          result: event.result,
          ...(event.reason ? { reason: event.reason } : {}),
          ...(event.clientIdHash ? { clientIdHash: event.clientIdHash } : {}),
          ...(event.method ? { method: event.method } : {}),
          ...(event.scopes ? { scopes: event.scopes } : {}),
        },
      })
      await stores.traces.waitForPending()
    },
  })

  const app = express()
  const requestLimits = resolveRequestLimits()
  // R455: rejected promises from async routes must reach the JSON error middleware.
  installAsyncRouteErrorForwarding(app)

  // Security headers for every response: no MIME sniffing, no framing, no
  // referrer leak, and a CSP that allows only this origin's own code.
  app.use((req, res, next) => {
    res.locals.requestStarted = performance.now()
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('X-Frame-Options', 'DENY')
    res.setHeader('Referrer-Policy', 'no-referrer')
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; img-src 'self' data: blob:; font-src 'self' data: https://fonts.gstatic.com; connect-src 'self' https://fonts.googleapis.com https://fonts.gstatic.com; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'",
    )
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()')
    if (req.secure || req.headers['x-forwarded-proto'] === 'https') {
      res.setHeader('Strict-Transport-Security', 'max-age=15552000; includeSubDomains')
    }
    next()
  })

  app.use(createRequestGuard(requestLimits))
  app.use(createRequestBodyParser(requestLimits))

  // --- Public Health & Auth Bootstrap Endpoints ---
  app.get('/api/health', async (_req, res) => {
    const inf = await stores.inference.list()
    sendRedactedJson(res, 200, {
      ok: true,
      name: stores.config.name,
      version: stores.config.version,
      geminiConfigured: isGeminiConfigured(),
      aiConfigured: inf.anyConfigured,
      defaultProviderId: inf.defaultProviderId,
      limits: requestLimitsHealthSummary(requestLimits),
    })
  })

  const measureStorage = storagePressure(stores.config.home)
  app.get('/api/system/auto-update', requireScope('admin'), async (_req, res) => {
    const [update, storage] = await Promise.all([autoUpdate.snapshot(), measureStorage()])
    sendRedactedJson(res, 200, { ...update, storage })
  })

  app.get('/api/auth/status', async (_req, res) => {
    const envTokenConfigured = Boolean(stores.config.uiToken)
    const [claimed, inf] = await Promise.all([readClaimedAuth(), stores.inference.list()])
    sendRedactedJson(res, 200, {
      configured: envTokenConfigured || Boolean(claimed),
      envTokenConfigured,
      claimedAt: claimed?.claimedAt ?? null,
      geminiConfigured: isGeminiConfigured(),
      aiConfigured: inf.anyConfigured,
    })
  })

  app.post('/api/auth/claim', async (req, res) => {
    const schema = z.object({
      passcode: z.string().min(6, 'Hasło operatora musi mieć co najmniej 6 znaków.').max(128),
    })
    const parsed = schema.safeParse(req.body)
    if (!parsed.success) {
      sendRedactedJson(res, 400, { error: parsed.error.issues[0]?.message ?? 'Nieprawidłowe dane.' })
      return
    }
    try {
      const grant = await withLock(authLockDir, 'operator-claim', async () => {
        if (stores.config.uiToken) {
          throw new Error('CLAIM_LOCKED: Token administratora jest zarządzany przez zmienną środowiskową AGENT_ENV_UI_TOKEN.')
        }
        const existing = await readClaimedAuth()
        if (existing) {
          throw new Error('CLAIM_LOCKED: Hasło operatora zostało już zainicjalizowane. Użyj formularza logowania.')
        }
        await ensureDir(dirname(operatorAuthFile))
        const salt = randomBytes(16).toString('hex')
        const hash = hashPasscode(parsed.data.passcode, salt)
        const record: OperatorAuthRecord = {
          version: 1,
          salt,
          hash,
          claimedAt: new Date().toISOString(),
        }
        await writeFileAtomic(operatorAuthFile, `${JSON.stringify(record, null, 2)}\n`, { mode: 0o600 })
        return mintMemorySession('admin', 'operator', ['admin'])
      })
      sendRedactedJson(res, 201, {
        sessionToken: grant.token,
        role: grant.role,
        label: grant.label,
        scopes: grant.scopes,
      })
    } catch (error) {
      const msg = describeError(error)
      sendRedactedJson(res, msg.startsWith('CLAIM_LOCKED:') ? 409 : 500, {
        error: msg.replace(/^CLAIM_LOCKED:\s*/, ''),
      })
    }
  })

  app.post('/api/auth/login', async (req, res) => {
    const schema = z.object({
      credential: z.string().min(1).max(256),
    })
    const parsed = schema.safeParse(req.body)
    if (!parsed.success) {
      sendRedactedJson(res, 400, { error: 'Podaj hasło operatora lub token dostępowy (aenv_...).' })
      return
    }
    const input = parsed.data.credential.trim()

    const gate = authThrottleGate(req)
    if (gate.blocked) {
      res.setHeader('Retry-After', String(gate.retryAfterSec))
      sendRedactedJson(res, 429, {
        error: `Zbyt wiele nieudanych prób logowania. Spróbuj ponownie za ${gate.retryAfterSec} s.`,
      })
      return
    }

    // 1. Check if credential is a valid TokenStore token (aenv_...) or AGENT_ENV_UI_TOKEN
    const directCaller = await authenticateTokenString(input)
    if (directCaller && !directCaller.dpopJkt) {
      clearAuthFailures(req)
      const session = mintMemorySession(directCaller.role, directCaller.label, directCaller.scopes, directCaller.tokenId)
      sendRedactedJson(res, 200, {
        sessionToken: session.token,
        role: session.role,
        label: session.label,
        scopes: session.scopes,
      })
      return
    }

    // 2. Check claimed scrypt passcode (when AGENT_ENV_UI_TOKEN is not overriding it)
    if (!stores.config.uiToken) {
      const claimed = await readClaimedAuth()
      if (claimed) {
        const candidateHash = hashPasscode(input, claimed.salt)
        if (constantTimeMatch(candidateHash, claimed.hash)) {
          clearAuthFailures(req)
          const session = mintMemorySession('admin', 'operator', ['admin'])
          sendRedactedJson(res, 200, {
            sessionToken: session.token,
            role: session.role,
            label: session.label,
            scopes: session.scopes,
          })
          return
        }
      }
    }

    noteAuthFailure(req)
    sendRedactedJson(res, 401, { error: 'Nieprawidłowe hasło operatora lub nieaktywny token dostępowy.' })
  })

  app.post('/api/auth/logout', async (req, res) => {
    const header = req.headers.authorization
    if (header && header.toLowerCase().startsWith('bearer ')) {
      const raw = header.slice(7).trim()
      const grant = memorySessions.get(raw)
      if (grant) {
        memorySessions.delete(raw)
        if (grant.tokenId) await oauthService.revokeByAccessTokenId(grant.tokenId).catch(() => null)
      } else {
        const caller = await authenticateTokenString(raw).catch(() => null)
        if (caller?.tokenId) await oauthService.revokeByAccessTokenId(caller.tokenId).catch(() => null)
      }
    }
    sendRedactedJson(res, 200, { ok: true })
  })

  // Short-lived one-time SSE ticket so EventSource never needs a long-lived secret in query params
  app.post('/api/events/ticket', requireScope('traces:read'), (req, res) => {
    const now = Date.now()
    const ticket = `tkt_${randomBytes(16).toString('hex')}`
    const ttlMs = Math.max(50, stores.config.sseTicketTtlMs)
    const expiresAt = now + ttlMs
    const caller = (req as Request & { caller?: AuthenticatedCaller }).caller
    const ownerKey = caller?.tokenId ?? `tok_${bearerHash(req)}`
    const reserved = reserveSseTicket(
      sseTickets,
      ticket,
      ownerKey,
      { ticket, expiresAt },
      stores.config.sseTicketsMax,
      SSE_TICKETS_PER_CALLER,
      now,
    )
    if (!reserved.ok) {
      res
        .status(429)
        .setHeader('Retry-After', String(reserved.retryAfterSec))
        .json({
          error: localizeServerText('Too many live SSE tickets. Try again later.', resolveServerLang(req.query, req.header('accept-language'))),
          code: 'SSE_TICKET_LIMIT',
          reason: reserved.reason,
          limit: reserved.limit,
          retryAfterSec: reserved.retryAfterSec,
          retryable: true,
          hint: 'Use an existing ticket or wait for one to expire, then request a new one.',
        })
      return
    }
    sendRedactedJson(res, 200, { ticket, expiresAt: new Date(expiresAt).toISOString(), ttlMs })
  })

  app.get('/api/events', (req, res) => {
    if (!guardHostAndOrigin(req, res)) return
    const rawTicket = typeof req.query.ticket === 'string' ? req.query.ticket.trim() : ''
    const found = sseTickets.get(rawTicket)
    if (!found || found.expiresAt <= Date.now()) {
      sseTickets.delete(rawTicket)
      res.status(401).json({
        error: 'Wygasły lub nieprawidłowy bilet strumienia SSE.',
        code: 'SSE_TICKET_EXPIRED',
        retryable: true,
        hint: 'Request a fresh one-time ticket with POST /api/events/ticket, then reconnect to GET /api/events?ticket=...',
      })
      return
    }
    const streamOwner = found.ownerKey ?? `tkt_${createHash('sha256').update(rawTicket, 'utf8').digest('hex').slice(0, 24)}`
    const opened = sseStreamLimiter.tryOpen(streamOwner)
    if (!opened.ok) {
      res
        .status(429)
        .setHeader('Retry-After', '1')
        .json({
          error: localizeServerText('Too many open SSE streams. Close one or try again later.', resolveServerLang(req.query, req.header('accept-language'))),
          code: 'SSE_STREAM_LIMIT',
          reason: opened.reason,
          limit: opened.limit,
          retryable: true,
          hint: 'Close an open stream before opening another one.',
        })
      return
    }
    sseTickets.delete(rawTicket)

    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
    })
    res.write(`data: ${JSON.stringify({ type: 'connected', ts: new Date().toISOString() })}\n\n`)

    activeSseClients += 1
    const unsubscribe = hub.subscribe((event) => {
      res.write(`data: ${redactText(JSON.stringify(event))}\n\n`)
    })
    const heartbeat = setInterval(() => {
      res.write(`data: ${JSON.stringify({ type: 'heartbeat', ts: new Date().toISOString() })}\n\n`)
    }, 20_000)

    req.on('close', () => {
      sseStreamLimiter.close(streamOwner)
      activeSseClients = Math.max(0, activeSseClients - 1)
      clearInterval(heartbeat)
      unsubscribe()
    })
  })

  // --- Well-known metadata (P9) ---
  // A client asks for these before it talks to `/mcp`. Without them the static
  // fallback answered with the console page, which reads as "this server speaks
  // OAuth" and breaks the registry entry. Every answer is JSON, cacheable for
  // five minutes, needs no token and writes no error log line.
  const wellKnownVersion = readProductVersion(stores.config.version)
  const manifestSigningEnabled = stores.config.serverManifestSigning === true
  let signedManifestPromise: Promise<ServerManifestSignatureFields> | null = null
  const signedManifest = (version: string): Promise<ServerManifestSignatureFields> => {
    if (!signedManifestPromise) {
      signedManifestPromise = (async () => {
        // R138: sign the complete registered tool surface (same digest as
        // `server/discover` on the full profile) with the existing encrypted
        // snapshot/audit Ed25519 key. Only the public half leaves the store.
        const built = buildMcpServerInstance(stores, {
          enforcePolicyGates: false,
          requestIsModern: true,
          cacheRegistrations: true,
          readOnly: stores.config.readOnly,
        })
        if (!built.toolsDigest) throw new Error()
        // R228/T14: include the published tool-description and skill digests
        // from console/surface-pin.json in the signed manifest and Server Card.
        const pin = await readSurfacePin(join(consoleRoot(), 'surface-pin.json'))
        const surface = surfaceDigestEntry(pin) ?? undefined
        const payload = manifestSigningPayload({
          serverVersion: version,
          toolsDigest: built.toolsDigest,
          ...(surface ? { surface } : {}),
        })
        const stamp = await stores.snapshots.signCanonicalPayload(payload)
        return buildServerManifestSignatureFields({
          toolsDigest: built.toolsDigest,
          stamp,
          ...(surface ? { surface } : {}),
        })
      })().catch((error) => {
        signedManifestPromise = null
        throw error
      })
    }
    return signedManifestPromise
  }
  const sendManifestSigningError = (res: Response): void => {
    // Never log the error value here: key material and paths stay private.
    res.setHeader('Content-Type', 'application/json; charset=utf-8')
    res.setHeader('Cache-Control', 'no-store')
    res.status(500).json({ error: 'manifest_signing_failed' })
  }
  const sendWellKnown = (res: Response, status: number, body: unknown) => {
    res.setHeader('Content-Type', 'application/json; charset=utf-8')
    res.setHeader('Cache-Control', 'public, max-age=300')
    res.status(status).json(body)
  }
  // R82: SEP-2127 Server Card and AI Catalog. Public, advisory documents read
  // before a client connects; they never include credentials or tool names.
  // Both are stable functions of the base URL and the shared identity, so an
  // ETag can validate them and a repeated GET returns identical bytes.
  const setDiscoveryCors = (res: Response): void => {
    res.setHeader('Access-Control-Allow-Origin', '*')
    res.setHeader('Access-Control-Allow-Methods', 'GET')
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, If-None-Match')
    res.setHeader('Access-Control-Expose-Headers', 'ETag')
  }
  const sendDiscoveryDocument = (
    req: Request,
    res: Response,
    options: { mediaType: string; body: unknown; acceptHint: string },
  ): void => {
    res.setHeader('Vary', 'Accept')
    setDiscoveryCors(res)
    if (!acceptsMediaType(req.get('accept'), options.mediaType)) {
      res.setHeader('Content-Type', 'application/json; charset=utf-8')
      res.setHeader('Cache-Control', 'no-store')
      res.setHeader('Accept', options.mediaType)
      res.status(406).json({
        error: 'not_acceptable',
        message: `Accept must allow ${options.mediaType} (or */*, application/*, application/json).`,
        accepted: [options.mediaType],
        hint: options.acceptHint,
      })
      return
    }
    const serialized = JSON.stringify(options.body)
    const etag = etagFor(serialized)
    res.setHeader('Content-Type', `${options.mediaType}; charset=utf-8`)
    res.setHeader('Cache-Control', DISCOVERY_CACHE_CONTROL)
    res.setHeader('ETag', etag)
    if (ifNoneMatchMatches(req.get('if-none-match'), etag)) {
      res.status(304).end()
      return
    }
    res.status(200).send(serialized)
  }
  // Spec: Streamable HTTP servers MUST validate the Origin header and answer
  // 403 when a present Origin is not allowed. Missing Origin stays allowed so
  // non-browser clients keep working. Allowed browser origins come from the
  // configured public origin (APP_URL), the deploy URL, the explicit allowlist
  // (AGENT_ENV_MCP_ALLOWED_ORIGINS) and, for local development and tests, a
  // loopback Host. The list is never derived from an arbitrary Host or
  // X-Forwarded-Host header: in a DNS-rebinding request both Host and Origin
  // name the attacker's domain.
  const originOf = (value: string): string | null => {
    try {
      const parsed = new URL(value)
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null
      return parsed.origin
    } catch {
      return null
    }
  }
  // R479 (SEP-3609): the request Origin must be one serialized origin. Reject
  // comma-joined, whitespace-padded, credentialed, pathed or query values
  // instead of normalising them into an allowed origin.
  const requestOriginOf = (value: string): string | null => {
    if (!value || value.trim() !== value || /[\s,]/.test(value)) return null
    try {
      const parsed = new URL(value)
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null
      if (parsed.username || parsed.password || parsed.search || parsed.hash) return null
      if (parsed.pathname !== '/' && parsed.pathname !== '') return null
      if (value !== parsed.origin && value !== `${parsed.origin}/`) return null
      return parsed.origin
    } catch {
      return null
    }
  }
  // R479 (SEP-3609): Host is also valid when it is an IP literal for the
  // address the request arrived on (loopback or private network). Normalise
  // IPv4-mapped IPv6 so ::ffff:127.0.0.1 matches 127.0.0.1.
  const normalizeAddressLiteral = (raw: string): string | null => {
    let value = raw.trim().toLowerCase()
    if (value.startsWith('[') && value.endsWith(']')) value = value.slice(1, -1)
    const zone = value.indexOf('%')
    if (zone >= 0) value = value.slice(0, zone)
    if (isIP(value) === 0) return null
    const mappedV4 = /^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/.exec(value)
    if (mappedV4 && isIP(mappedV4[1]!) === 4) return mappedV4[1]!
    if (value.startsWith('::ffff:') && isIP(value) === 6) {
      const parts = value.slice('::ffff:'.length).split(':')
      if (parts.length === 2 && parts.every((part) => /^[0-9a-f]{1,4}$/.test(part))) {
        const high = Number.parseInt(parts[0]!, 16)
        const low = Number.parseInt(parts[1]!, 16)
        return `${high >> 8}.${high & 0xff}.${low >> 8}.${low & 0xff}`
      }
    }
    if (isIP(value) === 6) {
      try {
        return new URL(`http://[${value}]/`).hostname.replace(/^\[|\]$/g, '')
      } catch {
        return value
      }
    }
    return value
  }
  const localAddressLiteralsFor = (req: Pick<Request, 'socket'>): Set<string> => {
    const literals = new Set<string>()
    const raw = req.socket?.localAddress
    if (typeof raw !== 'string' || !raw) return literals
    const normalized = normalizeAddressLiteral(raw)
    if (normalized) literals.add(normalized)
    return literals
  }
  const isLoopbackOrLocalHost = (req: Pick<Request, 'socket'>, host: string): boolean => {
    const normalized = normalizeAddressLiteral(host)
    if (normalized && localAddressLiteralsFor(req).has(normalized)) return true
    if (host === 'localhost' || host === '::1') return true
    return normalized !== null && normalized.startsWith('127.')
  }
  const allowedMcpOriginsFor = (req: Request): Set<string> => {
    const allowed = new Set<string>()
    const add = (value: string | undefined): void => {
      const normalized = value ? originOf(value) : null
      if (normalized) allowed.add(normalized)
    }
    add(process.env.APP_URL?.trim())
    add(process.env.AGENT_ENV_PUBLIC_URL?.trim())
    add(stores.config.deployUrl)
    for (const candidate of stores.config.mcpAllowedOrigins ?? []) add(candidate)
    const hostHeader = typeof req.headers.host === 'string' ? req.headers.host.trim() : ''
    const presentedHost = hostHeader ? hostNameFromHeader(hostHeader) : null
    if (presentedHost && isLoopbackOrLocalHost(req, presentedHost)) {
      add(`${req.protocol === 'https' ? 'https' : 'http'}://${hostHeader}`)
    }
    return allowed
  }

  // R124 (SEP-3609): validate Host before anything else on /mcp. A rebound page
  // sends Host: evil.example and may omit Origin on the same-origin GET that
  // opens the SSE stream, so Origin validation alone does not stop DNS
  // rebinding. Allowed names are loopback, configured public origins and the
  // explicit AGENT_ENV_HTTP_ALLOWED_HOSTS list; the raw Host is never used to
  // widen this set and replies never list internal addresses.
  const canonicalHostName = (raw: string): string => {
    let value = raw.trim().toLowerCase()
    if (value.startsWith('[') && value.endsWith(']')) value = value.slice(1, -1)
    if (value.endsWith('.')) value = value.slice(0, -1)
    return value
  }
  const hostNameFromHeader = (raw: string): string | null => {
    const value = raw.trim().toLowerCase()
    if (!value || /[,\s/@]/.test(value)) return null
    if (value.startsWith('[')) {
      const match = /^\[([0-9a-f:.]+)\](?::(\d{1,5}))?$/.exec(value)
      if (!match) return null
      return match[1].endsWith('.') ? match[1].slice(0, -1) : match[1]
    }
    const match = /^([a-z0-9.-]+)(?::(\d{1,5}))?$/.exec(value)
    if (!match) return null
    const host = match[1].replace(/\.$/, '')
    if (!host || host.startsWith('.') || host.endsWith('.') || host.includes('..')) return null
    return host
  }
  const hostNameFromConfig = (raw: string | undefined): string | null => {
    const value = raw?.trim()
    if (!value) return null
    if (value.includes('://')) {
      try {
        return canonicalHostName(new URL(value).hostname)
      } catch {
        return null
      }
    }
    return hostNameFromHeader(value)
  }
  const allowedMcpHostsFor = (req?: Pick<Request, 'socket'>): Set<string> => {
    const allowed = new Set<string>(['localhost', '127.0.0.1', '::1'])
    const add = (raw: string | undefined): void => {
      const host = hostNameFromConfig(raw)
      if (host) allowed.add(host)
    }
    add(process.env.AGENT_ENV_PUBLIC_URL?.trim())
    add(process.env.APP_URL?.trim())
    add(stores.config.deployUrl)
    for (const candidate of stores.config.mcpAllowedOrigins ?? []) add(candidate)
    for (const candidate of (process.env.AGENT_ENV_HTTP_ALLOWED_HOSTS ?? '').split(/[,\s]+/)) add(candidate)
    if (req) for (const literal of localAddressLiteralsFor(req)) allowed.add(literal)
    return allowed
  }
  const sendHostDenied = (res: Response, code: 'HOST_REQUIRED' | 'HOST_NOT_ALLOWED', message: string): void => {
    res.status(421).json({
      jsonrpc: '2.0',
      error: { code: -32000, message, data: { code } },
      id: null,
      code,
    })
  }

  // R303 (T83): the same Host and Origin rules apply to /mcp, the console API
  // routes guarded by requireScope and the SSE stream, so a hostile duplicate,
  // comma-joined or foreign header gets the same answer on every transport.
  const guardHostAndOrigin = (req: Request, res: Response): boolean => {
    const rawHostHeader = req.headers.host
    const hostHeaderCount = Array.isArray(req.rawHeaders)
      ? req.rawHeaders.reduce((count, value, index) => (index % 2 === 0 && String(value).toLowerCase() === 'host' ? count + 1 : count), 0)
      : 0
    if (typeof rawHostHeader !== 'string' || rawHostHeader.trim() === '' || hostHeaderCount > 1) {
      sendHostDenied(res, 'HOST_REQUIRED', 'Misdirected Request: Host header is required for this endpoint.')
      return false
    }
    const presentedHost = hostNameFromHeader(rawHostHeader)
    const normalizedHost = presentedHost ? normalizeAddressLiteral(presentedHost) : null
    if (!presentedHost || (!allowedMcpHostsFor(req).has(presentedHost) && !(normalizedHost && allowedMcpHostsFor(req).has(normalizedHost)))) {
      sendHostDenied(res, 'HOST_NOT_ALLOWED', 'Misdirected Request: Host header is not allowed for this endpoint.')
      return false
    }
    const rawOrigin = req.headers.origin
    if (rawOrigin !== undefined) {
      const presented = Array.isArray(rawOrigin) ? rawOrigin.join(',') : rawOrigin
      if (presented.trim() !== '') {
        const normalized = requestOriginOf(presented)
        if (!normalized || !allowedMcpOriginsFor(req).has(normalized)) {
          res.status(403).json({
            jsonrpc: '2.0',
            error: {
              code: -32000,
              message: 'Forbidden: Origin header is not allowed for this endpoint.',
              data: { code: 'ORIGIN_NOT_ALLOWED' },
            },
            id: null,
            code: 'ORIGIN_NOT_ALLOWED',
          })
          return false
        }
      }
    }
    return true
  }

  function hasPostBody(req: Request): boolean {
    const transferEncoding = req.headers['transfer-encoding']
    if (transferEncoding !== undefined) return true
    const contentLength = req.headers['content-length']
    if (contentLength === undefined) return false
    const raw = Array.isArray(contentLength) ? contentLength[0] : contentLength
    const parsed = Number.parseInt(String(raw).trim(), 10)
    return Number.isFinite(parsed) && parsed > 0
  }
  app.get('/.well-known/oauth-protected-resource', (req, res) =>
    sendWellKnown(res, 200, oauthService.protectedResourceMetadata(requestBaseUrl(req))),
  )
  app.get('/.well-known/oauth-authorization-server', (req, res) =>
    sendWellKnown(res, 200, oauthService.authorizationServerMetadata(requestBaseUrl(req))),
  )
  app.post('/oauth/register', async (req, res) => {
    try {
      sendOAuthResult(res, await oauthService.registerClient(req.body, oauthClientKey(req)))
    } catch (error) {
      sendOAuthResult(res, { status: 500, json: { error: 'server_error', error_description: describeError(error) } })
    }
  })
  app.get('/authorize', async (req, res) => {
    try {
      const session = await oauthSessionFromCookie(req)
      sendOAuthResult(
        res,
        await oauthService.beginAuthorization({
          query: req.query as Record<string, unknown>,
          baseUrl: requestBaseUrl(req),
          clientKey: oauthClientKey(req),
          session,
        }),
      )
    } catch (error) {
      sendOAuthResult(res, { status: 500, json: { error: 'server_error', error_description: describeError(error) } })
    }
  })
  app.post('/oauth/login', async (req, res) => {
    try {
      sendOAuthResult(
        res,
        await oauthService.login({
          body: oauthFormBody(req),
          clientKey: oauthClientKey(req),
          baseUrl: requestBaseUrl(req),
        }),
      )
    } catch (error) {
      sendOAuthResult(res, { status: 500, json: { error: 'server_error', error_description: describeError(error) } })
    }
  })
  app.get('/oauth/consent', async (req, res) => {
    try {
      const session = await oauthSessionFromCookie(req)
      sendOAuthResult(
        res,
        await oauthService.consentPage({
          requestId: typeof req.query.id === 'string' ? req.query.id : '',
          session,
          clientKey: oauthClientKey(req),
        }),
      )
    } catch (error) {
      sendOAuthResult(res, { status: 500, json: { error: 'server_error', error_description: describeError(error) } })
    }
  })
  app.post('/oauth/consent', async (req, res) => {
    try {
      const session = await oauthSessionFromCookie(req)
      sendOAuthResult(
        res,
        await oauthService.decideConsent({
          body: oauthFormBody(req),
          session,
          clientKey: oauthClientKey(req),
          baseUrl: requestBaseUrl(req),
        }),
      )
    } catch (error) {
      sendOAuthResult(res, { status: 500, json: { error: 'server_error', error_description: describeError(error) } })
    }
  })
  app.post('/token', async (req, res) => {
    try {
      sendOAuthResult(
        res,
        await oauthService.exchangeToken({
          body: oauthFormBody(req),
          clientKey: oauthClientKey(req),
          baseUrl: requestBaseUrl(req),
          dpopHeader: firstHeaderValue(req.headers.dpop),
          authorizationHeader: firstHeaderValue(req.headers.authorization),
        }),
      )
    } catch (error) {
      sendOAuthResult(res, { status: 500, json: { error: 'server_error', error_description: describeError(error) } })
    }
  })
  app.post('/oauth/revoke', async (req, res) => {
    try {
      sendOAuthResult(
        res,
        await oauthService.revokeTokenRequest({
          body: oauthFormBody(req),
          clientKey: oauthClientKey(req),
          baseUrl: requestBaseUrl(req),
          authorizationHeader: firstHeaderValue(req.headers.authorization),
        }),
      )
    } catch {
      sendOAuthResult(res, {
        status: 500,
        json: { error: 'server_error', error_description: 'The revocation request could not be processed.' },
      })
    }
  })
  app.get(SERVER_CARD_PATH, async (req, res) => {
    try {
      const manifestSignature = manifestSigningEnabled ? await signedManifest(wellKnownVersion) : undefined
      sendDiscoveryDocument(req, res, {
        mediaType: SERVER_CARD_MEDIA_TYPE,
        body: buildServerCard({ baseUrl: requestBaseUrl(req), version: wellKnownVersion, manifestSignature }),
        acceptHint: `Send Accept: ${SERVER_CARD_MEDIA_TYPE} to get the Server Card.`,
      })
    } catch {
      sendManifestSigningError(res)
    }
  })
  app.get(AI_CATALOG_PATH, async (req, res) => {
    try {
      const manifestSignature = manifestSigningEnabled ? await signedManifest(wellKnownVersion) : undefined
      sendDiscoveryDocument(req, res, {
        mediaType: AI_CATALOG_MEDIA_TYPE,
        body: buildAiCatalog({ baseUrl: requestBaseUrl(req), version: wellKnownVersion, manifestSignature }),
        acceptHint: `Send Accept: ${AI_CATALOG_MEDIA_TYPE} to get the AI Catalog.`,
      })
    } catch {
      sendManifestSigningError(res)
    }
  })
  // R144: public machine-readable connection recipe referenced by the 401
  // authorizationDenial remediation.url and the Server Card _meta pointer.
  app.get(MCP_SETUP_PATH, (req, res) =>
    sendDiscoveryDocument(req, res, {
      mediaType: MCP_SETUP_MEDIA_TYPE,
      body: buildMcpSetup({ baseUrl: requestBaseUrl(req), version: wellKnownVersion }),
      acceptHint: `Send Accept: ${MCP_SETUP_MEDIA_TYPE} to get the MCP setup recipe.`,
    }),
  )
  app.options([SERVER_CARD_PATH, AI_CATALOG_PATH, MCP_SETUP_PATH], (_req, res) => {
    setDiscoveryCors(res)
    res.status(204).end()
  })
  app.get('/.well-known/mcp-server', async (_req, res) => {
    try {
      const manifestSignature = manifestSigningEnabled ? await signedManifest(wellKnownVersion) : undefined
      sendWellKnown(res, 200, {
        name: MCP_SERVER_NAME,
        version: wellKnownVersion,
        transport: MCP_TRANSPORT,
        endpoint: MCP_ENDPOINT,
        auth: MCP_AUTH,
        ...(manifestSignature ?? {}),
      })
    } catch {
      sendManifestSigningError(res)
    }
  })
  app.get('/.well-known/mcp-registry-auth', (_req, res) =>
    sendWellKnown(res, 200, { serverName: MCP_REGISTRY_NAME, version: wellKnownVersion }),
  )
  // R78/R93: Agent Feedback Protocol discovery. Public on purpose: an agent
  // reads it before it needs help, and the document carries no secrets or tool
  // list. It uses the same discovery-document contract as the card and catalog:
  // media type negotiation (406), ETag and If-None-Match (304).
  app.get('/.well-known/agent-feedback', (req, res) =>
    sendDiscoveryDocument(req, res, {
      mediaType: AGENT_FEEDBACK_MEDIA_TYPE,
      body: agentFeedbackDiscovery(requestBaseUrl(req), {
        types: FEEDBACK_TYPES,
        maxMessageChars: FEEDBACK_MAX_MESSAGE_CHARS,
        maxPerHour: FEEDBACK_MAX_PER_HOUR,
      }),
      acceptHint: `Send Accept: ${AGENT_FEEDBACK_MEDIA_TYPE} to get the Agent Feedback discovery document.`,
    }),
  )
  app.get('/.well-known/*', (_req, res) => sendWellKnown(res, 404, { error: 'not_found' }))

  // --- Remote MCP Streamable HTTP Endpoint (/mcp) ---
  // R5 part 2: explicit escalation endpoint for progressive authorization.
  app.post('/api/mcp/elevate', async (req, res) => {
    try {
      const auth = await extractCallerResult(req)
      const caller = auth.caller
      if (!caller) {
        res.setHeader(
          'WWW-Authenticate',
          auth.dpopError
            ? dpopChallenge(auth.dpopError)
            : `Bearer resource_metadata="${protectedResourceMetadataUrl(requestBaseUrl(req))}", scope="mcp:call"`,
        )
        const hasHeader = Boolean(req.headers.authorization && req.headers.authorization.toLowerCase().startsWith('bearer '))
        const denial = authDenial({
          code: hasHeader ? 'AUTH_TOKEN_INVALID' : 'AUTH_TOKEN_MISSING',
          requiredScopes: ['mcp:call'],
          remediationHint:
            'Authenticate with OAuth 2.1 (scope mcp:call) via /.well-known/oauth-protected-resource, or send Authorization: Bearer <aenv_token> with a valid mcp:call token.',
          remediationUrl: `${requestBaseUrl(req).replace(/\/+$/, '')}/.well-known/mcp-setup.json`,
        })
        res.status(401).json({
          ok: false,
          error: 'Provide Authorization: Bearer <aenv_token>.',
          denial,
          ...(auth.dpopError ? { dpopError: auth.dpopError.error } : {}),
        })
        return
      }
      if (!hasScope(caller, 'mcp:call')) {
        const denial = authDenial({
          code: 'AUTH_SCOPE_REQUIRED',
          requiredScopes: ['mcp:call'],
          remediationHint: 'Use a token with the "mcp:call" scope, then request the elevation again.',
        })
        res.status(403).json({ ok: false, error: 'Token lacks the "mcp:call" scope for /mcp.', denial })
        return
      }
      const requestedTtl =
        req.body && typeof req.body === 'object' && typeof (req.body as { ttlSeconds?: unknown }).ttlSeconds === 'number'
          ? Math.floor((req.body as { ttlSeconds: number }).ttlSeconds)
          : 900
      const ttlSeconds = Math.min(Math.max(requestedTtl, 60), 3600)
      const key = bearerHash(req)
      const now = Date.now()
      const entry: ScopeElevation = {
        callerKey: key,
        tokenId: caller.tokenId ?? null,
        label: caller.label,
        role: caller.role,
        scope: WRITE_SCOPE,
        grantedAt: new Date(now).toISOString(),
        expiresAt: now + ttlSeconds * 1000,
        ttlSeconds,
        source: 'POST /api/mcp/elevate',
      }
      const reserved = reserveScopeElevation(
        scopeElevations,
        key,
        entry,
        stores.config.scopeElevationsMax,
        now,
      )
      if (!reserved.ok) {
        res
          .status(429)
          .setHeader('Retry-After', String(reserved.retryAfterSec))
          .json({
            ok: false,
            code: 'ELEVATION_LIMIT',
            error: localizeServerText('Too many live write-scope elevations on this server. Try again later.', resolveServerLang(req.query, req.header('accept-language'))),
            retryAfterSec: reserved.retryAfterSec,
            limit: stores.config.scopeElevationsMax,
            hint: 'Wait for an existing elevation to expire, then request a new one.',
          })
        return
      }
      elevationLog.unshift({
        ...entry,
        id: `elev_${randomBytes(5).toString('hex')}`,
        expiresAtIso: new Date(entry.expiresAt).toISOString(),
      })
      const maxLog = Math.max(1, stores.config.elevationLogMax)
      if (elevationLog.length > maxLog) elevationLog.length = maxLog
      hub.publish('mcp_scope_elevated', {
        scope: entry.scope,
        label: entry.label,
        tokenId: entry.tokenId,
        expiresAt: entry.expiresAt,
      })
      res
        .status(200)
        .setHeader('WWW-Authenticate', `Bearer scope="${WRITE_SCOPE}", expires_in="${ttlSeconds}"`)
        .json({
          ok: true,
          scope: entry.scope,
          ttlSeconds,
          grantedAt: entry.grantedAt,
          expiresAt: new Date(entry.expiresAt).toISOString(),
          hint: `Call the privileged tool again within ${ttlSeconds} seconds. The grant is bound to this Bearer token.`,
        })
    } catch (error) {
      res.status(500).json({ ok: false, error: describeError(error) })
    }
  })

  app.get('/api/mcp/elevations', requireScope('traces:read'), requireAdminScope, async (_req, res) => {
    const now = Date.now()
    const active = [...scopeElevations.values()]
      .filter((entry) => entry.expiresAt > now)
      .map((entry) => ({
        tokenId: entry.tokenId,
        label: entry.label,
        role: entry.role,
        scope: entry.scope,
        grantedAt: entry.grantedAt,
        expiresAt: new Date(entry.expiresAt).toISOString(),
        ttlSeconds: entry.ttlSeconds,
      }))
    sendRedactedJson(res, 200, {
      ok: true,
      activeCount: active.length,
      active,
      log: elevationLog,
    })
  })

  // R8c: resilience settings, circuit breaker state and per-tool reliability
  // metrics from TraceStore (calls, errors, timeouts, retries, circuit opens,
  // idempotent replays).
  app.get('/api/mcp/resilience', requireScope('traces:read'), requireAdminScope, async (req, res) => {
    try {
      const service = getResilienceService(stores.config)
      // Show the shared on-disk state, including after a restart or from another replica.
      await service.refreshState()
      const analysis = await stores.traces.analyze({ limit: 1000, access: ownerAccessFor(req) })
      sendRedactedJson(res, 200, {
        ok: true,
        persistent: true,
        settings: service.getSettings(),
        circuits: service.circuitSnapshot(),
        idempotencyEntries: service.idempotencySize(),
        totals: {
          calls: analysis.totals.calls,
          errors: analysis.totals.errors,
          timeouts: analysis.totals.timeouts,
          retries: analysis.totals.retries,
          circuitOpens: analysis.totals.circuitOpens,
          circuitBlocked: analysis.totals.circuitBlocked,
          idempotentReplays: analysis.totals.idempotentReplays,
        },
        tools: analysis.tools.map((tool) => ({
          tool: tool.tool,
          calls: tool.calls,
          errors: tool.errors,
          timeouts: tool.timeouts,
          retries: tool.retries,
          circuitOpens: tool.circuitOpens,
          circuitBlocked: tool.circuitBlocked,
          idempotentReplays: tool.idempotentReplays,
          errorRate: tool.errorRate,
          p95Ms: tool.p95Ms,
        })),
      })
    } catch (error) {
      sendRedactedJson(res, 500, { ok: false, error: describeError(error) })
    }
  })

  app.all('/mcp', async (req, res) => {
    // R78: every /mcp response carries the feedback link, so a tool error that
    // arrives inside SSE or JSON-RPC already has it before headers are sent.
    res.setHeader('Link', AGENT_FEEDBACK_LINK)
    let cleanupLegacyInFlight = (): void => undefined
    try {
      // R124: Host validation for /mcp (SEP-3609). Missing, duplicated or
      // non-allowlisted Host is refused before Origin, auth and dispatch.
      // R303: the same guard is shared with the console API and SSE routes.
      if (!guardHostAndOrigin(req, res)) return
      // R124: POST /mcp with a body must be application/json (parameters such
      // as charset=utf-8 are allowed). Empty POST, GET and DELETE keep their
      // existing behaviour; the SDK still owns the legacy-era checks.
      if (req.method === 'POST' && hasPostBody(req)) {
        const rawContentType = req.headers['content-type']
        const presentedContentType = Array.isArray(rawContentType) ? rawContentType.join(',') : (rawContentType ?? '')
        const mediaType = presentedContentType.split(';', 1)[0].trim().toLowerCase()
        if (mediaType !== 'application/json') {
          res.status(415).json({
            error: 'Unsupported Media Type: Content-Type must be application/json.',
            message: 'Content-Type must be application/json.',
            code: 'UNSUPPORTED_MEDIA_TYPE',
          })
          return
        }
      }
      const auth = await extractCallerResult(req)
      const caller = auth.caller
      if (!caller) {
        res.setHeader(
          'WWW-Authenticate',
          auth.dpopError
            ? dpopChallenge(auth.dpopError)
            : `Bearer resource_metadata="${protectedResourceMetadataUrl(requestBaseUrl(req))}", scope="mcp:call"`,
        )
        const hasHeader = Boolean(req.headers.authorization && req.headers.authorization.toLowerCase().startsWith('bearer '))
        const denial = authDenial({
          code: hasHeader ? 'AUTH_TOKEN_INVALID' : 'AUTH_TOKEN_MISSING',
          requiredScopes: ['mcp:call'],
          remediationHint:
            'Authenticate with OAuth 2.1 (scope mcp:call) via /.well-known/oauth-protected-resource, or send Authorization: Bearer <aenv_token> with a valid mcp:call token.',
          remediationUrl: `${requestBaseUrl(req).replace(/\/+$/, '')}/.well-known/mcp-setup.json`,
        })
        res.status(401).json({
          jsonrpc: '2.0',
          error: {
            code: -32001,
            message: 'Unauthorized: Provide Authorization: Bearer <aenv_token>',
            data: { authorizationDenial: denial, ...denial, ...(auth.dpopError ? { dpopError: auth.dpopError.error } : {}) },
          },
          id: null,
        })
        return
      }

      if (!hasScope(caller, 'mcp:call')) {
        const denial = authDenial({
          code: 'AUTH_SCOPE_REQUIRED',
          requiredScopes: ['mcp:call'],
          remediationHint: 'Use a token with the "mcp:call" scope; ask the operator to issue one.',
        })
        res.status(403).json({
          jsonrpc: '2.0',
          error: {
            code: -32003,
            message: 'Forbidden: Token lacks required "mcp:call" scope for /mcp endpoint.',
            data: { authorizationDenial: denial, ...denial },
          },
          id: null,
        })
        return
      }

      const firstString = (value: unknown): string | null => {
        if (typeof value === 'string') return value
        if (Array.isArray(value) && typeof value[0] === 'string') return value[0]
        return null
      }

      const rawProfile = firstString(req.query.profile) ?? firstString(req.headers['x-mcp-profile'])
      const rawGroups = firstString(req.query.groups) ?? firstString(req.headers['x-mcp-groups'])
      const rawAgent = firstString(req.query.agent) ?? firstString(req.headers['x-mcp-agent'])
      // R135: an unknown profile is a first-contact mistake, never a silent
      // fallback to the full catalogue. Keep the R114 envelope and add next_step.
      const requestedProfileName = typeof rawProfile === 'string' ? rawProfile.trim().toLowerCase() : ''
      if (requestedProfileName && !(MCP_PROFILE_IDS as readonly string[]).includes(requestedProfileName)) {
        const denial = makeAuthorizationDenial({
          code: 'PROFILE_UNKNOWN',
          reason: 'unknown_profile',
          requestable: false,
          retryable: true,
          approvable: false,
          legacyCode: 'PROFILE_UNKNOWN',
          next_step: NEXT_STEP_GATEWAY,
          remediation: { hint: NEXT_STEP_GATEWAY, command: null, url: '/mcp?profile=gateway' },
        })
        res.status(400).json({
          jsonrpc: '2.0',
          error: {
            code: -32602,
            message: UNKNOWN_PROFILE_MESSAGE,
            data: { authorizationDenial: denial, ...denial },
          },
          id: null,
        })
        return
      }
      // Roadmap P7: the per-request log level comes in `_meta` and the SDK
      // lifts the `io.modelcontextprotocol/*` keys out of the handler's view, so
      // this exchange reads it from the raw body before dispatch.
      const rawRequestMeta =
        req.body && typeof req.body === 'object'
          ? ((req.body as { params?: { _meta?: unknown } }).params?._meta as Record<string, unknown> | undefined)
          : undefined
      // The handler context carries no envelope on this transport, so the era is
      // fixed here, from the header or the body envelope, once per exchange.
      const requestIsModern =
        String(req.headers['mcp-protocol-version'] ?? '') === '2026-07-28' ||
        (rawRequestMeta &&
          typeof rawRequestMeta === 'object' &&
          rawRequestMeta['io.modelcontextprotocol/protocolVersion'] === '2026-07-28')

      // R475: legacy POST with a body needs both media types in Accept. Auth
      // and scope checks run first, so an unauthorised caller keeps 401/403.
      if (req.method === 'POST' && !requestIsModern && hasPostBody(req)) {
        const rawAccept = req.headers.accept
        const accept = Array.isArray(rawAccept) ? rawAccept.join(',') : (rawAccept ?? '')
        if (!accept.includes('application/json') || !accept.includes('text/event-stream')) {
          res.status(406).json({
            jsonrpc: '2.0',
            error: {
              code: -32000,
              message: 'Not Acceptable: Client must accept both application/json and text/event-stream',
              data: { code: 'NOT_ACCEPTABLE' },
            },
            id: null,
            code: 'NOT_ACCEPTABLE',
          })
          return
        }
      }

      // R504: a JSON-RPC batch is one request line with one body cap, so a
      // million tiny messages could fit under 1 MiB and still burn the worker.
      // Refuse a batch above the message cap before anything iterates it.
      if (Array.isArray(req.body) && req.body.length > requestLimits.maxBatchMessages) {
        res.status(400).json({
          jsonrpc: '2.0',
          error: {
            code: -32600,
            message: `Invalid Request: a JSON-RPC batch may hold at most ${requestLimits.maxBatchMessages} messages; received ${req.body.length}.`,
            data: {
              code: 'BATCH_TOO_LARGE',
              limitMessages: requestLimits.maxBatchMessages,
              received: req.body.length,
              hint: `Split the batch or raise AGENT_ENV_HTTP_MAX_BATCH_MESSAGES (default ${requestLimits.maxBatchMessages}).`,
            },
          },
          id: null,
          code: 'BATCH_TOO_LARGE',
          limitMessages: requestLimits.maxBatchMessages,
          received: req.body.length,
        })
        return
      }
      const bodyMessageList: Array<Record<string, unknown>> = Array.isArray(req.body)
        ? (req.body as unknown[]).filter((m): m is Record<string, unknown> => Boolean(m) && typeof m === 'object')
        : req.body && typeof req.body === 'object'
          ? [req.body as Record<string, unknown>]
          : []
      pruneLegacySessions()
      const presentedMcpSessionRaw = firstString(req.headers['mcp-session-id'])
      const sanitizedPresentedSession = sanitizeSessionId(presentedMcpSessionRaw)
      const presentedLegacySession =
        !requestIsModern && sanitizedPresentedSession ? legacySessions.get(sanitizedPresentedSession) : undefined
      // R340: a session request is a post-initialize request. MCP clients MUST
      // send the negotiated MCP-Protocol-Version header; reject a session without
      // it instead of silently defaulting a sessionful call to 2025-03-26.
      if (presentedLegacySession && !firstString(req.headers['mcp-protocol-version'])) {
        res.status(400).json({
          jsonrpc: '2.0',
          error: {
            code: -32000,
            message: 'Bad Request: MCP-Protocol-Version header is required on a session request.',
          },
          id: null,
        })
        return
      }
      const legacyInitializeRequested =
        !requestIsModern && req.method === 'POST' && bodyMessageList.some((m) => m.method === 'initialize')
      const creatingLegacySession = legacyInitializeRequested && !presentedLegacySession
      const newLegacySessionId = creatingLegacySession ? `mcp_${randomBytes(16).toString('hex')}` : null
      const rawSession =
        firstString(req.query.session) ??
        firstString(req.headers['x-mcp-session-id']) ??
        presentedMcpSessionRaw
      const sanitizedSession = sanitizeSessionId(rawSession)
      const usageSessionId =
        presentedLegacySession?.id ??
        newLegacySessionId ??
        sanitizedSession ??
        caller.defaultSessionId ?? null
      // A per-request trace id cannot join a stateless search with the next dispatch.
      const sessionId = usageSessionId ?? `http_${Date.now().toString(36)}`
      // A server-minted session id that is no longer in the table was deleted,
      // expired or evicted: answer 404 so the client re-initializes cleanly.
      // Client-chosen legacy labels keep the old stateless behaviour below.
      if (
        !requestIsModern &&
        presentedMcpSessionRaw &&
        !presentedLegacySession &&
        /^mcp_[a-f0-9]{32}$/.test(presentedMcpSessionRaw)
      ) {
        res.status(404).json({
          jsonrpc: '2.0',
          error: {
            code: -32001,
            message:
              'Session expired: the server restarted, the session timed out, or it was evicted. Start over with a new initialize request.',
            data: {
              code: 'SESSION_EXPIRED',
              retryable: true,
              recovery: 'initialize',
            },
          },
          id: null,
        })
        return
      }
      const agentLabel = sanitizeAgentLabel(rawAgent) ?? caller.label

      const extraBridgeToolCount = stores.bridge
        .listCached()
        .filter((srv) => srv.enabled && srv.exposeNativeTools && srv.pinStatus !== 'drift_detected')
        .reduce((sum, srv) => sum + srv.tools.length, 0)

      const requestedProfile = resolveMcpProfileSelection({
        profile: rawProfile,
        groups: rawGroups,
        extraBridgeToolCount,
      })
      const enforcedProfile = enforceTokenMcpPolicy(
        requestedProfile,
        {
          mcpProfile: caller.mcpProfile ?? null,
          mcpAllowedGroups: caller.mcpAllowedGroups ?? null,
        },
        extraBridgeToolCount,
      )

      const rawMaxOutput = typeof req.query.maxOutputChars === 'string' ? Number.parseInt(req.query.maxOutputChars, 10) : NaN
      const maxInlineOutputChars =
        Number.isFinite(rawMaxOutput) && rawMaxOutput >= 1_000 && rawMaxOutput <= 200_000 ? rawMaxOutput : null
      const rawLargeResults = typeof req.query.largeResults === 'string' ? req.query.largeResults.trim().toLowerCase() : ''
      const largeResultsMode: 'artifact' | 'complete' =
        rawLargeResults === 'complete'
          ? 'complete'
          : rawLargeResults === 'artifact'
            ? 'artifact'
            : process.env.AGENT_ENV_LARGE_RESULTS_MODE?.trim().toLowerCase() === 'complete'
              ? 'complete'
              : 'artifact'
      const artifactOperator = caller.role === 'admin'

      const requestLogLevel =
        rawRequestMeta && typeof rawRequestMeta === 'object' && typeof rawRequestMeta['io.modelcontextprotocol/logLevel'] === 'string'
          ? (rawRequestMeta['io.modelcontextprotocol/logLevel'] as string)
          : null
      // MCP Apps (extension io.modelcontextprotocol/ui): a modern request names
      // the extension in its envelope; a 2025 initialize names it in
      // params.capabilities. Without either, tools/list carries no _meta.ui.
      const rawClientCapabilities =
        rawRequestMeta && typeof rawRequestMeta === 'object'
          ? rawRequestMeta['io.modelcontextprotocol/clientCapabilities']
          : undefined
      const bodyClientCapabilities =
        req.body && typeof req.body === 'object'
          ? (req.body as { params?: { capabilities?: unknown } }).params?.capabilities
          : undefined
      const mcpApps = clientDeclaresMcpApps(rawClientCapabilities ?? bodyClientCapabilities)

      // One factory serves both protocol eras and the sessionful legacy path:
      // the 2026-07-28 envelope path, the stateless 2025 fallback and a
      // 2025-era session (`initialize` + Mcp-Session-Id) construct the same
      // server, so the tool set, policy gates, approval trigger and output
      // limit can never drift apart. `server/discover`, the `_meta` envelope,
      // `resultType` and the -32022 rejection come from the SDK; this endpoint
      // keeps owning auth, profile clamping and telemetry.
      let registeredToolsCount = 0
      let lastServer: { close: () => Promise<void> } | null = null
      let ensureLegacyTools: (() => number) | undefined
      const exchange: McpExchangeState = {
        scopeChallengeHeader: null,
        approvalTriggered: false,
        rateLimitRetryAfterSec: null,
        tokenBudgetRetryAfterSec: null,
      }
      // R8c: optional write idempotency key from the HTTP header.
      const rawIdempotencyHeader = req.headers['idempotency-key'] ?? req.headers['x-idempotency-key']
      const idempotencyKey =
        typeof rawIdempotencyHeader === 'string' && /^[A-Za-z0-9._:-]{1,200}$/.test(rawIdempotencyHeader.trim())
          ? rawIdempotencyHeader.trim()
          : null
      const ownerKey = caller.tokenId ?? `tok_${bearerHash(req)}`
      const resilienceCallerId = ownerKey
      const callerIsAdmin = hasScope(caller, 'admin')
      const rawApprovalHeader = req.headers[APPROVAL_ID_HEADER]
      const oobApprovalId =
        typeof rawApprovalHeader === 'string' && /^oob_[A-Za-z0-9_-]{4,120}$/.test(rawApprovalHeader.trim())
          ? rawApprovalHeader.trim()
          : null
      const requestMethod = req.body && typeof req.body === 'object' ? (req.body as { method?: unknown }).method : undefined
      const toolCallName =
        req.body && typeof req.body === 'object'
          ? (req.body as { params?: { name?: unknown } }).params?.name
          : undefined
      // Describe only the progressive write gate. Tool policy, approvals and
      // workspace checks still apply independently at the point of execution.
      const progressiveWriteGate = () => {
        if (enforcedProfile.profileId !== 'gateway' && enforcedProfile.profileId !== 'minimal') return 'profile_policy'
        if (hasStandingWriteGrant(caller)) return 'standing'
        return activeElevation(req) ? 'temporary' : 'elevation_required'
      }
      if (requestMethod === 'tools/list' && !presentedLegacySession) {
        res.setHeader('X-MCP-AIO-Write-Gate', stores.config.readOnly ? 'read_only' : progressiveWriteGate())
        res.setHeader('Cache-Control', 'private, no-store')
      }
      const skipToolsDigest = requestMethod === 'tools/call' || requestMethod === 'tools/list'
      const onApprovalRequired = (approvalId: string, tool: string, reason: string) => {
        const current = mcpExchangeStorage.getStore() ?? exchange
        current.approvalTriggered = true
        hub.publish('approval_updated', { approvalId, tool, status: 'pending', reason })
      }
      const requestLang = resolveMcpLang(req.query.lang, req.header('accept-language'))
      const requestScopedBase = (cancelSignal?: AbortSignal) => ({
        sessionId,
        usageSessionId,
        agent: agentLabel,
        lang: requestLang,
        runId: null as string | null,
        maxInlineOutputChars,
        largeResultsMode,
        artifactOperator,
        guardianOperator: caller.role === 'admin',
        idempotencyKey,
        callerId: resilienceCallerId,
        isAdmin: callerIsAdmin,
        callerLabel: caller.label,
        tokenId: caller.tokenId ?? null,
        agentId: caller.agentId ?? null,
        resourceSubscriptionMode: (requestIsModern ? 'modern' : 'legacy') as 'legacy' | 'modern',
        onResourceUpdated: (uri: string) => {
          if (requestIsModern) {
            modernBusFor(ownerKey).publish({ kind: 'resource_updated', uri })
            return
          }
          if (presentedLegacySession?.subscribedResourceUris.has(uri)) {
            return presentedLegacySession.sendResourceUpdated(uri)
          }
          return undefined
        },
        onResourceListChanged: () => {
          if (requestIsModern) {
            modernBusFor(ownerKey).publish({ kind: 'resources_list_changed' })
            return
          }
          if (presentedLegacySession) return presentedLegacySession.sendResourceListChanged()
          return undefined
        },
        onToolsListChanged: () => {
          notifyToolsListChanged()
          return undefined
        },
        subscribedResourceUris: presentedLegacySession?.subscribedResourceUris,
        ...(cancelSignal ? { cancelSignal } : {}),
        onApprovalRequired,
      })
      const buildServer = () => {
        const built = buildMcpServerInstance(stores, {
          sessionId,
          agent: agentLabel,
          allowedGroups: enforcedProfile.groups,
          allowedExtraTools: enforcedProfile.allowedExtraTools,
          excludedTools: enforcedProfile.excludedTools,
          dispatchableGroups: enforcedProfile.dispatchCeilingGroups,
          maxInlineOutputChars,
          largeResultsMode,
          artifactOperator,
          enforcePolicyGates: true,
          // Roadmap P4: the confirmation state names the profile and the
          // token, so an approval for one caller never authorizes another.
          mrtr: { profileId: enforcedProfile.profileId, tokenId: caller.tokenId ?? null },
          oobApprovalId,
          requestLogLevel,
          requestIsModern,
          mcpApps,
          // R8c: idempotency key (HTTP header) and stable caller identity.
          idempotencyKey,
          callerId: resilienceCallerId,
          agentId: caller.agentId ?? null,
          // R155: a denied daily agent limit is visible on the Agent Control Center SSE stream.
          onAgentLimitDenied: (info) => {
            hub.publish('agents_updated', { action: 'limit_exceeded', ...info })
          },
          // R125: surface the tools/call limit as HTTP 429 + Retry-After. The
          // callback reads the per-exchange state, so a cached legacy session
          // reports the limit on the request that actually hit it.
          onRateLimited: (info) => {
            const current = mcpExchangeStorage.getStore() ?? exchange
            current.rateLimitRetryAfterSec = Math.max(current.rateLimitRetryAfterSec ?? 0, info.retryAfterSeconds)
          },
          // R210: surface a per-token period budget refusal as HTTP 429 + Retry-After.
          onTokenBudgetExceeded: (info) => {
            const current = mcpExchangeStorage.getStore() ?? exchange
            current.tokenBudgetRetryAfterSec = Math.max(current.tokenBudgetRetryAfterSec ?? 0, info.retryAfterSeconds)
          },
          skipToolsDigest,
          clientRootsRegistry,
          resourceSubscriptionMode: requestIsModern ? 'modern' : 'legacy',
          onResourceUpdated: (uri) => {
            modernBusFor(ownerKey).publish({ kind: 'resource_updated', uri })
          },
          onAlertResourceUpdated: notifyAlertResourceUpdated,
          onResourceListChanged: () => {
            modernBusFor(ownerKey).publish({ kind: 'resources_list_changed' })
          },
          onToolsListChanged: () => {
            notifyToolsListChanged()
          },
          cacheRegistrations: true,
          deferLazyTools: creatingLegacySession,
          onlyTool: requestMethod === 'tools/call' && typeof toolCallName === 'string' ? toolCallName : null,
          // R5 part 2: AGENT_ENV_READONLY=1 hides and refuses every write tool.
          readOnly: stores.config.readOnly,
          // R5 part 2: progressive authorization for privileged write tools.
          authorizeWrite: (tool) => {
            const current = mcpExchangeStorage.getStore() ?? exchange
            if (progressiveWriteGate() !== 'elevation_required') return { allowed: true }
            current.scopeChallengeHeader = `Bearer error="insufficient_scope", scope="${WRITE_SCOPE}", resource_metadata="${protectedResourceMetadataUrl(requestBaseUrl(req))}", error_description="Call POST /api/mcp/elevate with this Bearer token before a privileged write tool."`
            return {
              allowed: false,
              code: 'MCP_SCOPE_ELEVATION_REQUIRED',
              message: `Tool "${tool}" is a privileged write operation and this token starts with read access only.`,
              hint: 'Call POST /api/mcp/elevate with the same Bearer token to grant scope mcp:write (default 900 seconds), then retry the same call. The grant is logged and bound to this token.',
              requiredScope: WRITE_SCOPE,
            }
          },
          onApprovalRequired,
        })
        registeredToolsCount = built.registeredToolsCount
        lastServer = built.server
        ensureLegacyTools = built.ensureTools
        return built.server
      }
      const mcpHandler = presentedLegacySession
        ? null
        : createMcpHandler(buildServer, {
            legacy: 'stateless',
            responseMode: 'auto',
            bus: modernBusFor(ownerKey),
            onerror: (error) => {
              if (isExpectedParamHeaderRecovery(error)) return
              void logServerWarning('[mcp] handler error', error)
            },
          })

      const protocol = req.headers['x-forwarded-proto'] === 'https' ? 'https' : req.protocol || 'http'
      const host = req.headers.host ?? 'localhost:3000'
      const url = `${protocol}://${host}${req.originalUrl}`

      const headers = new Headers()
      for (const [key, val] of Object.entries(req.headers)) {
        if (Array.isArray(val)) {
          for (const item of val) headers.append(key, item)
        } else if (typeof val === 'string') {
          headers.set(key, val)
        }
      }

      const hasBody = req.method !== 'GET' && req.method !== 'HEAD'
      const abortCtrl = new AbortController()
      res.once('close', () => {
        if (!res.writableEnded) abortCtrl.abort()
      })
      const webReq = new globalThis.Request(url, {
        method: req.method,
        headers,
        signal: abortCtrl.signal,
        ...(hasBody && req.body !== undefined ? { body: JSON.stringify(req.body) } : {}),
      })

      let effectiveSession: LegacyMcpSession | null = presentedLegacySession ?? null
      let persistentSession = Boolean(presentedLegacySession)
      const responseInFlightKeys: string[] = []
      cleanupLegacyInFlight = (): void => {
        for (const key of responseInFlightKeys) legacyInFlight.delete(key)
      }
      res.once('close', () => cleanupLegacyInFlight())
      let webRes: globalThis.Response
      if (presentedLegacySession) {
        // R505: a session owned by another caller or bound to another profile
        // answers exactly like an expired id, so the endpoint cannot be used
        // to probe which session ids exist.
        if (
          presentedLegacySession.ownerKey !== ownerKey ||
          presentedLegacySession.profileId !== enforcedProfile.profileId
        ) {
          res.status(404).json({
            jsonrpc: '2.0',
            error: {
              code: -32001,
              message:
                'Session expired: the server restarted, the session timed out, or it was evicted. Start over with a new initialize request.',
              data: {
                code: 'SESSION_EXPIRED',
                retryable: true,
                recovery: 'initialize',
              },
            },
            id: null,
          })
          return
        }
        const lastEventIdHeader = firstString(req.headers['last-event-id'])
        if (
          req.method === 'GET' &&
          lastEventIdHeader &&
          !legacyEventBuffer.hasEvent(presentedLegacySession.id, lastEventIdHeader)
        ) {
          res.status(400).json({
            jsonrpc: '2.0',
            error: {
              code: -32000,
              message: 'Bad Request: Last-Event-ID is unknown or its replay buffer expired.',
            },
            id: null,
          })
          return
        }
        const rpcRequestMessages = bodyMessageList.filter(
          (message) =>
            typeof message.method === 'string' &&
            message.id !== undefined &&
            message.id !== null &&
            !('result' in message) &&
            !('error' in message),
        )
        const cancelNote = bodyMessageList.find((message) => message.method === 'notifications/cancelled')
        const cancelParams =
          cancelNote && cancelNote.params && typeof cancelNote.params === 'object'
            ? (cancelNote.params as Record<string, unknown>)
            : null
        const cancelRequestId = cancelParams?.requestId
        let matchedCancelEntry: LegacyInFlightEntry | undefined
        if (cancelNote && (typeof cancelRequestId === 'string' || typeof cancelRequestId === 'number')) {
          const key = legacyInFlightKey(presentedLegacySession.id, cancelRequestId)
          matchedCancelEntry = legacyInFlight.get(key)
          if (matchedCancelEntry) {
            legacyInFlight.delete(key)
            try {
              matchedCancelEntry.controller.abort(new Error('cancelled by client'))
            } catch {
              // ignore abort errors
            }
          }
        }
        // R507: in-flight requests are capped per caller and globally. Over the
        // cap the request is refused with 429 IN_FLIGHT_LIMIT; an older
        // request that belongs to someone else is never evicted or aborted.
        if (rpcRequestMessages.length > 0) {
          pruneLegacySessions()
          let callerInFlight = 0
          for (const entry of legacyInFlight.values()) {
            if (entry.ownerKey === ownerKey) callerInFlight += 1
          }
          const overCaller = callerInFlight + rpcRequestMessages.length > legacyLimits.maxInFlightPerCaller
          const overGlobal = legacyInFlight.size + rpcRequestMessages.length > legacyLimits.maxInFlight
          if (overCaller || overGlobal) {
            res.setHeader('Retry-After', '1')
            res.status(429).json({
              jsonrpc: '2.0',
              error: {
                code: -32000,
                message: overCaller
                  ? st(requestLang, 'mcp.inFlight.callerLimit')
                  : st(requestLang, 'mcp.inFlight.serverLimit'),
                data: overCaller
                  ? {
                      code: 'IN_FLIGHT_LIMIT',
                      limitInFlightPerCaller: legacyLimits.maxInFlightPerCaller,
                      retryable: true,
                      recovery: 'wait',
                    }
                  : {
                      code: 'IN_FLIGHT_LIMIT',
                      limitInFlight: legacyLimits.maxInFlight,
                      retryable: true,
                      recovery: 'wait',
                    },
              },
              id: null,
            })
            return
          }
        }
        const controllers: AbortController[] = []
        for (const message of rpcRequestMessages) {
          const rid = message.id
          if (typeof rid !== 'string' && typeof rid !== 'number') continue
          controllers.push(trackLegacyInFlight(presentedLegacySession.id, ownerKey, rid, String(message.method)))
          responseInFlightKeys.push(legacyInFlightKey(presentedLegacySession.id, rid))
        }
        const cancelSignal =
          controllers.length === 0
            ? undefined
            : controllers.length === 1
              ? controllers[0].signal
              : AbortSignal.any(controllers.map((controller) => controller.signal))
        const needsTools = bodyMessageList.some(
          (message) => message.method === 'tools/list' || message.method === 'tools/call',
        )
        if (needsTools && presentedLegacySession.ensureTools) {
          const materializedCount = presentedLegacySession.ensureTools()
          if (materializedCount > 0) {
            presentedLegacySession.registeredToolsCount = materializedCount
            presentedLegacySession.estimatedSchemaTokens = materializedCount * ESTIMATED_TOKENS_PER_TOOL_SCHEMA
          }
        }
        const requestScoped = requestScopedBase(cancelSignal)
        presentedLegacySession.lastSeenAt = Date.now()
        legacySessions.delete(presentedLegacySession.id)
        legacySessions.set(presentedLegacySession.id, presentedLegacySession)
        webRes = await mcpExchangeStorage.run(exchange, () =>
          runWithMcpRequestState(requestScoped, () =>
            presentedLegacySession.transport.handleRequest(webReq, hasBody ? { parsedBody: req.body } : undefined),
          ),
        )
        if (matchedCancelEntry) {
          presentedLegacySession.transport.closeSSEStream(matchedCancelEntry.requestId)
        }
        if (req.method === 'DELETE' && webRes.status < 400) {
          closeLegacySession(presentedLegacySession.id)
        }
      } else if (creatingLegacySession && newLegacySessionId) {
        pruneLegacySessions()
        // R506: each caller token can hold only maxSessionsPerCaller live
        // sessions. A caller at the cap gets 429 SESSION_LIMIT, so one caller
        // cannot fill the table and evict sessions that belong to others.
        let ownSessionCount = 0
        let oldestOwnSessionId: string | undefined
        for (const [sessionId, session] of legacySessions) {
          if (session.ownerKey !== ownerKey) continue
          ownSessionCount += 1
          if (oldestOwnSessionId === undefined) oldestOwnSessionId = sessionId
        }
        if (ownSessionCount >= legacyLimits.maxSessionsPerCaller) {
          res.setHeader('Retry-After', '1')
          res.status(429).json({
            jsonrpc: '2.0',
            error: {
              code: -32000,
              message: st(requestLang, 'mcp.session.callerLimit'),
              data: {
                code: 'SESSION_LIMIT',
                limitSessionsPerCaller: legacyLimits.maxSessionsPerCaller,
                retryable: true,
                recovery: 'close_session',
              },
            },
            id: null,
          })
          return
        }
        while (legacySessions.size >= legacyLimits.maxSessions) {
          // Prefer the caller's own oldest session; if the table is full of
          // other callers' sessions, refuse instead of evicting them.
          if (oldestOwnSessionId !== undefined) {
            closeLegacySession(oldestOwnSessionId)
            oldestOwnSessionId = undefined
            continue
          }
          res.setHeader('Retry-After', '1')
          res.status(429).json({
            jsonrpc: '2.0',
            error: {
              code: -32000,
              message: st(requestLang, 'mcp.session.serverLimit'),
              data: {
                code: 'SESSION_LIMIT',
                limitSessions: legacyLimits.maxSessions,
                retryable: true,
                recovery: 'wait',
              },
            },
            id: null,
          })
          return
        }
        const server = buildServer()
        const eventView = legacyEventBuffer.view(newLegacySessionId, ownerKey)
        const transport = new WebStandardStreamableHTTPServerTransport({
          sessionIdGenerator: () => newLegacySessionId,
          onsessionclosed: (closedId) => closeLegacySession(closedId),
          eventStore: eventView,
          keepAliveMs: 15_000,
        })
        const sessionRecord: LegacyMcpSession = {
          id: newLegacySessionId,
          ownerKey,
          profileId: enforcedProfile.profileId,
          agent: agentLabel,
          clampedByToken: enforcedProfile.clampedByToken,
          registeredToolsCount,
          estimatedSchemaTokens: registeredToolsCount * ESTIMATED_TOKENS_PER_TOOL_SCHEMA,
          transport,
          server: server as unknown as LegacyMcpSession['server'],
          subscribedResourceUris: new Set<string>(),
          sendResourceUpdated: async (uri: string) => {
            const raw = (server as unknown as { server?: { sendResourceUpdated?: (params: { uri: string }) => Promise<void> } }).server
            if (raw?.sendResourceUpdated) await raw.sendResourceUpdated({ uri })
          },
          sendResourceListChanged: async () => {
            const raw = (server as unknown as { server?: { sendResourceListChanged?: () => Promise<void> } }).server
            if (raw?.sendResourceListChanged) await raw.sendResourceListChanged()
          },
          sendToolListChanged: async () => {
            const raw = (server as unknown as { server?: { sendToolListChanged?: () => Promise<void> } }).server
            if (raw?.sendToolListChanged) await raw.sendToolListChanged()
          },
          ...(ensureLegacyTools ? { ensureTools: ensureLegacyTools } : {}),
          eventView,
          createdAt: Date.now(),
          lastSeenAt: Date.now(),
        }
        legacySessions.set(newLegacySessionId, sessionRecord)
        try {
          await server.connect(transport)
        } catch (error) {
          closeLegacySession(newLegacySessionId)
          throw error
        }
        const requestScoped = requestScopedBase()
        webRes = await mcpExchangeStorage.run(exchange, () =>
          runWithMcpRequestState(requestScoped, () =>
            transport.handleRequest(webReq, hasBody ? { parsedBody: req.body } : undefined),
          ),
        )
        if (webRes.status >= 400) {
          closeLegacySession(newLegacySessionId)
          persistentSession = false
          effectiveSession = null
        } else {
          sessionRecord.registeredToolsCount = registeredToolsCount
          sessionRecord.estimatedSchemaTokens = registeredToolsCount * ESTIMATED_TOKENS_PER_TOOL_SCHEMA
          sessionRecord.clampedByToken = enforcedProfile.clampedByToken
          effectiveSession = sessionRecord
          persistentSession = true
        }
      } else {
        const requestScoped = requestScopedBase()
        webRes = await mcpExchangeStorage.run(exchange, () =>
          runWithMcpRequestState(requestScoped, () =>
            mcpHandler!.fetch(webReq, hasBody ? { parsedBody: req.body } : undefined),
          ),
        )
      }
      const retryAfterSeconds = Math.max(
        exchange.rateLimitRetryAfterSec ?? 0,
        exchange.tokenBudgetRetryAfterSec ?? 0,
      )
      if (retryAfterSeconds > 0) {
        res.setHeader('Retry-After', String(retryAfterSeconds))
      }
      res.status(
        exchange.scopeChallengeHeader ? 403 : retryAfterSeconds > 0 ? 429 : webRes.status,
      )
      webRes.headers.forEach((value, key) => {
        res.setHeader(key, value)
      })
      if (exchange.scopeChallengeHeader) {
        res.setHeader('WWW-Authenticate', exchange.scopeChallengeHeader)
      }
      const displayProfileId = effectiveSession ? effectiveSession.profileId : enforcedProfile.profileId
      const displayClamped = effectiveSession ? effectiveSession.clampedByToken : enforcedProfile.clampedByToken
      const displayToolCount = effectiveSession ? effectiveSession.registeredToolsCount : registeredToolsCount
      const estimatedTokens = displayToolCount * ESTIMATED_TOKENS_PER_TOOL_SCHEMA
      res.setHeader('X-MCP-Session-Id', sessionId)
      res.setHeader('X-MCP-Profile', displayProfileId)
      res.setHeader('X-MCP-Tool-Count', String(displayToolCount))
      res.setHeader('X-MCP-Estimated-Schema-Tokens', String(estimatedTokens))
      if (displayClamped) {
        res.setHeader('X-MCP-Token-Policy-Clamped', 'true')
      }
      if (rawSession && !sanitizedSession) {
        res.setHeader('X-MCP-Session-Warning', 'invalid-session-id-replaced')
      }
      // Three tools exist to deliver a freshly minted secret. Their `token` field
      // is the answer, so it survives redaction; every other value is redacted.
      const requestedToolName =
        req.body && typeof req.body === 'object'
          ? (req.body as { method?: unknown; params?: { name?: unknown } }).params?.name
          : undefined
      const requestedMethod =
        typeof req.body === 'object' && req.body !== null && typeof (req.body as { method?: unknown }).method === 'string'
          ? String((req.body as { method?: unknown }).method)
          : ''
      const freshSecretCall =
        ['token_create', 'agent_create', 'agent_rotate_token'].includes(String(requestedToolName ?? '')) ||
        requestedMethod === 'events/subscribe'
      const redactChunk = (chunk: string): string =>
        freshSecretCall ? redactTextKeepingFreshToken(chunk) : redactText(chunk)
      // R303 (T83): an SDK 2026-07-28 header/body mismatch error echoes the
      // supplied argument value (for example tool="secret"). Keep the field
      // name and the rule, replace every submitted value with [redacted].
      const sanitizeErrorEcho = (chunk: string): string => {
        if (!chunk.includes('-32020') || !chunk.includes('"mismatch"')) return chunk
        try {
          const parsed = JSON.parse(chunk) as {
            error?: { code?: unknown; message?: unknown; data?: { mismatch?: { header?: unknown; body?: unknown } } }
          }
          const error = parsed.error
          const mismatch = error?.data?.mismatch
          if (!error || error.code !== -32020 || !mismatch || typeof mismatch.body !== 'string') return chunk
          const originalBody = mismatch.body
          const safeBody = originalBody
            .replace(/decodes to "(?:\\.|[^"\\])*"/g, 'decodes to "[redacted]"')
            .replace(/=("(?:\\.|[^"\\])*"|[^\s]+)/g, '=[redacted]')
          if (typeof error.message === 'string') {
            error.message = error.message.split(originalBody).join(safeBody)
          }
          mismatch.body = safeBody
          return JSON.stringify(parsed)
        } catch {
          return chunk
        }
      }
      // Record live external MCP session telemetry before headers go out: an
      // SSE response flushes its headers before the body is complete, and a
      // caller that queries /api/mcp/sessions after the status line must see
      // this request already.
      const rpcBody = req.body && typeof req.body === 'object' ? (req.body as { method?: unknown; params?: { name?: unknown } }) : null
      const rpcMethod = typeof rpcBody?.method === 'string' ? rpcBody.method.slice(0, 64) : req.method
      const rpcTool = rpcMethod === 'tools/call' && typeof rpcBody?.params?.name === 'string' ? rpcBody.params.name.slice(0, 80) : null
      const nowIso = new Date().toISOString()
      const responseHadError = webRes.status >= 400

      let sessionEntry: ExternalMcpSessionSummary
      const existing = externalMcpSessions.get(sessionId)
      if (existing) {
        existing.agent = agentLabel
        existing.tokenId = caller.tokenId ?? existing.tokenId
        existing.tokenLabel = caller.label
        existing.profileId = displayProfileId
        existing.clampedByToken = existing.clampedByToken || displayClamped
        existing.toolCount = displayToolCount
        existing.estimatedSchemaTokens = estimatedTokens
        existing.requestCount += 1
        if (rpcMethod === 'tools/call') existing.toolCallCount += 1
        if (responseHadError) existing.errorCount += 1
        if (exchange.approvalTriggered) existing.approvalWaitCount += 1
        existing.lastMethod = rpcMethod
        if (rpcTool) existing.lastTool = rpcTool
        existing.lastSeenAt = nowIso
        externalMcpSessions.delete(sessionId)
        externalMcpSessions.set(sessionId, existing)
        sessionEntry = existing
      } else {
        const maxSessions = Math.max(1, stores.config.externalMcpSessionsMax)
        if (externalMcpSessions.size >= maxSessions) {
          const oldestKey = externalMcpSessions.keys().next().value
          if (oldestKey) externalMcpSessions.delete(oldestKey)
        }
        const created: ExternalMcpSessionSummary = {
          sessionId,
          agent: agentLabel,
          tokenId: caller.tokenId ?? null,
          tokenLabel: caller.label,
          profileId: displayProfileId,
          clampedByToken: displayClamped,
          toolCount: displayToolCount,
          estimatedSchemaTokens: estimatedTokens,
          requestCount: 1,
          toolCallCount: rpcMethod === 'tools/call' ? 1 : 0,
          errorCount: responseHadError ? 1 : 0,
          approvalWaitCount: exchange.approvalTriggered ? 1 : 0,
          lastMethod: rpcMethod,
          lastTool: rpcTool,
          firstSeenAt: nowIso,
          lastSeenAt: nowIso,
        }
        externalMcpSessions.set(sessionId, created)
        sessionEntry = created
      }
      if (rpcMethod === 'tools/call') {
        hub.publish('mcp_session_activity', {
          sessionId,
          agent: agentLabel,
          profileId: displayProfileId,
          tool: rpcTool,
          clampedByToken: displayClamped,
        })
      }

      let redactedResponse = ''
      const isEventStream = (webRes.headers.get('content-type') ?? '').includes('text/event-stream') && webRes.body !== null
      if (isEventStream && webRes.body) {
        // Forward SSE events one complete line at a time. The old full-body
        // read held every event until the end and ignored a client disconnect,
        // so progress events were not live and closing the stream could not
        // cancel the request (spec: 2026-07-28 Cancellation).
        const reader = webRes.body.getReader()
        const decoder = new TextDecoder()
        let pending = ''
        const writeLine = (line: string) => {
          if (effectiveSession) {
            const trimmed = line.trim()
            if (trimmed.startsWith('data:')) {
              const data = trimmed.slice(5).trim()
              if (data) {
                try {
                  const message = JSON.parse(data) as { id?: unknown; result?: unknown; error?: unknown }
                  if (
                    (typeof message.id === 'string' || typeof message.id === 'number') &&
                    ('result' in message || 'error' in message)
                  ) {
                    legacyInFlight.delete(legacyInFlightKey(effectiveSession.id, message.id))
                  }
                } catch {
                  // not a JSON-RPC event, nothing to clean up
                }
              }
            }
          }
          const safe = redactChunk(line)
          redactedResponse += safe
          if (!res.writableEnded && !res.destroyed) res.write(safe)
        }
        res.flushHeaders()
        for (;;) {
          if (abortCtrl.signal.aborted) {
            await reader.cancel().catch(() => undefined)
            break
          }
          const { done, value } = await reader.read()
          if (done) break
          pending += decoder.decode(value, { stream: true })
          let newline = pending.indexOf('\n')
          while (newline >= 0) {
            writeLine(pending.slice(0, newline + 1))
            pending = pending.slice(newline + 1)
            newline = pending.indexOf('\n')
          }
        }
        pending += decoder.decode()
        if (pending) writeLine(pending)
      } else {
        const text = await webRes.text()
        redactedResponse = sanitizeErrorEcho(redactChunk(text))
      }
      if (
        !responseHadError &&
        (redactedResponse.includes('"isError":true') || redactedResponse.includes('"isError": true'))
      ) {
        sessionEntry.errorCount += 1
      }

      cleanupLegacyInFlight()
      if (isEventStream) {
        if (!res.writableEnded) res.end()
      } else {
        res.send(redactedResponse)
      }
      if (!persistentSession) {
        await (lastServer as { close: () => Promise<void> } | null)?.close().catch(() => undefined)
      }
    } catch (error) {
      cleanupLegacyInFlight()
      if (res.headersSent) {
        if (!res.writableEnded) res.end()
        return
      }
      const correlationId = newCorrelationId()
      await logServerWarning(`[mcp] unexpected error correlationId=${correlationId}`, error)
      res.status(500).json(internalErrorResponse(correlationId, null))
    }
  })

  app.get('/api/mcp/sessions', requireScope('traces:read'), requireAdminScope, (_req, res) => {
    pruneLegacySessions()
    const now = Date.now()
    const sessions = [...externalMcpSessions.values()].sort(
      (a, b) => Date.parse(b.lastSeenAt) - Date.parse(a.lastSeenAt),
    )
    const activeLast5m = sessions.filter((s) => now - Date.parse(s.lastSeenAt) <= 5 * 60_000).length
    sendRedactedJson(res, 200, {
      sessions,
      summary: {
        totalSessions: sessions.length,
        activeLast5m,
        totalRequests: sessions.reduce((sum, s) => sum + s.requestCount, 0),
        totalToolCalls: sessions.reduce((sum, s) => sum + s.toolCallCount, 0),
        totalErrors: sessions.reduce((sum, s) => sum + s.errorCount, 0),
        totalApprovalWaits: sessions.reduce((sum, s) => sum + s.approvalWaitCount, 0),
        clampedSessions: sessions.filter((s) => s.clampedByToken).length,
        legacyTransport: {
          sessions: legacySessions.size,
          maxSessions: legacyLimits.maxSessions,
          maxSessionsPerCaller: legacyLimits.maxSessionsPerCaller,
          inFlight: legacyInFlight.size,
          maxInFlight: legacyLimits.maxInFlight,
          maxInFlightPerCaller: legacyLimits.maxInFlightPerCaller,
          ...legacyEventBuffer.stats(),
        },
      },
    })
  })

  // Roadmap P5: the durable task queue. The panel reads the same records the
  // MCP client polls, and cancel uses the same store call as `tasks/cancel`.
  // The records ride on `GET /api/tasks` next to the workspace board fields, so
  // the existing board keeps its shape and one request feeds both panels.
  app.post('/api/tasks/:taskId/cancel', requireScope('traces:write'), async (req, res) => {
    try {
      const lang = resolveServerLang(req.query.lang, req.header('accept-language'))
      const caller = (req as Request & { caller: AuthenticatedCaller }).caller
      const current = await stores.taskJobs.get(req.params.taskId)
      if (!current) {
        res.status(404).json({ error: localizeServerText('Task not found.', lang) })
        return
      }
      // Operator/admin sessions cancel any task; a token may stop only its own.
      // A task without a token owner belongs to the operator only.
      if (caller.role !== 'admin' && (caller.tokenId ?? null) !== null) {
        if (current.tokenId === null || current.tokenId !== caller.tokenId) {
          res.status(404).json({ error: localizeServerText('Task not found.', lang) })
          return
        }
      }
      const record = await stores.taskJobs.cancel(req.params.taskId)
      if (!record) {
        res.status(404).json({ error: localizeServerText('Task not found.', lang) })
        return
      }
      if (record.expired) {
        res.status(410).json({ error: localizeServerText('Task has expired.', lang) })
        return
      }
      sendRedactedJson(res, 200, {
        task: {
          taskId: record.taskId,
          tool: record.tool,
          status: record.status,
          statusMessage: record.statusMessage,
          lastUpdatedAt: record.lastUpdatedAt,
          finishedAt: record.finishedAt,
        },
      })
    } catch (error) {
      res.status(500).json({ error: describeError(error) })
    }
  })

  app.get('/api/mcp/profiles', requireScope('traces:read'), requireAdminScope, async (req, res) => {
    try {
      const stdioEntryPath = stdioEntry()
      const publicBaseUrl = requestBaseUrl(req)
      const mcpHttpBaseUrl = `${publicBaseUrl.replace(/\/+$/, '')}/mcp`

      const extraBridgeToolCount = stores.bridge
        .listCached()
        .filter((srv) => srv.enabled && srv.exposeNativeTools && srv.pinStatus !== 'drift_detected')
        .reduce((sum, srv) => sum + srv.tools.length, 0)

      const profiles = MCP_CLIENT_PROFILES.map((profile) => {
        const resolved = resolveMcpProfileSelection({
          profile: profile.id,
          extraBridgeToolCount,
        })
        const query = profile.id === 'full' ? '' : `?profile=${encodeURIComponent(profile.id)}`
        return {
          ...profile,
          toolCount: resolved.toolCount,
          estimatedSchemaTokensPerTurn: resolved.estimatedSchemaTokensPerTurn,
          cursorCompatible: resolved.cursorCompatible,
          includesNativeBridgeTools: profile.groups.includes('mcp_bridge') ? extraBridgeToolCount : 0,
          httpUrl: `${mcpHttpBaseUrl}${query}`,
          stdioSnippet: renderHostConfig('json', stdioEntryPath, { profile: profile.id }),
        }
      })

      sendRedactedJson(res, 200, {
        profiles,
        toolGroups: TOOL_GROUPS.map((g) => ({
          group: g.group,
          count: g.tools.length,
          tools: g.tools,
        })),
        protocol: {
          modern: MCP_PROTOCOL_ERAS.modern,
          legacy: [...MCP_PROTOCOL_ERAS.legacy],
          discoverMethod: 'server/discover',
        },
        // Roadmap P2: every list is sorted, pageable and cacheable. The operator
        // sees the same values the server puts on the wire, so a cache question
        // is answered from here instead of from a packet capture.
        listOrder: {
          sort: 'name, then uri (UTF-16 code units, never the locale)',
          pageSize: LIST_PAGE_SIZE,
          cursor: 'base64url of the last item [name, uri]: names the last item, never an index',
        },
        listCache: Object.entries(LIST_CACHE_HINTS).map(([method, hint]) => ({
          method,
          ttlMs: hint.ttlMs,
          cacheScope: hint.cacheScope,
        })),
        extraBridgeToolCount,
        cursorToolLimit: CURSOR_TOOL_LIMIT,
        estimatedTokensPerToolSchema: ESTIMATED_TOKENS_PER_TOOL_SCHEMA,
        mcpHttpBaseUrl,
        stdioEntryPath,
      })
    } catch (error) {
      sendRedactedJson(res, 500, { error: describeError(error) })
    }
  })

  // R461: profile tool cost from the measured tools/list report. The current
  // profile is the MCP profile bound to the caller's token or agent, if any.
  app.get('/api/health-cost/profiles', requireScope('traces:read'), async (req, res) => {
    try {
      const caller = (req as Request & { caller?: AuthenticatedCaller }).caller
      let currentProfile: string | null = caller?.mcpProfile ?? null
      if (!currentProfile && caller?.tokenId) {
        try {
          const record = (await stores.tokens.list()).find((token) => token.id === caller.tokenId)
          currentProfile = record?.mcpProfile ?? null
        } catch {
          currentProfile = null
        }
      }
      sendRedactedJson(res, 200, {
        ...readProfileTokenCostArtifact(),
        currentProfile,
      })
    } catch (error) {
      sendRedactedJson(res, 500, { error: describeError(error) })
    }
  })

  // R461: latest code_health counts for the four actions. Same analyzer and
  // changedSince resolution as the code_health tool; no new MCP tool, no trace
  // rows for the dashboard read.
  app.get('/api/health-cost/code', requireScope('traces:read'), async (req, res) => {
    const rawRef = typeof req.query.changedSince === 'string' ? req.query.changedSince.trim() : ''
    const changedSince = rawRef || null
    const generatedAt = new Date().toISOString()
    try {
      let commit: { hash: string; shortHash: string; date: string; subject: string } | null = null
      let commitReason: 'not-a-git-repo' | 'no-commits' | 'git-failed' | null = null
      try {
        const log = await stores.git.log(1)
        const top = log.commits[0]
        if (!log.isRepo) commitReason = 'not-a-git-repo'
        else if (!top) commitReason = 'no-commits'
        else commit = { hash: top.hash, shortHash: top.shortHash, date: top.date, subject: top.subject }
      } catch {
        commitReason = 'git-failed'
      }

      const unavailable = (reason: string) => {
        sendRedactedJson(res, 200, {
          available: false,
          reason,
          commit,
          commitReason,
          generatedAt,
          changedSince,
          filesScanned: null,
          changedFilesCount: null,
          complexityThreshold: null,
          actions: unavailableCodeHealthActions(),
          truncated: false,
          warnings: [],
        })
      }

      if (changedSince && !isValidChangedSinceRef(changedSince)) {
        unavailable('invalid-changed-since')
        return
      }

      let changedFiles: Set<string> | null = null
      if (changedSince) {
        try {
          changedFiles = await changedFilesForHealthRef(stores.git, changedSince)
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error)
          const isRepo = await stores.git.isRepo().catch(() => false)
          unavailable(message.includes('NOT_A_GIT_REPO') || !isRepo ? 'not-a-git-repo' : 'changed-since-failed')
          return
        }
      }

      const settled = await Promise.allSettled(
        CODE_HEALTH_ACTIONS.map((action) =>
          analyzeCodeHealth(stores.config.workspaceDir, {
            action,
            changedFiles,
            maxFindings: CODE_HEALTH_MAX_FINDINGS,
          }),
        ),
      )

      const actions: Record<string, { count: number | null; truncated: boolean; available: boolean }> = {}
      const warnings: string[] = []
      let filesScanned: number | null = null
      let changedFilesCount: number | null = null
      let complexityThreshold: number | null = null
      let truncated = false
      let completed = 0
      settled.forEach((result, index) => {
        const action = CODE_HEALTH_ACTIONS[index]!
        if (result.status !== 'fulfilled' || !result.value || !Array.isArray(result.value.findings)) {
          actions[action] = { count: null, truncated: false, available: false }
          return
        }
        const data = result.value
        completed += 1
        actions[action] = {
          count: data.findings.length,
          truncated: data.truncated,
          available: true,
        }
        if (filesScanned === null) filesScanned = data.filesScanned
        if (changedSince && changedFilesCount === null) changedFilesCount = changedFiles?.size ?? 0
        if (action === 'complexity') complexityThreshold = data.complexityThreshold ?? null
        if (data.truncated) truncated = true
        for (const warning of data.warnings) {
          const text = typeof warning === 'string' ? warning : String(warning)
          if (text && !warnings.includes(text)) warnings.push(text)
        }
      })

      if (completed === 0) {
        unavailable('scan-failed')
        return
      }

      sendRedactedJson(res, 200, {
        available: true,
        reason: null,
        commit,
        commitReason,
        generatedAt,
        changedSince,
        filesScanned,
        changedFilesCount,
        complexityThreshold,
        actions,
        truncated,
        warnings,
      })
    } catch (error) {
      sendRedactedJson(res, 500, { error: describeError(error) })
    }
  })

  // --- Overview & Diagnostics ---
  app.get('/api/overview', requireScope('traces:read'), async (req, res) => {
    res.locals.dashboardTiming = observeDashboardRead(res, '/api/overview', { started: res.locals.requestStarted })
    try {
      const caller = (req as Request & { caller: AuthenticatedCaller }).caller
      // R198: operator data in the overview requires the admin scope, not only
      // the admin role; a role-admin token with just traces:read gets its own view.
      const baseAccess = ownerAccessFor(req)
      const operator = baseAccess.operator && hasScope(caller, 'admin')
      const access = operator
        ? baseAccess
        : { ownerId: caller.tokenId ?? `tok_${bearerHash(req)}`, operator: false }
      const [
        memoryCount,
        skills,
        operatorTasks,
        traceOverview,
        handovers,
        runOverview,
        allPendingApprovals,
        allReflections,
        evalSuites,
        evalResults,
        graphEdges,
        dockerAvailable,
        sources,
        tokens,
        inferenceState,
      ] = await Promise.all([
        stores.memory.count(),
        stores.skills.overview(),
        operator ? stores.tasks.overview() : null,
        stores.traces.overview(access),
        stores.handovers.overview(),
        stores.runs.overview(access),
        stores.policies.listApprovals({ status: 'pending' }),
        stores.reflections.list(),
        operator ? stores.evals.listSuites() : [],
        operator ? stores.evals.listResults({ limit: 30 }) : [],
        stores.graph.listEdges(),
        stores.apps.dashboardAvailability(),
        operator ? stores.sources.list() : [],
        operator ? stores.tokens.list() : [],
        operator ? stores.inference.listForAdmin() : null,
      ])
      const ownSessionIds = access.operator
        ? null
        : new Set<string>([
            ...(caller.defaultSessionId ? [caller.defaultSessionId] : []),
            ...runOverview.sessionIds,
            ...traceOverview.sessionIds,
          ])
      const pendingApprovals = ownSessionIds
        ? allPendingApprovals.filter((a) => ownSessionIds.has(a.sessionId))
        : allPendingApprovals
      const reflections = ownSessionIds
        ? allReflections.filter((r) => ownSessionIds.has(r.sessionId))
        : allReflections
      // R198: a non-operator sees only sessions, tasks and handovers tied to
      // its own session ids; operator-wide counts (secrets, tokens, sources,
      // evals, handovers) are hidden, not just filtered.
      const handoverCount = ownSessionIds
        ? handovers.sessionIds.filter(id => ownSessionIds.has(id)).length
        : handovers.sessionIds.length
      const { counts: visibleTaskCounts, openTasks } = operatorTasks ?? await stores.tasks.overview(ownSessionIds)

      const defaultProvider = inferenceState
        ? (inferenceState.providers.find((p) => p.id === inferenceState.defaultProviderId) ??
          inferenceState.providers[0] ??
          null)
        : null

      const stdioEntryPath = stdioEntry()
      const publicBaseUrl = requestBaseUrl(req)

      const overviewBody = {
        caller,
        geminiConfigured: operator ? isGeminiConfigured() : false,
        aiConfigured: inferenceState?.anyConfigured ?? false,
        activeInferenceProvider:
          operator && defaultProvider
            ? {
                id: defaultProvider.id,
                name: defaultProvider.name,
                apiFormat: defaultProvider.apiFormat,
                defaultModel: defaultProvider.defaultModel,
                configured: defaultProvider.configured,
              }
            : null,
        toolGroups: TOOL_GROUPS,
        // Some tools (agent_inbox, agent_command_ack, agent_command_result) sit
        // in two groups on purpose, so the total is the unique registry count
        // (382), the same number the catalog and the MCP apps summary show.
        totalTools: new Set(TOOL_GROUPS.flatMap((g) => g.tools)).size,
        endpoints: {
          mcpHttpUrl: `${publicBaseUrl.replace(/\/+$/, '')}/mcp`,
          stdioSnippet: operator ? renderHostConfig('json', stdioEntryPath) : '',
        },
        counts: {
          memories: memoryCount,
          skills: skills.length,
          tasks: visibleTaskCounts,
          traces: traceOverview.summary,
          handovers: handoverCount,
          runs: runOverview.total,
          activeRuns: runOverview.active,
          pendingApprovals: pendingApprovals.length,
          reflections: reflections.length,
          evalSuites: operator ? evalSuites.length : 0,
          evalPassRate:
            operator && evalResults.length > 0
              ? Math.round((evalResults.filter((r) => r.passed).length / evalResults.length) * 100)
              : null,
          graphEdges: graphEdges.length,
          sources: operator ? sources.length : 0,
          secrets: inferenceState?.availableSecrets.length ?? 0,
          tokens: operator ? tokens.filter((t) => t.active).length : 0,
          dockerAvailable,
        },
        recentRuns: runOverview.recent,
        pendingApprovals: pendingApprovals.slice(0, 6),
        openTasks,
        recentReflections: reflections.slice(0, 4),
      }
      // Sample rows written by the bootstrap seed carry the `_seed_` marker, so the
      // page can label them as demo content instead of showing them as history.
      sendRedactedJson(res, 200, { ...overviewBody, demo: hasSeedRows(overviewBody) })
    } catch (error) {
      sendRedactedJson(res, 500, { error: describeError(error) })
    }
  })

  app.get('/api/toolchain', requireScope('traces:read'), async (_req, res) => {
    try {
      const [toolchain, docker] = await Promise.all([
        checkToolchain({
          browserCommand: stores.config.browserBin,
          browserTimeoutMs: 10_000,
          required: stores.config.requiredTools,
        }),
        engineInfo(stores.config.dockerBin, 8_000),
      ])
      sendRedactedJson(res, 200, { toolchain, docker })
    } catch (error) {
      sendRedactedJson(res, 500, { error: describeError(error) })
    }
  })

  // --- Dojo & Agent Runs + Direct MCP Tool Tester ---
  app.get('/api/runs', requireScope('traces:read'), async (req, res) => {
    const history = await stores.runs.list(60, ownerAccessFor(req), 'history')
    const runs = history.map(run => isLegacySwarmSimulation(run) ? { ...run, metricSource: 'simulation' } : run)
    sendRedactedJson(res, 200, { runs })
  })

  app.get('/api/runs/:id', requireScope('traces:read'), async (req, res) => {
    const access = ownerAccessFor(req)
    const run = await stores.runs.get(req.params.id!, access)
    if (!run) {
      sendRedactedJson(res, 404, { error: `Nie znaleziono procesu ${req.params.id}.` })
      return
    }
    const [traces, approvals, allSnapshots, reflections, allEvalResults, artifacts] = await Promise.all([
      stores.traces.read({ sessionId: run.sessionId, limit: 200, access }),
      stores.policies.listApprovals({ sessionId: run.sessionId }),
      stores.snapshots.list(80),
      stores.reflections.list(run.sessionId),
      stores.evals.listResults({ limit: 120 }),
      stores.artifacts.list({ sessionId: run.sessionId, limit: 50, access: artifactAccessFor(req) }),
    ])
    const snapshots = allSnapshots.filter((s) => s.runId === run.id || s.sessionId === run.sessionId)
    const evalRuns = allEvalResults.filter((er) => er.runId === run.id || er.sessionId === run.sessionId)
    sendRedactedJson(res, 200, {
      run: isLegacySwarmSimulation(run) ? { ...run, metricSource: 'simulation' } : run,
      traces, approvals, snapshots, reflections, evalRuns, artifacts,
    })
  })

  app.post('/api/runs', requireScope('admin'), requireOperatorRole, async (req, res) => {
    const schema = z.object({
      accountingAgentId: z.string().regex(AGENT_ID_PATTERNS.agent).optional(),
      idempotencyKey: z.string().max(120).optional(),
      title: z.string().min(2).max(160),
      prompt: z.string().min(4).max(12_000),
      autoSelectSkill: z.boolean().optional(),
      skillSlug: z.string().max(120).nullable().optional(),
      skillVersion: z.string().max(20).nullable().optional(),
      personaSlug: z.string().max(120).nullable().optional(),
      providerId: z.string().max(80).nullable().optional(),
      model: z.string().max(160).nullable().optional(),
      allowedToolGroups: z.array(z.string().max(40)).max(32).optional(),
      maxSteps: z.number().int().min(1).max(20).optional(),
      maxDurationMs: z.number().int().min(5_000).max(240_000).optional(),
      maxTokenBudget: z.number().int().min(500).max(150_000).optional(),
      replayForkId: z.string().max(80).optional(),
    })
    const parsed = schema.safeParse(req.body)
    if (!parsed.success) {
      sendRedactedJson(res, 400, { error: parsed.error.issues[0]?.message ?? 'Nieprawidłowe parametry zadania.' })
      return
    }
    try {
      const { replayForkId, autoSelectSkill, ...runPayload } = parsed.data
      const automatic = autoSelectSkill && !runPayload.skillSlug && !runPayload.skillVersion
      if (automatic) {
        const hit = await resolvePromptSkill(stores, runPayload)
        if (hit) {
          runPayload.skillSlug = hit.slug
          runPayload.skillVersion = hit.version
        }
      }
      const caller = (req as Request & { caller: AuthenticatedCaller }).caller
      const result = await runner.startRun({
        ...runPayload,
        autoSelectedSkill: Boolean(automatic && runPayload.skillSlug),
        tokenId: caller.tokenId ?? null,
        lang: resolveServerLang(req.query.lang, req.header('accept-language')),
      })
      if (replayForkId && result.run?.id) {
        await dojoReplayStore.attachLiveRun(replayForkId, result.run.id)
        hub.publish('replay_updated', { forkId: replayForkId, liveDojoRunId: result.run.id })
      }
      sendRedactedJson(res, result.created ? 201 : 200, result)
    } catch (error) {
      if (error instanceof RunAdmissionError) {
        const status = { AGENT_NOT_FOUND: 404, AGENT_DISABLED: 403, AGENT_LIMIT_EXCEEDED: 429, AGENT_USAGE_UNAVAILABLE: 503 }
        sendRedactedJson(res, status[error.code], { error: error.code, code: error.code, resetsAt: error.resetsAt })
        return
      }
      sendRedactedJson(res, 500, { error: describeError(error) })
    }
  })

  app.post('/api/runs/:id/cancel', requireScope('admin'), requireOperatorRole, async (req, res) => {
    try {
      const updated = await runner.requestCancel(req.params.id!)
      sendRedactedJson(res, 200, { run: updated })
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  // --- Batch Runner (Parallel DAG Agent Workflows in Dojo) & Global Resource Governor ---
  app.get('/api/batches', requireScope('traces:read'), requireOperatorRole, async (req, res) => {
    const limitRaw = Number.parseInt(String(req.query.limit ?? '40'), 10)
    const limit = Number.isFinite(limitRaw) ? Math.max(1, Math.min(limitRaw, 100)) : 40
    const batches = await batchRunner.list(limit)
    sendRedactedJson(res, 200, { batches })
  })

  app.get('/api/batches/resource-governor', requireScope('traces:read'), requireOperatorRole, async (_req, res) => {
    try {
      const telemetry = await stores.resourceGovernor.evaluate(
        stores.runs,
        stores.traces,
        batchRunner.getActiveBatchesCount(),
      )
      sendRedactedJson(res, 200, { governor: telemetry })
    } catch (error) {
      sendRedactedJson(res, 500, { error: describeError(error) })
    }
  })

  app.patch('/api/batches/resource-governor/config', requireScope('admin'), requireOperatorRole, async (req, res) => {
    const schema = z.object({
      autoThrottleEnabled: z.boolean().optional(),
      autoScaleConcurrencyEnabled: z.boolean().optional(),
      priorityBalancingEnabled: z.boolean().optional(),
      minConcurrencyFloor: z.number().int().min(1).max(6).optional(),
      maxConcurrencyCeiling: z.number().int().min(1).max(6).optional(),
      criticalReservedSlots: z.number().int().min(1).max(6).optional(),
      manualOverrideLimit: z.number().int().min(1).max(6).nullable().optional(),
      targetP95LatencyMs: z.number().int().min(200).max(30_000).optional(),
      minTargetSuccessRatePct: z.number().int().min(10).max(99).optional(),
      maxAcceptableErrorRatePct: z.number().int().min(2).max(90).optional(),
      cpuLoadThresholdPct: z.number().int().min(20).max(98).optional(),
      memoryThresholdPct: z.number().int().min(30).max(98).optional(),
      minAvailableMemoryMb: z.number().int().min(64).max(4096).optional(),
      maxParallelTokenBudget: z.number().int().min(10_000).max(1_000_000).optional(),
    })
    const parsed = schema.safeParse(req.body)
    if (!parsed.success) {
      sendRedactedJson(res, 400, { error: parsed.error.issues[0]?.message ?? 'Nieprawidłowa konfiguracja Resource Governor.' })
      return
    }
    try {
      await stores.resourceGovernor.updateConfig(parsed.data)
      await runner.drainPendingQueue()
      const telemetry = await stores.resourceGovernor.evaluate(
        stores.runs,
        stores.traces,
        batchRunner.getActiveBatchesCount(),
      )
      hub.publish('batch_updated', { action: 'governor_updated', effectiveLimit: telemetry.effectiveConcurrencyLimit })
      sendRedactedJson(res, 200, { governor: telemetry, runnerConcurrency: runner.getConcurrencyStatus() })
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.get('/api/dojo/auto-scale', requireScope('traces:read'), requireOperatorRole, async (_req, res) => {
    try {
      const telemetry = await stores.resourceGovernor.evaluate(
        stores.runs,
        stores.traces,
        batchRunner.getActiveBatchesCount(),
      )
      sendRedactedJson(res, 200, {
        governor: telemetry,
        runnerConcurrency: runner.getConcurrencyStatus(),
      })
    } catch (error) {
      sendRedactedJson(res, 500, { error: describeError(error) })
    }
  })

  app.patch('/api/dojo/auto-scale', requireScope('admin'), requireOperatorRole, async (req, res) => {
    const schema = z.object({
      autoScaleConcurrencyEnabled: z.boolean().optional(),
      autoThrottleEnabled: z.boolean().optional(),
      minConcurrencyFloor: z.number().int().min(1).max(6).optional(),
      maxConcurrencyCeiling: z.number().int().min(1).max(6).optional(),
      manualOverrideLimit: z.number().int().min(1).max(6).nullable().optional(),
      memoryThresholdPct: z.number().int().min(30).max(98).optional(),
      cpuLoadThresholdPct: z.number().int().min(20).max(98).optional(),
      minAvailableMemoryMb: z.number().int().min(64).max(4096).optional(),
      maxParallelTokenBudget: z.number().int().min(10_000).max(1_000_000).optional(),
    })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, { error: parsed.error.issues[0]?.message ?? 'Nieprawidłowa konfiguracja Auto-Scale Concurrency.' })
      return
    }
    try {
      await stores.resourceGovernor.updateConfig(parsed.data)
      await runner.drainPendingQueue()
      const telemetry = await stores.resourceGovernor.evaluate(
        stores.runs,
        stores.traces,
        batchRunner.getActiveBatchesCount(),
      )
      hub.publish('batch_updated', { action: 'governor_updated', effectiveLimit: telemetry.effectiveConcurrencyLimit })
      sendRedactedJson(res, 200, {
        governor: telemetry,
        runnerConcurrency: runner.getConcurrencyStatus(),
      })
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.post('/api/dojo/auto-scale/simulate', requireScope('traces:read'), requireOperatorRole, async (req, res) => {
    const schema = z.object({
      cpuLoadPct: z.number().min(0).max(100).optional(),
      memoryUtilizationPct: z.number().min(0).max(100).optional(),
      memoryAvailableMb: z.number().min(16).max(65536).optional(),
      activeTokenBudgetCommitted: z.number().min(0).max(2_000_000).optional(),
      historicalP95LatencyMs: z.number().min(0).max(120_000).optional(),
      historicalSuccessRatePct: z.number().min(0).max(100).optional(),
    })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, { error: parsed.error.issues[0]?.message ?? 'Nieprawidłowe parametry symulacji Auto-Scale Concurrency.' })
      return
    }
    try {
      const telemetry = await stores.resourceGovernor.evaluate(
        stores.runs,
        stores.traces,
        batchRunner.getActiveBatchesCount(),
        parsed.data,
      )
      sendRedactedJson(res, 200, {
        governor: telemetry,
        runnerConcurrency: runner.getConcurrencyStatus(),
      })
    } catch (error) {
      sendRedactedJson(res, 500, { error: describeError(error) })
    }
  })

  app.post('/api/batches/load-balancer/evaluate', requireScope('traces:read'), requireOperatorRole, async (req, res) => {
    const schema = z.object({
      cpuLoadPct: z.number().min(0).max(100).optional(),
      memoryUtilizationPct: z.number().min(0).max(100).optional(),
      memoryAvailableMb: z.number().min(16).max(65536).optional(),
      activeTokenBudgetCommitted: z.number().min(0).max(2_000_000).optional(),
      historicalP95LatencyMs: z.number().min(0).max(120_000).optional(),
      historicalSuccessRatePct: z.number().min(0).max(100).optional(),
      batchConcurrency: z.number().int().min(1).max(6).optional().default(4),
      readyTasks: z
        .array(
          z.object({
            key: z.string().min(1).max(40),
            priority: z.enum(['critical', 'high', 'normal', 'low']).optional(),
            wave: z.number().int().min(0).max(24).optional(),
          }),
        )
        .max(24)
        .optional()
        .default([]),
      inFlightTasks: z
        .array(
          z.object({
            key: z.string().min(1).max(40),
            priority: z.enum(['critical', 'high', 'normal', 'low']).optional(),
          }),
        )
        .max(24)
        .optional()
        .default([]),
    })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, { error: parsed.error.issues[0]?.message ?? 'Nieprawidłowe parametry ewaluacji Load Balancera.' })
      return
    }
    try {
      const telemetry = await stores.resourceGovernor.evaluate(
        stores.runs,
        stores.traces,
        batchRunner.getActiveBatchesCount(),
        {
          cpuLoadPct: parsed.data.cpuLoadPct,
          memoryUtilizationPct: parsed.data.memoryUtilizationPct,
          memoryAvailableMb: parsed.data.memoryAvailableMb,
          activeTokenBudgetCommitted: parsed.data.activeTokenBudgetCommitted,
          historicalP95LatencyMs: parsed.data.historicalP95LatencyMs,
          historicalSuccessRatePct: parsed.data.historicalSuccessRatePct,
        },
      )
      const dispatchPlan = stores.resourceGovernor.planWaveDispatch(
        parsed.data.readyTasks,
        parsed.data.inFlightTasks,
        parsed.data.batchConcurrency,
        telemetry,
      )
      sendRedactedJson(res, 200, {
        governor: telemetry,
        dispatchPlan,
      })
    } catch (error) {
      sendRedactedJson(res, 500, { error: describeError(error) })
    }
  })

  app.get('/api/batches/:id', requireScope('traces:read'), requireOperatorRole, async (req, res) => {
    const detail = await batchRunner.get(req.params.id!)
    if (!detail) {
      sendRedactedJson(res, 404, { error: `Nie znaleziono batcha ${req.params.id}.` })
      return
    }
    sendRedactedJson(res, 200, detail)
  })

  app.post('/api/batches', requireScope('admin'), requireOperatorRole, async (req, res) => {
    const taskSchema = z.object({
      key: z.string().min(1).max(40),
      title: z.string().min(1).max(160),
      prompt: z.string().min(4).max(12_000),
      priority: z.enum(['critical', 'high', 'normal', 'low']).optional(),
      dependsOn: z.array(z.string().min(1).max(40)).max(24).optional(),
      skillSlug: z.string().max(120).nullable().optional(),
      skillVersion: z.string().max(20).nullable().optional(),
      providerId: z.string().max(80).nullable().optional(),
      model: z.string().max(160).nullable().optional(),
      allowedToolGroups: z.array(z.string().max(40)).max(32).optional(),
      maxSteps: z.number().int().min(1).max(20).optional(),
      maxDurationMs: z.number().int().min(5_000).max(240_000).optional(),
      maxTokenBudget: z.number().int().min(500).max(150_000).optional(),
    })
    const schema = z.object({
      name: z.string().min(2).max(140),
      description: z.string().max(500).optional(),
      concurrency: z.number().int().min(1).max(6).default(3),
      failurePolicy: z.enum(['skip_dependents', 'fail_fast']).default('skip_dependents'),
      passUpstreamContext: z.boolean().default(true),
      autoStart: z.boolean().default(true),
      tasks: z.array(taskSchema).min(1).max(24),
    })
    const parsed = schema.safeParse(req.body)
    if (!parsed.success) {
      sendRedactedJson(res, 400, { error: parsed.error.issues[0]?.message ?? 'Nieprawidłowa definicja batcha.' })
      return
    }
    try {
      const caller = (req as Request & { caller: AuthenticatedCaller }).caller
      const batch = await batchRunner.createBatch({
        ...parsed.data,
        createdBy: caller.label,
      })
      sendRedactedJson(res, 201, { batch })
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.post('/api/batches/:id/start', requireScope('admin'), requireOperatorRole, async (req, res) => {
    try {
      const batch = await batchRunner.startBatch(req.params.id!)
      sendRedactedJson(res, 200, { batch })
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.post('/api/batches/:id/cancel', requireScope('admin'), requireOperatorRole, async (req, res) => {
    try {
      const batch = await batchRunner.cancelBatch(req.params.id!)
      sendRedactedJson(res, 200, { batch })
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.post('/api/batches/:id/retry', requireScope('admin'), requireOperatorRole, async (req, res) => {
    try {
      const batch = await batchRunner.retryFailed(req.params.id!)
      sendRedactedJson(res, 200, { batch })
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.delete('/api/batches/:id', requireScope('admin'), requireOperatorRole, async (req, res) => {
    try {
      const deleted = await batchRunner.deleteBatch(req.params.id!)
      if (!deleted) {
        sendRedactedJson(res, 404, { error: 'Nie znaleziono batcha.' })
        return
      }
      sendRedactedJson(res, 200, { deleted: true })
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.post('/api/tools/invoke', requireScope('admin'), requireOperatorRole, async (req, res) => {
    const schema = z.object({
      tool: z.string().min(1).max(80),
      args: z.record(z.string(), z.unknown()).default({}),
      sessionId: z.string().max(120).optional(),
      bypassApprovalGate: z.boolean().default(false),
    })
    const parsed = schema.safeParse(req.body)
    if (!parsed.success) {
      sendRedactedJson(res, 400, { error: 'Nieprawidłowe wywołanie narzędzia.' })
      return
    }
    const caller = (req as Request & { caller: AuthenticatedCaller }).caller
    const sessionId = parsed.data.sessionId?.trim() || `op_${newSessionId()}`

    let client: Client | null = null
    let closeServer: (() => Promise<void>) | null = null
    try {
      const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair()
      const { server } = buildMcpServerInstance(stores, {
        sessionId,
        agent: caller.label,
        guardianOperator: caller.role === 'admin',
        mrtr: { profileId: 'console', tokenId: caller.tokenId ?? null },
        enforcePolicyGates: !parsed.data.bypassApprovalGate,
        onApprovalRequired: (approvalId, tool, reason) => {
          hub.publish('approval_updated', { approvalId, tool, status: 'pending', reason })
        },
      })
      await server.connect(serverTransport)
      closeServer = () => server.close()
      client = await createMcpClient({ name: 'operator-tool-bench', version: '0.2.0' })
      await client.connect(clientTransport)

      const started = Date.now()
      const result = await client.callTool({
        name: parsed.data.tool,
        arguments: parsed.data.args,
      })
      const text = Array.isArray(result.content)
        ? result.content.map((c) => (typeof c === 'object' && c && 'text' in c ? String(c.text) : '')).join('\n')
        : ''
      const durationMs = Date.now() - started
      await stores.traces.waitForPending()
      const latestTraces = await stores.traces.read({ sessionId, tool: parsed.data.tool, limit: 1, access: ownerAccessFor(req) })
      const traceId = latestTraces[0]?.id ?? null
      const approvalMatch = result.isError ? text.match(/APPROVAL_REQUIRED:([a-zA-Z0-9_-]+)/) : null
      const approvalRequiredId = approvalMatch?.[1] ?? null
      sendRedactedJson(res, 200, {
        tool: parsed.data.tool,
        sessionId,
        traceId,
        approvalRequiredId,
        isError: Boolean(result.isError),
        durationMs,
        output: text,
      })
    } catch (error) {
      sendConsoleMcpError(res, error, 500)
    } finally {
      await client?.close().catch(() => undefined)
      await closeServer?.().catch(() => undefined)
    }
  })

  const catalogDefinitions = createCatalogCache()
  app.get('/api/tools/catalog', requireScope('traces:read'), async (req, res) => {
    const cleanup: { client: Client | null; closeServer: (() => Promise<void>) | null } = {
      client: null,
      closeServer: null,
    }
    const lifetime = new AbortController()
    let timedOut = false
    const timeoutRaw = Number.parseInt(process.env.AGENT_ENV_CATALOG_TIMEOUT_MS ?? '', 10)
    const limitMs = Number.isFinite(timeoutRaw) && timeoutRaw >= 500 ? timeoutRaw : 15_000
    let timer: ReturnType<typeof setTimeout> | null = null
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        timedOut = true
        reject(new Error(`Katalog narzędzi nie odpowiedział w wyznaczonym czasie (${limitMs} ms).`))
      }, limitMs)
      timer.unref?.()
    })
    try {
      const payload = await Promise.race([
        timeout,
        (async () => {
          // Only the unfiltered internal registry is invariant across callers.
          // Keep mutable bridge schemas and macro definitions out of the cache.
          const dynamic = stores.patternAnalyzer.listCachedMacros().length > 0 ||
            stores.bridge.listCached().some(s => s.enabled && s.exposeNativeTools)
          const key = dynamic ? null : stores.mcpValueBooster.cachedHealedDocSignature()
          const definitions = catalogDefinitions(key, async () => {
            const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair()
            const { server } = buildMcpServerInstance(stores, { enforcePolicyGates: false, internalCatalog: true })
            cleanup.closeServer = () => server.close()
            await server.connect(serverTransport)
            lifetime.signal.throwIfAborted()
            const catalogClient = await createMcpClient({ name: 'catalog-reader', version: stores.config.version })
            lifetime.signal.throwIfAborted()
            cleanup.client = catalogClient
            await catalogClient.connect(clientTransport)
            const { tools } = await catalogClient.listTools()
            lifetime.signal.throwIfAborted()
            return tools
          }, lifetime.signal)
          // R180: load policy rules once and evaluate every tool with the pure
          // matcher. Calling evaluateToolCall 382 times re-read the same files
          // (policies and approvals) on every tool, which made the catalog a
          // slow disk-heavy request under the small production heap.
          const [tools, bridgeServers, scopedEvents, policyRules] = await Promise.all([
            definitions,
            stores.bridge.list(),
            stores.traces.read({ limit: 1000, access: ownerAccessFor(req) }),
            stores.policies.listRules(),
          ])
          const traceAnalysis = stores.traces.analyzeSnapshot(scopedEvents)
          const recentTraceEvents = scopedEvents.slice(0, 240)
          const statsByTool = new Map(traceAnalysis.tools.map((item) => [item.tool, item]))
          const recentTracesByTool = new Map<string, typeof recentTraceEvents>()
          for (const ev of recentTraceEvents) {
            if (!ev.tool) continue
            const bucket = recentTracesByTool.get(ev.tool) ?? []
            if (bucket.length < 5) {
              bucket.push(ev)
              recentTracesByTool.set(ev.tool, bucket)
            }
          }
          // Roadmap P8: a tool belongs to the first group that lists it.
          const toolGroupByName = new Map<string, string>()
          for (const entry of TOOL_GROUPS) {
            for (const toolName of entry.tools) if (!toolGroupByName.has(toolName)) toolGroupByName.set(toolName, entry.group)
          }
          const policyMap = new Map<string, { action: string; riskLevel: string }>()
          for (const t of tools) {
            const evalRes = stores.policies.evaluateRulesPure(policyRules, t.name, {})
            policyMap.set(t.name, { action: evalRes.action, riskLevel: evalRes.riskLevel })
          }
          // The console search shows which client profiles carry a tool, next to
          // its group, so the registry stays the one source of truth for both.
          const profileSelections = MCP_CLIENT_PROFILES.map((profile) => ({
            id: profile.id,
            resolved: resolveMcpProfileSelection({ profile: profile.id }),
          }))
          const profilesForTool = (name: string, group: string): string[] =>
            profileSelections
              .filter(({ resolved }) => {
                if (!resolved.isFiltered) return true
                const included = resolved.effectiveGroups.includes(group) || resolved.allowedExtraTools.includes(name)
                return included && !resolved.excludedTools.includes(name)
              })
              .map(({ id }) => id)
          return {
            groups: TOOL_GROUPS,
            bridgeNativeToolsCount: tools.filter((t) => t.name.startsWith('bridge_')).length,
            tools: tools.map((t) => {
              const toolStat = statsByTool.get(t.name)
              const healedDoc = stores.mcpValueBooster.getCachedHealedDocstring(t.name)
              const descText = t.description ?? ''
              const schemaText = t.inputSchema ? JSON.stringify(t.inputSchema) : '{}'
              const estimatedSchemaTokens = Math.max(24, Math.ceil((descText.length + schemaText.length) / 4))
              const group = toolGroupByName.get(t.name) ?? 'system'
              return {
                name: t.name,
                title: t.title ?? t.name,
                // Roadmap P8: the catalogue shows the group glyph and the title the
                // tool advertises, so the console reads the same fields a client does.
                icons: (t as { icons?: unknown }).icons ?? [],
                group,
                profiles: profilesForTool(t.name, group),
                description: descText,
                originalDescription: healedDoc?.originalDescription ?? null,
                isHealed: Boolean(healedDoc),
                isMacroTool: t.name.startsWith('macro_') && t.name !== 'macro_tool_execute',
                estimatedSchemaTokens,
                inputSchema: t.inputSchema,
                // Roadmap P3: the catalog shows which tools answer with a structured
                // object, and the detail panel prints the shape it promises.
                outputSchema: t.outputSchema ?? null,
                annotations: t.annotations ?? null,
                policy: policyMap.get(t.name) ?? { action: 'allow', riskLevel: 'low' },
                isBridgedNative: t.name.startsWith('bridge_'),
                stats: toolStat
                  ? {
                      calls: toolStat.calls,
                      errors: toolStat.errors,
                      p50Ms: toolStat.p50Ms,
                      averageTokens: toolStat.averageTokens,
                    }
                  : null,
                recentTraces: recentTracesByTool.get(t.name) ?? [],
              }
            }),
            bridgeServers: neutralizeDiscoveryValue(
              bridgeServersForOperator(bridgeServers),
              'catalog.bridgeServers',
            ),
          }
        })(),
      ])
      sendRedactedJson(res, 200, payload)
    } catch (error) {
      sendRedactedJson(res, timedOut ? 503 : 500, { error: describeError(error) })
    } finally {
      lifetime.abort()
      if (timer) clearTimeout(timer)
      await cleanup.client?.close().catch(() => undefined)
      await cleanup.closeServer?.().catch(() => undefined)
    }
  })

  // --- Live MCP Resources & Prompts Explorer ---
  // R309: one translation for an unknown MCP tool, resource or prompt on the
  // console API. The message stays the same as the MCP error; the REST surface
  // answers 404 for a missing named object instead of 500/404/400 per route.
  function isMcpNotFoundMessage(message: string): boolean {
    return /^(Tool|Prompt) .+ not found$/.test(message) || message.startsWith('Resource not found: ')
  }
  function sendConsoleMcpError(res: Response, error: unknown, fallbackStatus: number): void {
    const message = describeError(error)
    sendRedactedJson(res, isMcpNotFoundMessage(message) ? 404 : fallbackStatus, { error: message })
  }
  async function withInMemoryMcpClient<T>(
    fn: (client: Client) => Promise<T>,
    caller?: AuthenticatedCaller | null,
    req?: Request,
  ): Promise<T> {
    let client: Client | null = null
    let closeServer: (() => Promise<void>) | null = null
    try {
      const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair()
      // R173: the explorer reads artifacts as the calling token, not as the
      // operator. Admin sessions keep the full operator view.
      const artifactOperator = caller?.role === 'admin'
      const callerId = caller
        ? caller.tokenId ?? (artifactOperator ? null : `tok_${req ? bearerHash(req) : 'unidentified'}`)
        : null
      const { server } = buildMcpServerInstance(stores, {
        enforcePolicyGates: false,
        internalCatalog: true,
        callerId,
        artifactOperator,
        mrtr: { profileId: 'console', tokenId: caller?.tokenId ?? null },
      })
      await server.connect(serverTransport)
      closeServer = () => server.close()
      client = await createMcpClient({ name: 'operator-inspector', version: stores.config.version })
      await client.connect(clientTransport)
      return await fn(client)
    } finally {
      await client?.close().catch(() => undefined)
      await closeServer?.().catch(() => undefined)
    }
  }

  app.get('/api/mcp/resources', requireScope('traces:read'), async (req, res) => {
    try {
      const caller = (req as Request & { caller: AuthenticatedCaller }).caller
      const data = await withInMemoryMcpClient(async (client) => {
        const [resList, tmplList] = await Promise.all([
          client.listResources(),
          client.listResourceTemplates().catch(() => ({ resourceTemplates: [] })),
        ])
        return neutralizeDiscoveryValue({
          resources: resList.resources ?? [],
          resourceTemplates: tmplList.resourceTemplates ?? [],
        }, 'mcp/resources')
      }, caller, req)
      sendRedactedJson(res, 200, data)
    } catch (error) {
      sendRedactedJson(res, 500, { error: describeError(error) })
    }
  })

  app.post('/api/mcp/resources/read', requireScope('traces:read'), async (req, res) => {
    const schema = z.object({
      uri: z
        .string()
        .min(1)
        .max(500)
        .refine((val) => val.startsWith('agentenv://'), 'Obsługiwane są wyłącznie zasoby agentenv://'),
    })
    const parsed = schema.safeParse(req.body)
    if (!parsed.success) {
      sendRedactedJson(res, 400, { error: parsed.error.issues[0]?.message ?? 'Nieprawidłowy URI zasobu MCP.' })
      return
    }
    try {
      const caller = (req as Request & { caller: AuthenticatedCaller }).caller
      const result = await withInMemoryMcpClient((client) => client.readResource({ uri: parsed.data.uri }), caller, req)
      sendRedactedJson(res, 200, { uri: parsed.data.uri, contents: result.contents ?? [] })
    } catch (error) {
      sendConsoleMcpError(res, error, 404)
    }
  })

  app.get('/api/mcp/prompts', requireScope('traces:read'), async (req, res) => {
    try {
      const caller = (req as Request & { caller: AuthenticatedCaller }).caller
      const result = await withInMemoryMcpClient((client) => client.listPrompts(), caller, req)
      sendRedactedJson(res, 200, { prompts: neutralizeDiscoveryValue(result.prompts ?? [], 'mcp/prompts') })
    } catch (error) {
      sendRedactedJson(res, 500, { error: describeError(error) })
    }
  })

  app.post('/api/mcp/prompts/get', requireScope('traces:read'), async (req, res) => {
    const schema = z.object({
      name: z.string().min(1).max(120),
      arguments: z.record(z.string(), z.string()).optional(),
    })
    const parsed = schema.safeParse(req.body)
    if (!parsed.success) {
      sendRedactedJson(res, 400, { error: 'Podaj nazwę promptu MCP oraz opcjonalne argumenty tekstowe.' })
      return
    }
    try {
      const caller = (req as Request & { caller: AuthenticatedCaller }).caller
      const result = await withInMemoryMcpClient(
        (client) => client.getPrompt({ name: parsed.data.name, arguments: parsed.data.arguments }),
        caller,
        req,
      )
      sendRedactedJson(res, 200, {
        name: parsed.data.name,
        description: result.description ?? null,
        messages: result.messages ?? [],
      })
    } catch (error) {
      sendConsoleMcpError(res, error, 400)
    }
  })

  // --- Context Budget Guard (Auto Spill-to-Artifact, Loop Breaker & Read Cache) ---
  app.get('/api/mcp/guards', requireScope('traces:read'), requireAdminScope, async (_req, res) => {
    try {
      const status = await stores.contextGuard.getStatus()
      sendRedactedJson(res, 200, status)
    } catch (error) {
      sendRedactedJson(res, 500, { error: describeError(error) })
    }
  })

  app.patch('/api/mcp/guards/config', requireScope('admin'), requireOperatorRole, async (req, res) => {
    const schema = z.object({
      enabled: z.boolean().optional(),
      spillEnabled: z.boolean().optional(),
      maxInlineOutputChars: z.number().int().min(1_000).max(200_000).optional(),
      previewHeadChars: z.number().int().min(200).max(4_000).optional(),
      previewTailChars: z.number().int().min(100).max(2_000).optional(),
      loopBreakerEnabled: z.boolean().optional(),
      loopBreakerThreshold: z.number().int().min(2).max(10).optional(),
      readCacheEnabled: z.boolean().optional(),
      readCacheTtlMs: z.number().int().min(1_000).max(300_000).optional(),
    })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, { error: parsed.error.issues[0]?.message ?? 'Nieprawidłowa konfiguracja Strażnika Kontekstu.' })
      return
    }
    try {
      const updated = await stores.contextGuard.updateConfig(parsed.data)
      hub.publish('context_guard_updated', { action: 'config_updated' })
      sendRedactedJson(res, 200, { config: updated })
    } catch (error) {
      sendRedactedJson(res, 500, { error: describeError(error) })
    }
  })

  app.post('/api/mcp/guards/reset', requireScope('admin'), requireOperatorRole, async (req, res) => {
    const schema = z.object({
      sessionId: z.string().min(1).max(120).optional(),
    })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, { error: 'Nieprawidłowy identyfikator sesji.' })
      return
    }
    stores.contextGuard.resetSession(parsed.data.sessionId)
    hub.publish('context_guard_updated', { action: 'reset', sessionId: parsed.data.sessionId ?? null })
    const status = await stores.contextGuard.getStatus()
    sendRedactedJson(res, 200, status)
  })

  app.get('/api/artifacts', requireScope('traces:read'), async (req, res) => {
    try {
      const sessionId = typeof req.query.sessionId === 'string' && req.query.sessionId.trim() ? req.query.sessionId.trim() : undefined
      const tool = typeof req.query.tool === 'string' && req.query.tool.trim() ? req.query.tool.trim() : undefined
      const rawLimit = typeof req.query.limit === 'string' ? Number.parseInt(req.query.limit, 10) : 50
      const limit = Number.isFinite(rawLimit) ? Math.min(Math.max(rawLimit, 1), 200) : 50
      const access = artifactAccessFor(req)
      const [artifacts, stats] = await Promise.all([
        stores.artifacts.list({ sessionId, tool, limit, access }),
        stores.artifacts.stats(access),
      ])
      sendRedactedJson(res, 200, { artifacts, stats })
    } catch (error) {
      sendRedactedJson(res, 500, { error: describeError(error) })
    }
  })

  app.get('/api/artifacts/:id', requireScope('traces:read'), async (req, res) => {
    try {
      const offsetLine = typeof req.query.offsetLine === 'string' ? Number.parseInt(req.query.offsetLine, 10) : 1
      const limitLines = typeof req.query.limitLines === 'string' ? Number.parseInt(req.query.limitLines, 10) : 120
      const maxChars = typeof req.query.maxChars === 'string' ? Number.parseInt(req.query.maxChars, 10) : 16_000
      const slice = await stores.artifacts.readLines(req.params.id!, {
        offsetLine: Number.isFinite(offsetLine) ? offsetLine : 1,
        limitLines: Number.isFinite(limitLines) ? limitLines : 120,
        maxChars: Number.isFinite(maxChars) ? maxChars : 16_000,
        access: artifactAccessFor(req),
      })
      if (!slice) {
        sendRedactedJson(res, 404, { error: 'Nie znaleziono artefaktu.' })
        return
      }
      sendRedactedJson(res, 200, slice)
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.post('/api/artifacts/:id/grep', requireScope('traces:read'), async (req, res) => {
    const schema = z.object({
      pattern: z.string().min(1).max(200),
      regex: z.boolean().optional().default(false),
      ignoreCase: z.boolean().optional().default(true),
      contextLines: z.number().int().min(0).max(5).optional().default(1),
      maxMatches: z.number().int().min(1).max(100).optional().default(40),
    })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, { error: parsed.error.issues[0]?.message ?? 'Podaj wzorzec wyszukiwania (1–200 znaków).' })
      return
    }
    try {
      const result = await stores.artifacts.grep(req.params.id!, { ...parsed.data, access: artifactAccessFor(req) })
      if (!result) {
        sendRedactedJson(res, 404, { error: 'Nie znaleziono artefaktu.' })
        return
      }
      sendRedactedJson(res, 200, result)
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.delete('/api/artifacts/:id', requireScope('admin'), requireOperatorRole, async (req, res) => {
    try {
      const removed = await stores.artifacts.remove(req.params.id!)
      if (removed) hub.publish('context_guard_updated', { action: 'artifact_deleted', artifactId: req.params.id })
      sendRedactedJson(res, removed ? 200 : 404, { removed })
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  // --- Optimization Journal & Agent Insight Engine ---
  // D6: the product view and the product_metrics tool answer from the same module,
  // so the screen cannot show a number the files do not hold.
  // R223 (G4): one helper for the route, the tool path and the background
  // timer: compute the product report and emit aggregated SLO alert changes.
  const sloAlertStateFile = join(stores.config.home, 'slo-alert-state.json')
  async function collectProductReportWithAlerts(lang: 'pl' | 'en'): Promise<Awaited<ReturnType<typeof collectProductReport>>> {
    const outcomes = new OutcomeStore(stores.config.outcomesFile)
    const report = await collectProductReport({
      traces: stores.traces,
      outcomes,
      receipts: new ReceiptStore(stores.config.receiptsFile),
      policies: stores.policies,
      reflections: new GroundedReflectionStore(stores.config.groundedReflectionsFile, outcomes, stores.traces),
      promotions: new PromotionStore(stores.config.promotionsFile),
    }, new Date(), lang)
    const evaluation = await evaluateSloAlertChanges({
      report,
      stateFile: sloAlertStateFile,
      events: stores.events,
    }).catch(() => null)
    if (evaluation?.emitted) await notifyAlertResourceUpdated().catch(() => undefined)
    return report
  }

  app.get('/api/product/metrics', requireScope('traces:read'), requireAdminScope, async (req, res) => {
    // The console sends Accept-Language; the notes come back in that language.
    const lang = (req.header('accept-language') ?? '').toLowerCase().startsWith('en') ? 'en' : 'pl'
    try {
      const report = await collectProductReportWithAlerts(lang)
      sendRedactedJson(res, 200, report)
    } catch (error) {
      sendRedactedJson(res, 500, { error: describeError(error), code: 'PRODUCT_METRICS_UNAVAILABLE' })
    }
  })

  // The agent UX evaluation is a repo report written by scripts/agent-ux-eval.mts.
  // Read it on every request so the console shows the current numbers after a
  // rerun without rebuilding the bundle.
  app.get('/api/agent-ux/eval', requireScope('traces:read'), (_req, res) => {
    try {
      const file = shippedAsset('docs/proof-agent-ux/eval.json')
      const report = JSON.parse(readFileSync(file, 'utf8')) as unknown
      sendRedactedJson(res, 200, report)
    } catch (error) {
      sendRedactedJson(res, 500, { error: describeError(error), code: 'AGENT_UX_EVAL_UNAVAILABLE' })
    }
  })

  app.get('/api/optimization-journal', requireScope('traces:read'), async (req, res) => {
    try {
      const skillSlug = typeof req.query.skillSlug === 'string' && req.query.skillSlug.trim() ? req.query.skillSlug.trim() : undefined
      const rawLimit = typeof req.query.limit === 'string' ? Number.parseInt(req.query.limit, 10) : 50
      const limit = Number.isFinite(rawLimit) ? Math.min(Math.max(rawLimit, 1), 200) : 50
      const optimizations = await stores.optimizationJournal.list({ skillSlug, limit })
      sendRedactedJson(res, 200, { optimizations })
    } catch (error) {
      sendRedactedJson(res, 500, { error: describeError(error) })
    }
  })

  app.post('/api/optimization-journal/analyze', requireScope('admin'), requireOperatorRole, async (_req, res) => {
    try {
      const findings = await stores.optimizationJournal.analyzeTracesAndGenerateInsights(stores.traces)
      hub.publish('optimization_journal_updated', { action: 'analyzed', findingsCount: findings.length })
      sendRedactedJson(res, 200, { analyzedAt: new Date().toISOString(), totalFindings: findings.length, findings })
    } catch (error) {
      sendRedactedJson(res, 500, { error: describeError(error) })
    }
  })

  // R226 Continuous Improvement admin API: one ledger, one cycle, one KPI report.
  // All routes are admin-only so the experiment ledger is not exposed to read scopes.
  const continuousImprovementDeps = (): ContinuousImprovementDeps => ({
    config: stores.config,
    store: stores.continuousImprovement,
    outcomes: new OutcomeStore(stores.config.outcomesFile),
    traces: stores.traces,
    journal: stores.optimizationJournal,
    feedback: stores.feedback,
    context: { sessionId: 'console-api', agent: 'console-admin' },
  })

  app.get('/api/continuous-improvement/report', requireScope('admin'), async (_req, res) => {
    try {
      const deps = continuousImprovementDeps()
      const report = await collectKpiReport(deps)
      sendRedactedJson(res, 200, {
        ...report,
        markdown: renderContinuousImprovementReport(report),
        experiments: await stores.continuousImprovement.list({ limit: 100 }),
      })
    } catch (error) {
      sendRedactedJson(res, 500, { error: describeError(error), code: 'CONTINUOUS_IMPROVEMENT_REPORT_UNAVAILABLE' })
    }
  })

  app.get('/api/continuous-improvement/experiments', requireScope('admin'), async (req, res) => {
    try {
      const rawCategory = typeof req.query.category === 'string' ? req.query.category.trim() : ''
      const rawStatus = typeof req.query.status === 'string' ? req.query.status.trim() : ''
      if (rawCategory && !(IMPROVEMENT_CATEGORIES as readonly string[]).includes(rawCategory)) {
        sendRedactedJson(res, 400, { error: `Unknown category: ${rawCategory}` })
        return
      }
      if (rawStatus && !(IMPROVEMENT_DECISIONS as readonly string[]).includes(rawStatus)) {
        sendRedactedJson(res, 400, { error: `Unknown status: ${rawStatus}` })
        return
      }
      const rawLimit = typeof req.query.limit === 'string' ? Number.parseInt(req.query.limit, 10) : 50
      const limit = Number.isFinite(rawLimit) ? Math.min(Math.max(rawLimit, 1), 500) : 50
      const experiments = await stores.continuousImprovement.list({
        ...(rawCategory ? { category: rawCategory as ImprovementCategory } : {}),
        ...(rawStatus ? { status: rawStatus as ImprovementDecision } : {}),
        limit,
      })
      sendRedactedJson(res, 200, { count: experiments.length, experiments })
    } catch (error) {
      sendRedactedJson(res, 500, { error: describeError(error) })
    }
  })

  app.post('/api/continuous-improvement/cycle', requireScope('admin'), requireOperatorRole, async (req, res) => {
    try {
      const parsed = z.object({ limit: z.number().int().min(1).max(3).optional() }).safeParse(req.body ?? {})
      if (!parsed.success) {
        sendRedactedJson(res, 400, { error: parsed.error.issues.map((issue) => issue.message).join('; ') })
        return
      }
      const input = await collectCycleInput(continuousImprovementDeps())
      const result = buildCycleProposals(input, parsed.data.limit ?? 3)
      sendRedactedJson(res, 200, { ok: true, ...result })
    } catch (error) {
      sendRedactedJson(res, 500, { error: describeError(error), code: 'CONTINUOUS_IMPROVEMENT_CYCLE_UNAVAILABLE' })
    }
  })

  // --- Agent Pattern Analyzer & Macro-Tools ---
  app.get('/api/pattern-analyzer', requireScope('traces:read'), requireAdminScope, async (_req, res) => {
    try {
      const report = await stores.patternAnalyzer.analyze(stores.traces, stores.runs)
      sendRedactedJson(res, 200, report)
    } catch (error) {
      sendRedactedJson(res, 500, { error: describeError(error) })
    }
  })

  app.post('/api/pattern-analyzer/macros', requireScope('admin'), requireOperatorRole, async (req, res) => {
    const schema = z.object({
      patternId: z.string().max(80).nullable().optional(),
      macroName: z.string().trim().min(3).max(80).optional(),
      name: z.string().trim().min(3).max(80).optional(),
      title: z.string().trim().min(2).max(160).optional(),
      description: z.string().trim().min(4).max(800).optional(),
      sequence: z.array(z.string().trim().min(1).max(80)).min(2).max(10).optional(),
      steps: z
        .array(
          z.object({
            stepIndex: z.number().int().min(1).max(10),
            toolName: z.string().trim().min(1).max(80),
            argsTemplate: z.record(z.string(), z.unknown()).default({}),
            description: z.string().max(300).default(''),
          }),
        )
        .min(2)
        .max(10)
        .optional(),
      parameters: z
        .array(
          z.object({
            name: z.string().trim().min(1).max(60),
            type: z.enum(['string', 'number', 'boolean']),
            required: z.boolean().default(false),
            description: z.string().max(240).default(''),
            defaultValue: z.union([z.string(), z.number(), z.boolean()]).optional(),
          }),
        )
        .max(12)
        .optional(),
      latencyBeforeMs: z.number().int().min(50).max(120_000).optional(),
      latencyAfterMs: z.number().int().min(10).max(120_000).optional(),
      tokenSavingsPerCall: z.number().int().min(10).max(50_000).optional(),
    })
    const parsed = schema.safeParse(req.body)
    if (!parsed.success) {
      sendRedactedJson(res, 400, { error: parsed.error.issues[0]?.message ?? 'Nieprawidłowa specyfikacja Macro-Toola.' })
      return
    }
    try {
      const caller = (req as Request & { caller: AuthenticatedCaller }).caller
      let resolvedMacroName = parsed.data.macroName ?? parsed.data.name
      let resolvedTitle = parsed.data.title
      let resolvedDescription = parsed.data.description
      let resolvedSequence = parsed.data.sequence
      let resolvedSteps = parsed.data.steps
      let resolvedParams = parsed.data.parameters
      let resolvedLatBefore = parsed.data.latencyBeforeMs
      let resolvedLatAfter = parsed.data.latencyAfterMs
      let resolvedTokenSavings = parsed.data.tokenSavingsPerCall

      if (parsed.data.patternId && (!resolvedSteps || !resolvedSequence)) {
        const report = await stores.patternAnalyzer.analyze(stores.traces, stores.runs)
        const pattern = report.patterns.find((p) => p.id === parsed.data.patternId)
        if (!pattern) {
          sendRedactedJson(res, 404, { error: `Nie znaleziono wzorca sekwencji "${parsed.data.patternId}".` })
          return
        }
        resolvedMacroName = resolvedMacroName ?? pattern.proposedMacro.macroName
        resolvedTitle = resolvedTitle ?? pattern.proposedMacro.title
        resolvedDescription = resolvedDescription ?? pattern.proposedMacro.description
        resolvedSequence = resolvedSequence ?? pattern.sequence
        resolvedSteps = resolvedSteps ?? pattern.proposedMacro.steps
        resolvedParams = resolvedParams ?? pattern.proposedMacro.parameters
        resolvedLatBefore = resolvedLatBefore ?? pattern.avgSequentialLatencyMs
        resolvedLatAfter = resolvedLatAfter ?? pattern.estimatedMacroLatencyMs
        resolvedTokenSavings = resolvedTokenSavings ?? pattern.estimatedTokenSavingsPerCall
      }

      if (!resolvedMacroName || !resolvedTitle || !resolvedDescription || !resolvedSequence || !resolvedSteps) {
        sendRedactedJson(res, 400, { error: 'Podaj patternId lub pełną specyfikację Macro-Toola (macroName, title, sequence, steps).' })
        return
      }

      const macro = await stores.patternAnalyzer.promoteMacroTool(
        {
          patternId: parsed.data.patternId,
          macroName: resolvedMacroName,
          title: resolvedTitle,
          description: resolvedDescription,
          sequence: resolvedSequence,
          steps: resolvedSteps,
          parameters: resolvedParams,
          latencyBeforeMs: resolvedLatBefore,
          latencyAfterMs: resolvedLatAfter,
          tokenSavingsPerCall: resolvedTokenSavings,
          author: caller.label,
        },
        {
          workflows: stores.workflows,
          optimizationJournal: stores.optimizationJournal,
        },
      )
      hub.publish('optimization_journal_updated', {
        action: 'macro_promoted',
        macroId: macro.id,
        macroName: macro.macroName,
      })
      notifyToolsListChanged()
      sendRedactedJson(res, 201, { macro })
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.post('/api/pattern-analyzer/macros/:id/execute', requireScope('admin'), requireOperatorRole, async (req, res) => {
    const schema = z.object({
      args: z.record(z.string(), z.unknown()).optional().default({}),
      sessionId: z.string().max(120).optional(),
    })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, { error: 'Nieprawidłowe argumenty wywołania Macro-Toola.' })
      return
    }
    const caller = (req as Request & { caller: AuthenticatedCaller }).caller
    const sessionId = parsed.data.sessionId?.trim() || `macro_${newSessionId()}`
    let client: Client | null = null
    let closeServer: (() => Promise<void>) | null = null
    try {
      const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair()
      const { server } = buildMcpServerInstance(stores, {
        sessionId,
        agent: `macro:${caller.label}`,
        enforcePolicyGates: true,
        onApprovalRequired: (approvalId, tool, reason) => {
          hub.publish('approval_updated', { approvalId, tool, status: 'pending', reason })
        },
      })
      await server.connect(serverTransport)
      closeServer = () => server.close()
      client = await createMcpClient({ name: 'macro-tool-executor', version: stores.config.version })
      await client.connect(clientTransport)

      const outcome = await stores.patternAnalyzer.executeMacroTool(
        req.params.id!,
        parsed.data.args,
        async (toolName, toolArgs) => {
          const result = await client!.callTool({
            name: toolName,
            arguments: toolArgs,
          })
          const text = Array.isArray(result.content)
            ? result.content.map((c) => (typeof c === 'object' && c && 'text' in c ? String(c.text) : '')).join('\n')
            : ''
          return {
            isError: Boolean(result.isError),
            output: text,
          }
        },
      )
      sendRedactedJson(res, 200, { outcome })
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    } finally {
      await client?.close().catch(() => undefined)
      await closeServer?.().catch(() => undefined)
    }
  })

  app.delete('/api/pattern-analyzer/macros/:id', requireScope('admin'), requireOperatorRole, async (req, res) => {
    try {
      const removed = await stores.patternAnalyzer.deleteMacro(req.params.id!)
      if (removed) notifyToolsListChanged()
      sendRedactedJson(res, removed ? 200 : 404, { removed })
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  // --- Executive FinOps ROI & Purchase Justification Ledger + Cross-Agent Semantic Tool Cache ---
  app.get('/api/roi/business-case', requireScope('traces:read'), requireAdminScope, async (_req, res) => {
    try {
      const report = await stores.roiEngine.buildBusinessCaseReport({
        traces: stores.traces,
        runs: stores.runs,
        artifacts: stores.artifacts,
        optimizationJournal: stores.optimizationJournal,
        patternAnalyzer: stores.patternAnalyzer,
        goals: stores.goals,
      })
      sendRedactedJson(res, 200, report)
    } catch (error) {
      sendRedactedJson(res, 500, { error: describeError(error) })
    }
  })

  app.patch('/api/roi/config', requireScope('admin'), requireOperatorRole, async (req, res) => {
    const schema = z.object({
      teamSizeSeats: z.number().int().min(1).max(500).optional(),
      engineerHourlyRateUsd: z.number().int().min(15).max(500).optional(),
      monthlyLicenseCostUsd: z.number().int().min(10).max(50_000).optional(),
      blendedTokenCostPer1MUsd: z.number().min(0.2).max(100).optional(),
      cacheTtlSeconds: z.number().int().min(30).max(86_400).optional(),
      semanticMatchThreshold: z.number().min(0.4).max(1).optional(),
    })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, { error: parsed.error.issues[0]?.message ?? 'Nieprawidłowe parametry finansowe ROI.' })
      return
    }
    try {
      await stores.roiEngine.updateConfig(parsed.data)
      const report = await stores.roiEngine.buildBusinessCaseReport({
        traces: stores.traces,
        runs: stores.runs,
        artifacts: stores.artifacts,
        optimizationJournal: stores.optimizationJournal,
        patternAnalyzer: stores.patternAnalyzer,
        goals: stores.goals,
      })
      sendRedactedJson(res, 200, report)
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.post('/api/roi/cache/store', requireScope('admin'), requireOperatorRole, async (req, res) => {
    const schema = z.object({
      toolName: z.string().trim().min(1).max(80),
      args: z.record(z.string(), z.unknown()).optional().default({}),
      output: z.string().min(1).max(16_000),
      producerAgent: z.string().max(64).optional(),
      sessionId: z.string().max(120).optional(),
      estimatedLatencyMs: z.number().int().min(10).max(120_000).optional(),
      ttlSeconds: z.number().int().min(30).max(86_400).optional(),
      tags: z.array(z.string().max(40)).max(8).optional(),
    })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, { error: parsed.error.issues[0]?.message ?? 'Nieprawidłowe dane wpisu cache.' })
      return
    }
    try {
      const caller = (req as Request & { caller: AuthenticatedCaller }).caller
      const entry = await stores.roiEngine.storeCacheEntry({
        ...parsed.data,
        producerAgent: parsed.data.producerAgent ?? caller.label,
      })
      sendRedactedJson(res, 201, { entry })
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.post('/api/roi/cache/lookup', requireScope('traces:read'), async (req, res) => {
    const schema = z.object({
      toolName: z.string().trim().min(1).max(80),
      args: z.record(z.string(), z.unknown()).optional().default({}),
      intentQuery: z.string().max(300).optional(),
      consumerAgent: z.string().max(64).optional(),
      allowSemanticMatch: z.boolean().optional().default(true),
    })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, { error: parsed.error.issues[0]?.message ?? 'Nieprawidłowe parametry zapytania cache.' })
      return
    }
    try {
      const caller = (req as Request & { caller: AuthenticatedCaller }).caller
      const lookup = await stores.roiEngine.lookupCache({
        ...parsed.data,
        consumerAgent: parsed.data.consumerAgent ?? caller.label,
      })
      sendRedactedJson(res, 200, lookup)
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.delete('/api/roi/cache', requireScope('admin'), requireOperatorRole, async (req, res) => {
    const id = typeof req.query.id === 'string' ? req.query.id : undefined
    const toolName = typeof req.query.toolName === 'string' ? req.query.toolName : undefined
    const tag = typeof req.query.tag === 'string' ? req.query.tag : undefined
    try {
      const result = await stores.roiEngine.invalidateCache({ id, toolName, tag })
      sendRedactedJson(res, 200, result)
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.post('/api/roi/budget-guard', requireScope('traces:read'), async (req, res) => {
    const schema = z.object({
      taskDescription: z.string().trim().min(3).max(1000),
      plannedTools: z.array(z.string().max(80)).max(20).optional(),
      estimatedSteps: z.number().int().min(1).max(30).optional(),
      maxBudgetUsd: z.number().min(0.001).max(50).optional(),
      currentProfile: z.string().max(40).optional(),
    })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, { error: parsed.error.issues[0]?.message ?? 'Nieprawidłowe parametry pre-flight budget guard.' })
      return
    }
    try {
      const evaluation = await stores.roiEngine.evaluateBudgetGuard(parsed.data, stores.patternAnalyzer)
      sendRedactedJson(res, 200, evaluation)
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  // --- R114: Out-of-band approvals (SEP-2848) ---
  // R123: read-only fields `enabled` and `statusCounts` let the console show the
  // disabled state and per-status counts without changing the list/filter behavior.
  app.get('/api/consents/oob', requireScope('traces:read'), requireAdminScope, async (req, res) => {
    try {
      const store = new OobApprovalStore(oobApprovalsFileFor(stores.config.consentsFile))
      const status = typeof req.query.status === 'string' ? req.query.status : undefined
      const includeInactive = req.query.all === '1' || req.query.all === 'true'
      const allApprovals = await store.list({ includeInactive: true })
      const statusCounts = { pending: 0, approved: 0, rejected: 0, expired: 0, consumed: 0 }
      for (const item of allApprovals) {
        if (item.status in statusCounts) statusCounts[item.status] += 1
      }
      const approvals = status
        ? allApprovals.filter((item) => item.status === status)
        : includeInactive
          ? allApprovals
          : allApprovals.filter((item) => item.status === 'pending')
      sendRedactedJson(res, 200, {
        ok: true,
        enabled: approvalsOutOfBandEnabled(stores.config),
        approvals,
        statusCounts,
      })
    } catch (error) {
      sendRedactedJson(res, 500, { ok: false, error: describeError(error) })
    }
  })

  app.post('/api/consents/oob/:id/decide', requireScope('admin'), requireOperatorRole, async (req, res) => {
    const schema = z.object({
      decision: z.enum(['approved', 'rejected']),
      note: z.string().max(500).optional(),
    })
    const parsed = schema.safeParse(req.body)
    if (!parsed.success) {
      sendRedactedJson(res, 400, { error: 'invalid_arguments', code: 'INVALID_ARGUMENTS' })
      return
    }
    try {
      const store = new OobApprovalStore(oobApprovalsFileFor(stores.config.consentsFile), {
        onEvent: async (event) => {
          await stores.events.record(event).catch(() => undefined)
        },
      })
      const caller = (req as Request & { caller?: AuthenticatedCaller }).caller
      const result = await store.decide(req.params.id!, parsed.data.decision, caller?.label ?? 'operator', parsed.data.note ?? null)
      if (!result.ok) {
        const status = result.reason === 'not_found' ? 404 : result.reason === 'expired' ? 409 : 409
        const code = result.reason === 'not_found' ? 'APPROVAL_NOT_FOUND' : result.reason === 'expired' ? 'CONSENT_EXPIRED' : 'CONSENT_ALREADY_DECIDED'
        sendRedactedJson(res, status, {
          ok: false,
          code,
          reason: result.reason,
          approval: result.record,
          denial: consentDenial({
            reason: result.reason === 'expired' ? 'expired' : result.reason === 'not_found' ? 'approval_not_found' : 'consent_rejected',
            actionId: result.record?.action ?? 'unknown',
            paramsDigest: result.record?.digest ?? '',
            requestId: result.record?.id ?? null,
            status: result.record?.status === 'expired' ? 'expired' : undefined,
            requestable: true,
            retryable: false,
            approvable: false,
          }),
        })
        return
      }
      hub.publish('approval_updated', { approvalId: result.record.id, status: result.record.status })
      sendRedactedJson(res, 200, { ok: true, approval: result.record })
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  // --- Policies & Approval Gates ---
  app.get('/api/policies', requireScope('traces:read'), requireAdminScope, async (req, res) => {
    const status = typeof req.query.status === 'string' ? (req.query.status as 'pending' | 'approved' | 'rejected' | 'expired') : undefined
    const [rules, approvals] = await Promise.all([
      stores.policies.listRules(),
      stores.policies.listApprovals(status ? { status } : undefined),
    ])
    const lang = resolveServerLang(req.query.lang, req.header('accept-language'))
    sendRedactedJson(res, 200, localizeSeed({ rules, approvals }, lang))
  })

  app.put('/api/policies/:id', requireScope('admin'), requireOperatorRole, async (req, res) => {
    const schema = z.object({
      toolPattern: z.string().min(1).max(300),
      riskLevel: z.enum(['low', 'medium', 'high']),
      action: z.enum(['allow', 'require_approval', 'deny']),
      description: z.string().min(3).max(400),
      matchCondition: z.enum(['always', 'http_mutating', 'workspace_write', 'git_mutating']).optional(),
    })
    const parsed = schema.safeParse(req.body)
    if (!parsed.success) {
      sendRedactedJson(res, 400, { error: parsed.error.issues[0]?.message ?? 'Nieprawidłowa reguła polityki.' })
      return
    }
    const updated = await stores.policies.upsertRule({
      id: req.params.id!,
      ...parsed.data,
    })
    const complianceReport = await stores.complianceBrainstorming
      .runComplianceScan(
        {
          policies: stores.policies,
          orchestrator: stores.orchestrator,
          runs: stores.runs,
          skills: stores.skills,
          tasks: stores.tasks,
        },
        'policy_change',
      )
      .catch(() => null)
    if (complianceReport) {
      hub.publish('compliance_auditor_updated', {
        action: 'policy_change_scanned',
        ruleId: updated.id,
        complianceScorePct: complianceReport.complianceScorePct,
        totalOpenCount: complianceReport.totalOpenCount,
      })
    }
    const tabHeader = typeof req.headers['x-mcp-tab-id'] === 'string' ? req.headers['x-mcp-tab-id'] : 'tab_approvals_auditor'
    const caller = (req as Request & { caller?: AuthenticatedCaller }).caller
    const syncOutcome = await stores.coordinationHub
      .recordAgentStateSyncEvent(
        {
          policies: stores.policies,
          skills: stores.skills,
          memory: stores.memory,
        },
        {
          domain: 'policy',
          action: 'policy_rule_updated',
          entityKey: updated.id,
          summary: `Zmodyfikowano regułę polityki "${updated.id}" (${updated.action}, ryzyko: ${updated.riskLevel}) dla wzorca "${updated.toolPattern}".`,
          originTabId: tabHeader,
          originActor: caller?.label ?? 'operator',
          payload: {
            ruleId: updated.id,
            action: updated.action,
            riskLevel: updated.riskLevel,
            toolPattern: updated.toolPattern,
          },
        },
      )
      .catch(() => null)
    if (syncOutcome) {
      hub.publish('agent_state_sync', {
        event: syncOutcome.event,
        monotonicRevision: syncOutcome.statusReport.monotonicRevision,
        stateVectorSha256: syncOutcome.statusReport.stateVectorSha256,
      })
    }
    sendRedactedJson(res, 200, { rule: updated, stateSyncEvent: syncOutcome?.event ?? null })
  })

  app.post('/api/approvals/:id/decide', requireScope('admin'), requireOperatorRole, async (req, res) => {
    const schema = z.object({
      decision: z.enum(['approved', 'rejected']),
      note: z.string().max(500).optional(),
    })
    const parsed = schema.safeParse(req.body)
    if (!parsed.success) {
      sendRedactedJson(res, 400, { error: 'Podaj decyzję (approved lub rejected).' })
      return
    }
    try {
      const caller = (req as Request & { caller: AuthenticatedCaller }).caller
      const record = await stores.policies.decideApproval(
        req.params.id!,
        parsed.data.decision,
        caller.label,
        parsed.data.note,
      )
      if (!record) {
        sendRedactedJson(res, 404, { error: 'Nie znaleziono wniosku o zatwierdzenie.' })
        return
      }
      runner.notifyApprovalDecided(record.id, parsed.data.decision, parsed.data.note ?? null)
      collabRunner.notifyApprovalDecided(record.id, parsed.data.decision, parsed.data.note ?? null)
      hub.publish('approval_updated', { approvalId: record.id, status: record.status, runId: record.runId })
      sendRedactedJson(res, 200, { approval: record })
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.post('/api/policies/simulate', requireScope('traces:read'), async (req, res) => {
    const schema = z.object({
      draftRules: z
        .array(
          z.object({
            id: z.string().trim().min(1).max(80),
            toolPattern: z.string().trim().min(1).max(300),
            riskLevel: z.enum(['low', 'medium', 'high']),
            action: z.enum(['allow', 'require_approval', 'deny']),
            description: z.string().trim().min(3).max(400),
            matchCondition: z.enum(['always', 'http_mutating', 'workspace_write', 'git_mutating']).optional(),
          }),
        )
        .max(40)
        .optional(),
      scenarios: z
        .array(
          z.object({
            label: z.string().max(140).optional(),
            tool: z.string().trim().min(1).max(120),
            args: z.record(z.string(), z.unknown()).optional(),
          }),
        )
        .min(1)
        .max(30),
    })
    const parsed = schema.safeParse(req.body)
    if (!parsed.success) {
      sendRedactedJson(res, 400, { error: parsed.error.issues[0]?.message ?? 'Nieprawidłowe dane symulacji polityki.' })
      return
    }
    try {
      const recentTraces = await stores.traces.read({ limit: 350, access: ownerAccessFor(req) })
      const simulation = await stores.policies.simulateWhatIf({
        draftRules: parsed.data.draftRules,
        scenarios: parsed.data.scenarios,
        historicalTraces: recentTraces.filter((t) => t.kind === 'tool'),
      })
      sendRedactedJson(res, 200, simulation)
    } catch (error) {
      sendRedactedJson(res, 500, { error: describeError(error) })
    }
  })

  // --- Skills, Versions, Diffs, Rollback, Semantic Vector Search & Evals ---
  app.get('/api/skills', requireScope('memory:read'), async (req, res) => {
    const skills = await stores.skills.list()
    const lang = resolveServerLang(req.query.lang, req.header('accept-language'))
    if (req.query.view === 'dojo') {
      const { promoted } = await stores.skillGate.report()
      const catalog = skills.map(skill => ({ ...skill, approvedVersion: approvedVersion(skill, promoted) }))
      sendRedactedJson(res, 200, localizeSeed({ skills: catalog }, lang))
      return
    }
    sendRedactedJson(res, 200, localizeSeed({ skills }, lang))
  })

  app.post('/api/skills/semantic-search', requireScope('memory:read'), async (req, res) => {
    const schema = z.object({
      query: z.string().trim().min(2, 'Opisz intencję wyszukiwania (min. 2 znaki).').max(600),
      limit: z.number().int().min(1).max(25).optional(),
      minSimilarity: z.number().min(0).max(1).optional(),
    })
    const parsed = schema.safeParse(req.body)
    if (!parsed.success) {
      sendRedactedJson(res, 400, { error: parsed.error.issues[0]?.message ?? 'Nieprawidłowe zapytanie semantyczne.' })
      return
    }
    try {
      const result = await semanticSearchSkills(stores, parsed.data)
      sendRedactedJson(res, 200, result)
    } catch (error) {
      sendRedactedJson(res, 500, { error: describeError(error) })
    }
  })

  app.post('/api/skills/reindex-vectors', requireScope('admin'), requireOperatorRole, async (_req, res) => {
    try {
      const result = await reindexAllSkillVectors(stores)
      sendRedactedJson(res, 200, result)
    } catch (error) {
      sendRedactedJson(res, 500, { error: describeError(error) })
    }
  })

  app.get('/api/skills/pruning', requireScope('memory:read'), async (_req, res) => {
    try {
      const report = await stores.skillPruning.analyze(stores.skills)
      sendRedactedJson(res, 200, report)
    } catch (error) {
      sendRedactedJson(res, 500, { error: describeError(error) })
    }
  })

  // R10 skills view: the skill_gate_report payload unchanged, plus an `ok`
  // marker for the console API. No field is added to the MCP tool response.
  app.get('/api/skills/gate', requireScope('traces:read'), async (_req, res) => {
    try {
      const report = await stores.skillGate.report()
      sendRedactedJson(res, 200, { ok: true, report })
    } catch (error) {
      sendRedactedJson(res, 500, { ok: false, error: describeError(error) })
    }
  })

  app.post('/api/skills/pruning/consolidate', requireScope('admin'), requireOperatorRole, async (req, res) => {
    const schema = z.object({
      clusterId: z.string().max(80).optional(),
      targetName: z.string().trim().min(2).max(120),
      targetDescription: z.string().trim().min(4).max(500),
      targetInstructions: z.string().trim().min(10).max(60_000),
      memberSlugs: z.array(z.string().trim().min(1).max(120)).min(1).max(20),
      pruneMemberInstructions: z.boolean().optional().default(true),
    })
    const parsed = schema.safeParse(req.body)
    if (!parsed.success) {
      sendRedactedJson(res, 400, { error: parsed.error.issues[0]?.message ?? 'Nieprawidłowe parametry konsolidacji skilli.' })
      return
    }
    try {
      const caller = (req as Request & { caller: AuthenticatedCaller }).caller
      const outcome = await stores.skillPruning.consolidate(stores.skills, stores.optimizationJournal, {
        ...parsed.data,
        author: caller.label,
      })
      hub.publish('optimization_journal_updated', {
        action: 'skill_pruned',
        sharedSkillSlug: outcome.sharedSkill.slug,
        totalSavedTokens: outcome.totalSavedTokens,
      })
      sendRedactedJson(res, 201, outcome)
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  // --- Agent Profiler (Real-Time Redundancy & Skill Refactoring) ---
  app.get('/api/profiler/report', requireScope('traces:read'), async (req, res) => {
    const runId = typeof req.query.runId === 'string' && req.query.runId.trim() ? req.query.runId.trim() : null
    const sessionId = typeof req.query.sessionId === 'string' && req.query.sessionId.trim() ? req.query.sessionId.trim() : null
    const limitRaw = typeof req.query.limitRuns === 'string' ? Number.parseInt(req.query.limitRuns, 10) : 80
    const limitRuns = Number.isFinite(limitRaw) ? Math.max(10, Math.min(limitRaw, 200)) : 80
    try {
      const report = await analyzeAgentExecutionPatterns(
        { traces: stores.traces, runs: stores.runs, skills: stores.skills },
        { runId, sessionId, limitRuns, access: ownerAccessFor(req) },
      )
      sendRedactedJson(res, 200, report)
    } catch (error) {
      sendRedactedJson(res, 500, { error: describeError(error) })
    }
  })

  app.post('/api/profiler/apply', requireScope('admin'), requireOperatorRole, async (req, res) => {
    const schema = z.object({
      kind: z.enum(['extract_skill', 'refactor_skill', 'cache_memory_rule', 'retry_guard']),
      targetName: z.string().trim().min(1).max(160),
      title: z.string().trim().min(2).max(200),
      rationale: z.string().trim().min(2).max(1200),
      proposedDescription: z.string().max(400).optional(),
      proposedContent: z.string().trim().min(5).max(100_000),
      sourcePatternId: z.string().max(80).optional(),
      affectedRunIds: z.array(z.string().max(80)).max(20).optional(),
    })
    const parsed = schema.safeParse(req.body)
    if (!parsed.success) {
      sendRedactedJson(res, 400, { error: parsed.error.issues[0]?.message ?? 'Nieprawidłowe dane propozycji optymalizacji.' })
      return
    }
    try {
      const caller = (req as Request & { caller: AuthenticatedCaller }).caller
      const result = await applyProfilerSuggestion(
        { skills: stores.skills, memory: stores.memory, graph: stores.graph },
        parsed.data,
        caller.label,
      )
      if (result.appliedKind === 'skill' && isGeminiConfigured()) {
        const savedSkill = await stores.skills.read(result.target)
        if (savedSkill) {
          void indexEntityEmbedding(stores, {
            kind: 'skill',
            id: savedSkill.slug,
            title: savedSkill.name,
            excerpt: savedSkill.description,
            text: `${savedSkill.name}\n${savedSkill.description}\n${savedSkill.instructions}`,
          }).catch(() => undefined)
        }
      }
      hub.publish('profiler_updated', {
        appliedKind: result.appliedKind,
        target: result.target,
        versionId: result.versionId,
      })
      await stores.snapshots
        .createCheckpoint(
          { memory: stores.memory, graph: stores.graph, skills: stores.skills },
          {
            label: `Optymalizacja Profilera: ${parsed.data.title}`,
            milestone: 'skill_evolved',
            triggeredBy: caller.label,
            skillSlug: result.appliedKind === 'skill' ? result.target : null,
          },
        )
        .then((snap) => {
          if (snap.created) {
            hub.publish('snapshot_created', {
              snapshotId: snap.snapshot.id,
              milestone: 'skill_evolved',
              stateRootHash: snap.snapshot.envelope.stateRootHash,
            })
          }
        })
        .catch(() => undefined)
      sendRedactedJson(res, result.created ? 201 : 200, result)
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.post('/api/profiler/estimate-cost', requireScope('traces:read'), async (req, res) => {
    const schema = z.object({
      prompt: z.string().trim().min(4, 'Opisz proponowane zadanie (min. 4 znaki).').max(15_000),
      skillSlug: z.string().max(120).nullable().optional(),
      allowedToolGroups: z.array(z.string().max(40)).max(25).optional(),
      maxSteps: z.number().int().min(1).max(30).optional(),
      maxTokenBudget: z.number().int().min(1000).max(250_000).optional(),
      model: z.string().max(120).nullable().optional(),
    })
    const parsed = schema.safeParse(req.body)
    if (!parsed.success) {
      sendRedactedJson(res, 400, { error: parsed.error.issues[0]?.message ?? 'Nieprawidłowe dane estymacji kosztów.' })
      return
    }
    try {
      const requestedGroups = parsed.data.allowedToolGroups ?? ['environment', 'files', 'memory', 'skills', 'graph', 'tasks']
      const toolSchemaCount = TOOL_GROUPS.filter((g) => requestedGroups.includes(g.group)).reduce(
        (sum, g) => sum + g.tools.length,
        0,
      )
      const estimate = await estimateTaskCost(
        { runs: stores.runs, traces: stores.traces, skills: stores.skills },
        {
          ...parsed.data,
          toolSchemaCount: toolSchemaCount || undefined,
        },
        ownerAccessFor(req),
      )
      sendRedactedJson(res, 200, estimate)
    } catch (error) {
      sendRedactedJson(res, 500, { error: describeError(error) })
    }
  })

  // --- Agent Timeline Debugger ---
  app.get('/api/timeline/sessions', requireScope('traces:read'), async (req, res) => {
    const limitRaw = typeof req.query.limit === 'string' ? Number.parseInt(req.query.limit, 10) : 40
    const limit = Number.isFinite(limitRaw) ? Math.max(1, Math.min(limitRaw, 100)) : 40
    try {
      const sessions = await listTimelineSessions(stores, limit, ownerAccessFor(req))
      sendRedactedJson(res, 200, { sessions })
    } catch (error) {
      sendRedactedJson(res, 500, { error: describeError(error) })
    }
  })

  app.get('/api/timeline/sessions/:id', requireScope('traces:read'), async (req, res) => {
    try {
      const detail = await buildAgentTimelineDetail(stores, req.params.id!, ownerAccessFor(req))
      if (!detail) {
        sendRedactedJson(res, 404, { error: `Nie znaleziono sesji ani przebiegu "${req.params.id}".` })
        return
      }
      sendRedactedJson(res, 200, detail)
    } catch (error) {
      sendRedactedJson(res, 500, { error: describeError(error) })
    }
  })

  // --- Real-Time Dual-Agent Collaboration ---
  app.get('/api/collaborations', requireScope('traces:read'), requireOperatorRole, async (_req, res) => {
    const sessions = await collabStore.list(50)
    sendRedactedJson(res, 200, { sessions })
  })

  app.get('/api/collaborations/:id', requireScope('traces:read'), requireOperatorRole, async (req, res) => {
    const session = await collabStore.get(req.params.id!)
    if (!session) {
      sendRedactedJson(res, 404, { error: `Nie znaleziono sesji współpracy "${req.params.id}".` })
      return
    }
    const approvals = await stores.policies.listApprovals({ sessionId: session.sessionId })
    sendRedactedJson(res, 200, { session, approvals })
  })

  app.post('/api/collaborations', requireScope('admin'), requireOperatorRole, async (req, res) => {
    const agentSpecSchema = z.object({
      name: z.string().trim().min(2).max(60),
      role: z.string().trim().min(2).max(100),
      personaPrompt: z.string().trim().min(5).max(2000),
      skillSlug: z.string().max(120).nullable().default(null),
      providerId: z.string().max(120).nullable().default(null),
      model: z.string().max(120).nullable().default(null),
    })
    const schema = z.object({
      title: z.string().trim().min(3).max(180),
      problemPrompt: z.string().trim().min(6).max(12_000),
      agentAlpha: agentSpecSchema,
      agentBeta: agentSpecSchema,
      allowedToolGroups: z.array(z.string().max(40)).max(25).optional(),
      maxRounds: z.number().int().min(1).max(8).default(2),
      maxTokenBudget: z.number().int().min(2000).max(200_000).default(36_000),
    })
    const parsed = schema.safeParse(req.body)
    if (!parsed.success) {
      sendRedactedJson(res, 400, { error: parsed.error.issues[0]?.message ?? 'Nieprawidłowa konfiguracja sesji współpracy.' })
      return
    }
    try {
      const caller = (req as Request & { caller: AuthenticatedCaller }).caller
      const session = await collabRunner.startCollaboration({
        ...parsed.data,
        createdBy: caller.label,
      })
      sendRedactedJson(res, 201, { session })
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.post('/api/collaborations/:id/message', requireScope('admin'), requireOperatorRole, async (req, res) => {
    const schema = z.object({
      message: z.string().trim().min(2).max(2000),
    })
    const parsed = schema.safeParse(req.body)
    if (!parsed.success) {
      sendRedactedJson(res, 400, { error: 'Wpisz wiadomość dla współpracujących agentów (min. 2 znaki).' })
      return
    }
    try {
      const caller = (req as Request & { caller: AuthenticatedCaller }).caller
      const session = await collabStore.enqueueOperatorMessage(req.params.id!, parsed.data.message, caller.label)
      await stores.interactionLogs.record({
        collaborationId: session.id,
        sessionId: session.sessionId,
        round: session.currentRound || 1,
        turnIndex: session.turns.at(-1)?.index ?? null,
        fromAgent: caller.label,
        toAgent: `${session.agentAlpha.name} & ${session.agentBeta.name}`,
        speakerRole: 'operator',
        kind: 'operator_note',
        content: parsed.data.message,
        source: 'collab_runner',
      })
      hub.publish('collab_updated', { collabId: session.id, operatorNote: true })
      hub.publish('interaction_log_updated', { collaborationId: session.id })
      sendRedactedJson(res, 200, { session })
    } catch (error) {
      sendRedactedJson(res, 404, { error: describeError(error) })
    }
  })

  app.post('/api/collaborations/:id/cancel', requireScope('admin'), requireOperatorRole, async (req, res) => {
    try {
      const session = await collabRunner.requestCancel(req.params.id!)
      sendRedactedJson(res, 200, { session })
    } catch (error) {
      sendRedactedJson(res, 404, { error: describeError(error) })
    }
  })

  // --- Agent Interaction Log (Multi-Agent Dialogue & Task Partitioning Audit) ---
  app.get('/api/interaction-logs', requireScope('traces:read'), requireOperatorRole, async (req, res) => {
    try {
      const collaborationId =
        typeof req.query.collaborationId === 'string' && req.query.collaborationId.trim()
          ? req.query.collaborationId.trim()
          : undefined
      const projectId =
        typeof req.query.projectId === 'string' && req.query.projectId.trim()
          ? req.query.projectId.trim()
          : undefined
      const speaker =
        typeof req.query.speaker === 'string' && req.query.speaker.trim() ? req.query.speaker.trim() : undefined
      const kind = typeof req.query.kind === 'string' && req.query.kind.trim() ? req.query.kind.trim() : undefined
      const search = typeof req.query.q === 'string' && req.query.q.trim() ? req.query.q.trim() : undefined
      const limitRaw = typeof req.query.limit === 'string' ? Number.parseInt(req.query.limit, 10) : 200
      const limit = Number.isFinite(limitRaw) ? Math.max(1, Math.min(limitRaw, 500)) : 200

      const result = await stores.interactionLogs.query({
        collaborations: collabStore,
        orchestrator: stores.orchestrator,
        collaborationId,
        projectId,
        speaker,
        kind,
        search,
        limit,
      })
      sendRedactedJson(res, 200, result)
    } catch (error) {
      sendRedactedJson(res, 500, { error: describeError(error) })
    }
  })

  // --- Dojo Task Scheduler Service (Persistent Cron / Offline Orchestrator Execution) ---
  app.get('/api/dojo-scheduler/tasks', requireScope('traces:read'), requireOperatorRole, async (req, res) => {
    try {
      const projectId =
        typeof req.query.projectId === 'string' && req.query.projectId.trim()
          ? req.query.projectId.trim()
          : undefined
      const [all, projects, skills, inferenceState] = await Promise.all([
        stores.dojoScheduler.listAll(projectId),
        stores.orchestrator.listProjects(),
        stores.skills.list(),
        stores.inference.list(),
      ])
      sendRedactedJson(res, 200, {
        tasks: all.tasks,
        executions: all.executions,
        schedulerLoopActive: dojoSchedulerService.isLoopActive(),
        activeUiClients: activeSseClients,
        orchestratorProjects: projects.map((p) => ({
          id: p.id,
          name: p.name,
          status: p.status,
          workstreams: p.workstreams.map((w) => ({ id: w.id, agentId: w.agentId, agentName: w.agentName })),
        })),
        skills: skills.map((s) => ({ slug: s.slug, name: s.name })),
        providers: inferenceState.providers.map((p) => ({ id: p.id, name: p.name, defaultModel: p.defaultModel })),
      })
    } catch (error) {
      sendRedactedJson(res, 500, { error: describeError(error) })
    }
  })

  app.post('/api/dojo-scheduler/tasks', requireScope('admin'), requireOperatorRole, async (req, res) => {
    const schema = z.object({
      name: z.string().trim().min(2).max(120),
      description: z.string().max(500).optional().nullable(),
      cronExpr: z.string().max(60).optional().nullable(),
      intervalMinutes: z.number().int().min(1).max(10_080).default(30),
      enabled: z.boolean().default(true),
      prompt: z.string().trim().min(6).max(8000),
      skillSlug: z.string().max(120).optional().nullable(),
      allowedToolGroups: z.array(z.string().max(40)).max(25).optional(),
      maxSteps: z.number().int().min(2).max(30).default(8),
      maxTokenBudget: z.number().int().min(1000).max(150_000).default(24_000),
      providerId: z.string().max(120).optional().nullable(),
      model: z.string().max(120).optional().nullable(),
      projectId: z.string().max(80).optional().nullable(),
      workstreamId: z.string().max(80).optional().nullable(),
      priority: z.enum(['critical', 'high', 'normal', 'low']).default('normal'),
      catchUpMissedRuns: z.boolean().default(true),
      nextRunAtOverride: z.string().optional().nullable(),
    })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, { error: parsed.error.issues[0]?.message ?? 'Nieprawidłowa definicja harmonogramu Dojo.' })
      return
    }
    try {
      if (parsed.data.projectId) {
        const proj = await stores.orchestrator.getProject(parsed.data.projectId)
        if (!proj) {
          sendRedactedJson(res, 404, { error: `Nie znaleziono projektu orkiestratora "${parsed.data.projectId}".` })
          return
        }
      }
      const caller = (req as Request & { caller: AuthenticatedCaller }).caller
      const task = await stores.dojoScheduler.createTask({
        ...parsed.data,
        registeredByAgent: caller.label,
      })
      hub.publish('dojo_schedule_updated', { action: 'task_created', taskId: task.id })
      sendRedactedJson(res, 201, { task })
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.patch('/api/dojo-scheduler/tasks/:id', requireScope('admin'), requireOperatorRole, async (req, res) => {
    const schema = z.object({
      enabled: z.boolean().optional(),
      cronExpr: z.string().max(60).optional().nullable(),
      intervalMinutes: z.number().int().min(1).max(10_080).optional(),
      priority: z.enum(['critical', 'high', 'normal', 'low']).optional(),
      projectId: z.string().max(80).optional().nullable(),
      workstreamId: z.string().max(80).optional().nullable(),
      prompt: z.string().min(6).max(8000).optional(),
    })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, { error: parsed.error.issues[0]?.message ?? 'Nieprawidłowa aktualizacja harmonogramu Dojo.' })
      return
    }
    try {
      const task = await stores.dojoScheduler.updateTask(req.params.id!, parsed.data)
      hub.publish('dojo_schedule_updated', { action: 'task_updated', taskId: task.id })
      sendRedactedJson(res, 200, { task })
    } catch (error) {
      sendRedactedJson(res, 404, { error: describeError(error) })
    }
  })

  app.post('/api/dojo-scheduler/tasks/:id/trigger', requireScope('admin'), requireOperatorRole, async (req, res) => {
    try {
      const outcome = await dojoSchedulerService.triggerTaskNow(req.params.id!, 'manual_ui')
      sendRedactedJson(res, 200, outcome)
    } catch (error) {
      sendRedactedJson(res, 404, { error: describeError(error) })
    }
  })

  app.post('/api/dojo-scheduler/tick', requireScope('admin'), requireOperatorRole, async (_req, res) => {
    try {
      const outcome = await dojoSchedulerService.tickDueTasks(Date.now(), 'cron_tick')
      sendRedactedJson(res, 200, outcome)
    } catch (error) {
      sendRedactedJson(res, 500, { error: describeError(error) })
    }
  })

  app.delete('/api/dojo-scheduler/tasks/:id', requireScope('admin'), requireOperatorRole, async (req, res) => {
    try {
      const outcome = await stores.dojoScheduler.deleteTask(req.params.id!)
      hub.publish('dojo_schedule_updated', { action: 'task_deleted', taskId: outcome.id })
      sendRedactedJson(res, 200, outcome)
    } catch (error) {
      sendRedactedJson(res, 404, { error: describeError(error) })
    }
  })

  // ============================================================================
  // Interactive Skill Builder (Live Sandbox Tool Parameter Validation)
  // ============================================================================
  app.get('/api/skills/skill-builder', requireScope('traces:read'), async (_req, res) => {
    try {
      const overview = await stores.coordinationHub.getSkillBuilderOverviewReport({
        sandboxes: stores.sandboxes,
      })
      sendRedactedJson(res, 200, { overview })
    } catch (error) {
      sendRedactedJson(res, 500, { error: describeError(error) })
    }
  })

  app.post('/api/skills/skill-builder/validate-sandbox', requireScope('admin'), requireOperatorRole, async (req, res) => {
    const paramSchema = z.object({
      name: z.string().min(1).max(80),
      type: z.enum(['string', 'number', 'boolean', 'path_in_sandbox', 'json_object', 'enum']),
      required: z.boolean(),
      description: z.string().max(300),
      defaultValue: z.string().max(300).optional(),
      enumValues: z.array(z.string().max(120)).optional(),
      minNumber: z.number().optional(),
      maxNumber: z.number().optional(),
      patternRegex: z.string().max(200).optional(),
      disallowPathTraversal: z.boolean().optional(),
      disallowShellMetachars: z.boolean().optional(),
    })
    const schema = z.object({
      templateId: z.string().max(120).optional(),
      skillSlug: z.string().min(1).max(120),
      skillTitle: z.string().min(1).max(160),
      toolName: z.string().min(1).max(120),
      sandboxId: z.string().max(120).optional(),
      executionMode: z.enum(['js-vm', 'program-args', 'guarded-shell']).optional(),
      parameters: z.array(paramSchema).optional(),
      testArgs: z.record(z.string(), z.unknown()).optional(),
      runNegativeSecurityProbe: z.boolean().optional(),
      commitVerifiedSkill: z.boolean().optional(),
    })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, {
        error: parsed.error.issues[0]?.message ?? 'Nieprawidłowe parametry walidacji Skill Buildera w piaskownicy.',
      })
      return
    }
    try {
      const validation = await stores.coordinationHub.validateAndTestSkillInLiveSandbox(
        {
          sandboxes: stores.sandboxes,
          skills: stores.skills,
        },
        {
          templateId: parsed.data.templateId,
          skillSlug: parsed.data.skillSlug,
          skillTitle: parsed.data.skillTitle,
          toolName: parsed.data.toolName,
          sandboxId: parsed.data.sandboxId,
          executionMode: parsed.data.executionMode,
          parameters: parsed.data.parameters,
          testArgs: parsed.data.testArgs ?? {},
          runNegativeSecurityProbe: parsed.data.runNegativeSecurityProbe,
          commitVerifiedSkill: parsed.data.commitVerifiedSkill,
        },
      )
      hub.publish('agent_state_sync', {
        action: 'skill_builder_validated',
        sessionId: validation.sessionId,
        skillSlug: validation.skillSlug,
        status: validation.status,
        committedToSkillStore: validation.committedToSkillStore,
      })
      const overview = await stores.coordinationHub.getSkillBuilderOverviewReport({
        sandboxes: stores.sandboxes,
      })
      sendRedactedJson(res, 200, { validation, overview })
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  const loadCurrentTriggerManifest = async () => {
    const skillInputs: Array<{
      slug: string
      name: string
      description: string
      instructions: string
      rawMarkdown?: string
      source: 'hub' | 'local'
      updatedAt: string
    }> = []

    const hubList = await stores.skills.list()
    for (const meta of hubList) {
      const rec = await stores.skills.read(meta.slug, true)
      if (!rec) continue
      let rawMarkdown: string | undefined
      try {
        const mdPath = await resolveInsideReal(rec.dir, 'SKILL.md')
        rawMarkdown = (await readTextFile(mdPath)) ?? undefined
      } catch {
        rawMarkdown = undefined
      }
      skillInputs.push({
        slug: rec.slug,
        name: rec.name,
        description: rec.description,
        instructions: rec.instructions,
        rawMarkdown,
        source: 'hub',
        updatedAt: rec.updatedAt,
      })
    }

    try {
      const entries = await walk(stores.config.workspaceDir, { limit: 200, depth: 4, includeHidden: true })
      const localFiles = entries.filter((e) => e.path.endsWith('/SKILL.md') || e.path === 'SKILL.md').slice(0, 40)
      for (const file of localFiles) {
        try {
          const full = await resolveInsideReal(stores.config.workspaceDir, file.path)
          const raw = await readTextFile(full)
          if (!raw) continue
          const dirName = basename(dirname(file.path)) || 'workspace-skill'
          skillInputs.push({
            slug: `local:${dirName}`,
            name: dirName,
            description: raw.slice(0, 180).replace(/\s+/g, ' ').trim(),
            instructions: raw,
            rawMarkdown: raw,
            source: 'local',
            updatedAt: '',
          })
        } catch {
          // skip unreadable local SKILL.md
        }
      }
    } catch {
      // workspace unavailable — still return hub manifest
    }

    return buildSkillTriggerManifest(skillInputs)
  }

  app.get('/api/skills/triggers', requireAnyScope(['skills:read', 'memory:read']), async (_req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    const manifest = await loadCurrentTriggerManifest()
    sendRedactedJson(res, 200, { ok: true, manifest })
  })

  app.get('/api/skills/effectiveness', requireAnyScope(['skills:read', 'memory:read']), async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    const parsedDays = typeof req.query.days === 'string' ? Number.parseInt(req.query.days, 10) : 30
    const days = Number.isFinite(parsedDays) ? Math.max(1, Math.min(parsedDays, 90)) : 30
    const slugFilter = typeof req.query.slug === 'string' ? req.query.slug.trim() : undefined
    const outcomesStore = new OutcomeStore(stores.config.outcomesFile)
    const access = ownerAccessFor(req)
    const [traces, outcomesData] = await Promise.all([
      stores.traces.read({ limit: 5000, access }),
      outcomesStore.all(),
    ])
    const ownedSessionIds = new Set(
      traces.map((trace) => trace.sessionId).filter((id): id is string => typeof id === 'string' && id.length > 0),
    )
    const outcomes = filterOutcomesToOwnedSessions(outcomesData.records, ownedSessionIds, access.operator === true)
    const report = computeSkillEffectiveness({
      days,
      slugFilter,
      outcomes,
      traces,
    })
    sendRedactedJson(res, 200, { ok: true, ...report })
  })

  app.post('/api/skills/compare-versions', requireAnyScope(['skills:read', 'memory:read']), (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    const schema = z.object({
      baselineVersion: z.string().min(1).max(80),
      candidateVersion: z.string().min(1).max(80),
      trials: z
        .array(
          z.object({
            taskId: z.string().min(1).max(120),
            runId: z.string().min(1).max(120),
            version: z.string().min(1).max(80),
            status: z.enum(['pass', 'fail', 'blocked', 'incident']),
            durationMs: z.number().int().min(0).optional(),
            tokens: z.number().int().min(0).optional(),
            costMicroUsd: z.number().int().min(0).optional(),
          }),
        )
        .min(1)
        .max(1000),
    })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, { ok: false, error: 'invalid-skill-compare-request' })
      return
    }
    const result = compareSkillVersions(parsed.data)
    sendRedactedJson(res, result.ok ? 200 : result.statusCode, result)
  })

  app.post('/api/skills/repo-preview', requireAnyScope(['skills:read', 'memory:read']), async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    const schema = z.object({
      candidates: z
        .array(
          z.object({
            name: z.string().min(1).max(120),
            slug: z.string().max(120).optional(),
            path: z.string().max(512).optional(),
            description: z.string().max(500).optional(),
            instructions: z.string().min(1).max(200_000),
            revision: z.string().max(120).nullable().optional(),
            sourceUrl: z.string().max(500).nullable().optional(),
          }),
        )
        .min(1)
        .max(50),
    })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, { ok: false, error: 'invalid-repo-preview-request' })
      return
    }
    const slugs = [...new Set(parsed.data.candidates.map((c) => repoSkillSlug(c)))]
    const loaded = await Promise.all(slugs.map((slug) => stores.skills.read(slug, true).catch(() => null)))
    const installedSkills = loaded.filter((item): item is NonNullable<typeof item> => item !== null)
    const report = evaluateRepoSkillCandidates({
      candidates: parsed.data.candidates,
      installedSkills,
    })
    sendRedactedJson(res, 200, { ok: true, ...report })
  })

  app.post('/api/skills/repo-apply', requireScope('admin'), requireOperatorRole, async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    const schema = z.object({
      candidate: z.object({
        name: z.string().min(1).max(120),
        slug: z.string().max(120).optional(),
        path: z.string().max(512).optional(),
        description: z.string().max(500).optional(),
        instructions: z.string().min(1).max(200_000),
        revision: z.string().max(120).nullable().optional(),
        sourceUrl: z.string().max(500).nullable().optional(),
      }),
      dryRun: z.boolean().optional().default(true),
      approveUpdate: z.boolean().optional().default(false),
      acknowledgeWarnings: z.boolean().optional().default(false),
      source: z.string().max(120).optional(),
    })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, { ok: false, error: 'invalid-repo-apply-request' })
      return
    }
    const caller = (req as Request & { caller?: AuthenticatedCaller }).caller
    const result = await applyRepoSkillCandidate({
      candidate: parsed.data.candidate,
      skills: stores.skills,
      dryRun: parsed.data.dryRun,
      approveUpdate: parsed.data.approveUpdate,
      acknowledgeWarnings: parsed.data.acknowledgeWarnings,
      author: caller?.label ?? 'operator',
      source: parsed.data.source,
    })
    if (!result.ok) {
      sendRedactedJson(res, result.statusCode, result)
      return
    }
    sendRedactedJson(res, result.dryRun ? 200 : 201, result)
  })

  app.post('/api/skills/repo-preview/fetch', requireScope('admin'), requireOperatorRole, async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    const schema = z.object({
      repo: z.string().min(1).max(500),
      ref: z.string().max(200).optional(),
      path: z.string().max(300).optional(),
      secretName: z.string().min(1).max(80).nullable().optional(),
      authScheme: z.enum(['bearer', 'private-token', 'basic-x-access-token']).optional().default('bearer'),
      includeInstructions: z.boolean().optional().default(false),
    })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, { ok: false, error: 'invalid-repo-preview-fetch-request' })
      return
    }
    try {
      const report = await previewRepoSkills(parsed.data, stores.config, stores.skills, stores.secrets)
      sendRedactedJson(res, 200, { ok: true, ...report })
    } catch (error) {
      sendRedactedJson(res, 400, { ok: false, error: describeError(error) })
    }
  })

  app.get('/api/skills/installed-sources', requireAnyScope(['skills:read', 'memory:read']), async (_req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    const list = await stores.skills.list()
    const items = list.map((skill) => ({
      slug: skill.slug,
      name: skill.name,
      latestVersion: skill.latestVersion ?? 'v1',
      source: skill.source,
      sourceUrl: skill.sourceUrl,
      updatedAt: skill.updatedAt,
      hasRepoSource: Boolean(
        (skill.sourceUrl && /^https:\/\//i.test(skill.sourceUrl)) ||
          (skill.source && /^(?:github|gitlab|bitbucket|codeberg|git):/i.test(skill.source)),
      ),
    }))
    sendRedactedJson(res, 200, { ok: true, total: items.length, items })
  })

  app.post('/api/skills/private-repo/check', requireScope('admin'), requireOperatorRole, async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    const schema = z.object({
      url: z.string().min(1).max(1000),
      secretName: z.string().min(1).max(80).nullable().optional(),
      authScheme: z.enum(['bearer', 'private-token', 'basic-x-access-token']).optional().default('bearer'),
      fetchPreview: z.boolean().optional().default(false),
    })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, { ok: false, error: 'invalid-private-repo-check-request' })
      return
    }
    const urlCheck = await validateRepoUrlNoEmbeddedCredentials(parsed.data.url)
    if (!urlCheck.ok) {
      sendRedactedJson(res, urlCheck.statusCode, urlCheck)
      return
    }
    const secretName = parsed.data.secretName?.trim() || null
    let secretConfigured = false
    if (secretName) {
      const avail = await stores.secrets.availability([secretName])
      secretConfigured = avail.configured.has(secretName.toLowerCase())
    }
    if (!parsed.data.fetchPreview) {
      sendRedactedJson(res, 200, {
        ok: true,
        cleanUrl: urlCheck.cleanUrl,
        hostname: urlCheck.hostname,
        secretName,
        secretConfigured,
        authScheme: parsed.data.authScheme,
      })
      return
    }
    const fetched = await fetchPrivateRepoSkillText({
      url: urlCheck.cleanUrl,
      secretName,
      authScheme: parsed.data.authScheme,
      secrets: stores.secrets,
      userAgent: `${stores.config.name}/${stores.config.version}`,
    })
    if (!fetched.ok) {
      sendRedactedJson(res, fetched.statusCode, fetched)
      return
    }
    const scan = scanSkillInstructions(fetched.content, 'private-repo-candidate')
    sendRedactedJson(res, 200, {
      ok: true,
      url: fetched.url,
      sha256: fetched.sha256,
      bytes: fetched.bytes,
      authUsed: fetched.authUsed,
      secretName: fetched.secretName,
      scan,
    })
  })

  const skillProvenanceStore = new SkillProvenanceStore(stores.config.home)

  app.get('/api/skills/provenance', requireAnyScope(['skills:read', 'memory:read']), async (_req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    const [trustedKeys, pins, drift] = await Promise.all([
      skillProvenanceStore.listTrustedKeys(),
      skillProvenanceStore.listPins(),
      skillProvenanceStore.checkInstalledDrift(stores.skills),
    ])
    sendRedactedJson(res, 200, { ok: true, trustedKeys, pins, drift })
  })

  app.post('/api/skills/provenance/keys', requireScope('admin'), requireOperatorRole, async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    const schema = z.object({
      label: z.string().min(1).max(120),
      publicKeyPem: z.string().min(1).max(4096),
    })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, { ok: false, error: 'invalid-provenance-key-request' })
      return
    }
    try {
      const caller = (req as Request & { caller?: AuthenticatedCaller }).caller
      const key = await skillProvenanceStore.addTrustedKey({
        label: parsed.data.label,
        publicKeyPem: parsed.data.publicKeyPem,
        addedBy: caller?.label ?? 'operator',
      })
      sendRedactedJson(res, 201, { ok: true, key })
    } catch (error) {
      sendRedactedJson(res, 400, { ok: false, error: describeError(error) })
    }
  })

  app.delete('/api/skills/provenance/keys/:keyId', requireScope('admin'), requireOperatorRole, async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    const revoked = await skillProvenanceStore.revokeTrustedKey(req.params.keyId!)
    if (!revoked) {
      sendRedactedJson(res, 404, { ok: false, error: 'provenance-key-not-found' })
      return
    }
    sendRedactedJson(res, 200, { ok: true, key: revoked })
  })

  app.post('/api/skills/provenance/verify', requireAnyScope(['skills:read', 'memory:read']), async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    const schema = z.object({
      manifest: z.record(z.string(), z.unknown()).nullable().optional(),
      candidate: z.object({
        slug: z.string().max(120).optional(),
        name: z.string().min(1).max(120),
        description: z.string().max(500).nullable().optional(),
        instructions: z.string().min(1).max(200_000),
        version: z.string().max(60).nullable().optional(),
        sourceUrl: z.string().max(500).nullable().optional(),
      }),
    })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, { ok: false, error: 'invalid-provenance-verify-request' })
      return
    }
    const trustedKeys = await skillProvenanceStore.listTrustedKeys()
    const verification = verifySkillManifest({
      manifest: parsed.data.manifest as Record<string, unknown> | null | undefined,
      candidate: parsed.data.candidate,
      trustedKeys,
    })
    sendRedactedJson(res, 200, { ok: true, verification })
  })

  app.post('/api/skills/provenance/install', requireScope('admin'), requireOperatorRole, async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    const schema = z.object({
      manifest: z.record(z.string(), z.unknown()).nullable().optional(),
      candidate: z.object({
        slug: z.string().max(120).optional(),
        name: z.string().min(1).max(120),
        description: z.string().max(500).nullable().optional(),
        instructions: z.string().min(1).max(200_000),
        version: z.string().max(60).nullable().optional(),
        sourceUrl: z.string().max(500).nullable().optional(),
      }),
      dryRun: z.boolean().optional().default(true),
    })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, { ok: false, error: 'invalid-provenance-install-request' })
      return
    }
    const caller = (req as Request & { caller?: AuthenticatedCaller }).caller
    const result = await skillProvenanceStore.verifyAndInstallSignedSkill({
      manifest: parsed.data.manifest as Record<string, unknown> | null | undefined,
      candidate: parsed.data.candidate,
      skills: stores.skills,
      author: caller?.label ?? 'operator',
      dryRun: parsed.data.dryRun,
    })
    sendRedactedJson(res, result.statusCode, result)
  })

  app.post('/api/skills/resolve', requireAnyScope(['skills:read', 'memory:read']), async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    const schema = z.object({
      task: z.string().min(1).max(1000),
      limit: z.number().int().min(1).max(20).optional(),
    })
    const parsed = schema.safeParse(req.body)
    if (!parsed.success) {
      sendRedactedJson(res, 400, { ok: false, error: 'invalid-skill-resolve-request' })
      return
    }
    const manifest = await loadCurrentTriggerManifest()
    const resolved = resolveSkillTriggers(parsed.data.task, manifest, { limit: parsed.data.limit })
    sendRedactedJson(res, 200, { ok: true, ...resolved })
  })

  app.get('/api/skills/:slug', requireScope('memory:read'), async (req, res) => {
    const [skill, versions, suites, results] = await Promise.all([
      stores.skills.read(req.params.slug!),
      stores.skills.listVersions(req.params.slug!),
      stores.evals.listSuites(req.params.slug!),
      stores.evals.listResults({ skillSlug: req.params.slug!, limit: 30 }),
    ])
    if (!skill) {
      sendRedactedJson(res, 404, { error: `Nie znaleziono skilla "${req.params.slug}".` })
      return
    }
    sendRedactedJson(res, 200, { skill, versions, suites, results })
  })

  app.post('/api/skills', requireScope('admin'), requireOperatorRole, async (req, res) => {
    const schema = z.object({
      name: z.string().min(1).max(80),
      description: z.string().min(1).max(500),
      instructions: z.string().min(1).max(200_000),
      reason: z.string().max(300).optional(),
      overwrite: z.boolean().default(true),
    })
    const parsed = schema.safeParse(req.body)
    if (!parsed.success) {
      sendRedactedJson(res, 400, { error: parsed.error.issues[0]?.message ?? 'Nieprawidłowe dane skilla.' })
      return
    }
    try {
      const caller = (req as Request & { caller: AuthenticatedCaller }).caller
      const saved = await stores.skills.save({
        ...parsed.data,
        author: caller.label,
      })
      await stores.skillGate.registerCandidate(saved.record.name, saved.record.slug)
      if (isGeminiConfigured()) {
        void indexEntityEmbedding(stores, {
          kind: 'skill',
          id: saved.record.slug,
          title: saved.record.name,
          excerpt: saved.record.description,
          text: `${saved.record.name}\n${saved.record.description}\n${saved.record.instructions}`,
        }).catch(() => undefined)
      }
      const tabHeader = typeof req.headers['x-mcp-tab-id'] === 'string' ? req.headers['x-mcp-tab-id'] : 'tab_skills_studio'
      const syncOutcome = await stores.coordinationHub
        .recordAgentStateSyncEvent(
          {
            policies: stores.policies,
            skills: stores.skills,
            memory: stores.memory,
          },
          {
            domain: 'skill',
            action: saved.created ? 'skill_added' : 'skill_updated',
            entityKey: saved.record.slug,
            summary: `${saved.created ? 'Dodano nowy skill' : 'Zaktualizowano skill'} "${saved.record.name}" (${saved.record.slug}@${saved.record.latestVersion ?? 'v1'}) i zsynchronizowano z aktywnymi sesjami agentów.`,
            originTabId: tabHeader,
            originActor: caller.label,
            payload: {
              slug: saved.record.slug,
              name: saved.record.name,
              version: saved.record.latestVersion ?? 'v1',
              created: saved.created,
            },
          },
        )
        .catch(() => null)
      if (syncOutcome) {
        hub.publish('agent_state_sync', {
          event: syncOutcome.event,
          monotonicRevision: syncOutcome.statusReport.monotonicRevision,
          stateVectorSha256: syncOutcome.statusReport.stateVectorSha256,
        })
      }
      sendRedactedJson(res, saved.created ? 201 : 200, {
        ...saved,
        stateSyncEvent: syncOutcome?.event ?? null,
      })
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.delete('/api/skills/:slug', requireScope('admin'), requireOperatorRole, async (req, res) => {
    const deleted = await stores.skills.delete(req.params.slug!)
    if (!deleted) {
      sendRedactedJson(res, 404, { error: 'Skill nie istnieje.' })
      return
    }
    const tabHeader = typeof req.headers['x-mcp-tab-id'] === 'string' ? req.headers['x-mcp-tab-id'] : 'tab_skills_studio'
    const caller = (req as Request & { caller?: AuthenticatedCaller }).caller
    const syncOutcome = await stores.coordinationHub
      .recordAgentStateSyncEvent(
        {
          policies: stores.policies,
          skills: stores.skills,
          memory: stores.memory,
        },
        {
          domain: 'skill',
          action: 'skill_deleted',
          entityKey: req.params.slug!,
          summary: `Usunięto skill "${req.params.slug!}" z katalogu i wycofano go z aktywnych sesji agentów.`,
          originTabId: tabHeader,
          originActor: caller?.label ?? 'operator',
          payload: { slug: req.params.slug!, deleted: true },
        },
      )
      .catch(() => null)
    if (syncOutcome) {
      hub.publish('agent_state_sync', {
        event: syncOutcome.event,
        monotonicRevision: syncOutcome.statusReport.monotonicRevision,
        stateVectorSha256: syncOutcome.statusReport.stateVectorSha256,
      })
    }
    sendRedactedJson(res, 200, { deleted: true, stateSyncEvent: syncOutcome?.event ?? null })
  })

  app.get('/api/skills/:slug/diff', requireScope('memory:read'), async (req, res) => {
    const fromV = typeof req.query.from === 'string' ? req.query.from : 'v1'
    const toV = typeof req.query.to === 'string' ? req.query.to : 'v2'
    const diff = await stores.skills.diffVersions(req.params.slug!, fromV, toV)
    if (!diff) {
      sendRedactedJson(res, 404, { error: 'Nie znaleziono wskazanych wersji skilla do porównania.' })
      return
    }
    sendRedactedJson(res, 200, { diff })
  })

  app.post('/api/skills/:slug/rollback', requireScope('admin'), requireOperatorRole, async (req, res) => {
    const schema = z.object({ targetVersion: z.string().min(1).max(20) })
    const parsed = schema.safeParse(req.body)
    if (!parsed.success) {
      sendRedactedJson(res, 400, { error: 'Wskaż docelową wersję (np. v1).' })
      return
    }
    try {
      const caller = (req as Request & { caller: AuthenticatedCaller }).caller
      const result = await stores.skills.rollback(req.params.slug!, parsed.data.targetVersion, caller.label)
      await stores.skillGate.registerCandidate(result.record.name, result.record.slug)
      sendRedactedJson(res, 200, result)
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.get('/api/skills/:slug/offline-bundle', requireAnyScope(['skills:read', 'memory:read']), async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    const skill = await stores.skills.read(req.params.slug!, true)
    if (!skill) {
      sendRedactedJson(res, 404, { ok: false, error: 'skill-not-found' })
      return
    }
    const bundle = await buildOfflineSkillBundle(skill, async (relPath) => {
      const full = await resolveInsideReal(skill.dir, relPath)
      return readTextFile(full)
    })
    sendRedactedJson(res, 200, { ok: true, bundle })
  })

  app.post('/api/skills/offline-bundle/verify', requireAnyScope(['skills:read', 'memory:read']), async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    const rawBody = req.body && typeof req.body === 'object' && 'bundle' in req.body
      ? (req.body as { bundle: unknown }).bundle
      : req.body
    const verification = verifyOfflineSkillBundle(rawBody)
    let existingVersion: string | null = null
    let diffPreview: ReturnType<typeof previewSkillUpdateDiff> | null = null
    if (verification.bundle) {
      const existing = await stores.skills.read(verification.bundle.slug, true)
      if (existing) {
        existingVersion = existing.latestVersion ?? 'v1'
        diffPreview = previewSkillUpdateDiff(existing.instructions, verification.bundle.instructions)
      }
    }
    sendRedactedJson(res, 200, {
      ok: verification.ok,
      errors: verification.errors,
      warnings: verification.warnings,
      secretFindingsCount: verification.secretFindingsCount,
      computedBundleSha256: verification.computedBundleSha256,
      existingVersion,
      diffPreview,
    })
  })

  app.post('/api/skills/offline-bundle/import', requireScope('admin'), requireOperatorRole, async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    const schema = z.object({
      bundle: z.unknown(),
      dryRun: z.boolean().optional().default(true),
      reason: z.string().max(240).optional(),
    })
    const parsed = schema.safeParse(req.body)
    if (!parsed.success) {
      sendRedactedJson(res, 400, { ok: false, error: 'invalid-bundle-import-request' })
      return
    }
    const verification = verifyOfflineSkillBundle(parsed.data.bundle)
    if (!verification.ok || !verification.bundle) {
      sendRedactedJson(res, 400, {
        ok: false,
        errors: verification.errors,
        warnings: verification.warnings,
        secretFindingsCount: verification.secretFindingsCount,
      })
      return
    }
    const bundle = verification.bundle
    const existing = await stores.skills.read(bundle.slug, true)
    const diffPreview = previewSkillUpdateDiff(existing?.instructions ?? '', bundle.instructions)
    if (parsed.data.dryRun !== false) {
      sendRedactedJson(res, 200, {
        ok: true,
        dryRun: true,
        wouldCreate: !existing,
        existingVersion: existing?.latestVersion ?? null,
        diffPreview,
        warnings: verification.warnings,
        secretFindingsCount: 0,
      })
      return
    }
    const caller = (req as Request & { caller: AuthenticatedCaller }).caller
    const saved = await stores.skills.save(
      {
        name: bundle.name,
        description: bundle.description,
        instructions: bundle.instructions,
        files: bundle.files,
        overwrite: Boolean(existing),
        author: caller.label,
        source: `offline-bundle:${bundle.canonicalVersionKey}`,
        reason: parsed.data.reason ?? `Offline bundle import (${bundle.versionId})`,
      },
      bundle.slug,
    )
    await stores.skillGate.registerCandidate(saved.record.name, saved.record.slug)
    sendRedactedJson(res, 201, {
      ok: true,
      dryRun: false,
      created: saved.created,
      record: saved.record,
      version: saved.version,
      previousVersion: existing?.latestVersion ?? null,
      rollbackHint: `POST /api/skills/${bundle.slug}/rollback`,
    })
  })

  // --- Eval Suites & Benchmarks ---
  app.get('/api/evals', requireScope('memory:read'), async (req, res) => {
    const skillSlug = typeof req.query.skillSlug === 'string' ? req.query.skillSlug : undefined
    const [suites, results] = await Promise.all([
      stores.evals.listSuites(skillSlug),
      stores.evals.listResults({ skillSlug, limit: 60 }),
    ])
    const lang = resolveServerLang(req.query.lang, req.header('accept-language'))
    sendRedactedJson(res, 200, localizeSeed({ suites, results }, lang))
  })

  app.post('/api/evals/suites', requireScope('admin'), requireOperatorRole, async (req, res) => {
    const schema = z.object({
      id: z.string().max(80).optional(),
      name: z.string().min(2).max(120),
      description: z.string().min(2).max(500),
      targetSkillSlug: z.string().max(120).nullable().optional(),
      prompt: z.string().min(5).max(10_000),
      allowedToolGroups: z.array(z.string().max(40)).optional(),
      maxSteps: z.number().int().min(1).max(20).optional(),
      timeoutMs: z.number().int().min(5_000).max(180_000).optional(),
      assertions: z
        .array(
          z.object({
            kind: z.enum(['tool_called', 'no_tool_errors', 'output_contains', 'output_not_contains', 'file_exists', 'max_tokens']),
            target: z.string().max(300),
            description: z.string().min(2).max(300),
          }),
        )
        .min(1),
    })
    const parsed = schema.safeParse(req.body)
    if (!parsed.success) {
      sendRedactedJson(res, 400, { error: parsed.error.issues[0]?.message ?? 'Nieprawidłowa definicja zestawu testowego.' })
      return
    }
    const suite = await stores.evals.saveSuite(parsed.data)
    if (suite.targetSkillSlug) {
      await stores.graph.addEdge({
        fromKind: 'eval',
        fromId: suite.id,
        toKind: 'skill',
        toId: suite.targetSkillSlug,
        relation: 'validates_skill',
        author: 'operator',
      })
    }
    sendRedactedJson(res, 201, { suite })
  })

  app.delete('/api/evals/suites/:id', requireScope('admin'), requireOperatorRole, async (req, res) => {
    const deleted = await stores.evals.deleteSuite(req.params.id!)
    sendRedactedJson(res, deleted ? 200 : 404, { deleted })
  })

  app.post('/api/evals/suites/:id/run', requireScope('admin'), requireOperatorRole, async (req, res) => {
    const schema = z.object({
      trainingId: z.string().trim().min(1).max(100).optional(),
      skillVersion: z.string().max(20).optional(),
      idempotencyKey: z.string().max(120).optional(),
    })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, { error: 'Nieprawidłowe parametry oceny.' })
      return
    }
    const suite = await stores.evals.getSuite(req.params.id!)
    if (!suite) {
      sendRedactedJson(res, 404, { error: 'Nie znaleziono zestawu ewaluacyjnego.' })
      return
    }
    try {
      const { trainingId, idempotencyKey } = parsed.data
      const training = trainingId ? await stores.teamSkillMatrix.pendingTraining(trainingId) : null
      const skillVersion = parsed.data.skillVersion ?? training?.assignedVersion ?? null
      if (trainingId && (!training || !skillVersion || training.assignedVersion !== skillVersion ||
          training.skillSlug !== suite.targetSkillSlug || !suite.assertions.length ||
          (await stores.skills.read(training.skillSlug, true))?.latestVersion !== skillVersion)) {
        sendRedactedJson(res, 409, { error: 'Wymagane są aktywne szkolenie, zgodna wersja umiejętności i odpowiedni zestaw testów.' })
        return
      }
      const evalLang = resolveServerLang(req.query.lang, req.header('accept-language'))
      const started = await runner.startRun({
        idempotencyKey,
        trainingAssignmentId: trainingId,
        accountingAgentId: training && AGENT_ID_PATTERNS.agent.test(training.agentId) ? training.agentId : undefined,
        lang: evalLang,
        title: `Benchmark: ${suite.name} (${skillVersion ?? 'latest'})`,
        prompt: suite.prompt,
        skillSlug: suite.targetSkillSlug,
        skillVersion,
        evalSuiteId: suite.id,
        allowedToolGroups: suite.allowedToolGroups,
        maxSteps: suite.maxSteps,
        maxDurationMs: suite.timeoutMs,
      })

      if (!started.created) {
        sendRedactedJson(res, 202, { run: started.run, suite })
        return
      }
      // Wait asynchronously and persist evaluation assertions when the run finishes
      void runner
        .waitForCompletion(started.run.id, suite.timeoutMs + 15_000)
        .then(async (completedRun) => {
          const evalRecord = await evaluateRunAgainstSuite(stores, suite, completedRun, evalLang)
          hub.publish('eval_completed', { evalId: evalRecord.id, suiteId: suite.id, passed: evalRecord.passed })
        })
        .catch(() => undefined)

      sendRedactedJson(res, 202, { run: started.run, suite })
    } catch (error) {
      sendRedactedJson(res, 500, { error: describeError(error) })
    }
  })

  // --- Traces, Context Budget & Reflections ---
  app.get('/api/traces', requireScope('traces:read'), async (req, res) => {
    const access = ownerAccessFor(req)
    const sessionId = typeof req.query.sessionId === 'string' && req.query.sessionId ? req.query.sessionId : undefined
    const tool = typeof req.query.tool === 'string' && req.query.tool ? req.query.tool : undefined
    const status = req.query.status === 'ok' || req.query.status === 'error' ? req.query.status : undefined
    // Roadmap P7: one trace id spans a whole request, so the console can show
    // every activity entry under it and filter on it.
    const traceId =
      typeof req.query.traceId === 'string' && /^[0-9a-f]{32}$/i.test(req.query.traceId)
        ? req.query.traceId.toLowerCase()
        : undefined
    const limit = Number.parseInt(String(req.query.limit ?? '200'), 10) || 200

    const [events, handoverList] = await Promise.all([
      stores.traces.read({ sessionId, tool, status, traceId, limit, access }),
      stores.handovers.list(500),
    ])
    const analysis = await stores.traces.analyze(
      { sessionId, tool, status, traceId, limit: 1000, access },
      new Set(handoverList.map((h) => h.sessionId)),
    )
    sendRedactedJson(res, 200, { events, analysis })
  })

  // R519/R520: catalogue schema sizes for recommendations come from the
  // committed tools/list snapshot; when it is absent the registry group table
  // still gives the 397 tool names so never-used still works.
  let toolSchemaCatalogCache: ToolSchemaInfo[] | null = null
  function getToolSchemaCatalog(): ToolSchemaInfo[] {
    if (toolSchemaCatalogCache) return toolSchemaCatalogCache
    const byTool = new Map<string, ToolSchemaInfo>()
    try {
      const snapshot = JSON.parse(
        readFileSync(join(process.cwd(), 'docs', 'proof-agent-ux', 'tools-snapshot.json'), 'utf8'),
      ) as { profiles?: { full?: { tools?: Array<{ name?: unknown; inputSchema?: unknown }> } } }
      const tools = snapshot.profiles?.full?.tools
      if (Array.isArray(tools)) {
        for (const item of tools) {
          const tool = typeof item.name === 'string' ? item.name.trim() : ''
          if (!tool || byTool.has(tool)) continue
          const schemaBytes = Buffer.byteLength(JSON.stringify(item.inputSchema ?? {}), 'utf8')
          byTool.set(tool, { tool, group: toolGroupFor(tool), schemaBytes })
        }
      }
    } catch {
      // Fall back to the registry group table below.
    }
    if (byTool.size === 0) {
      for (const entry of TOOL_GROUPS) {
        for (const tool of entry.tools) {
          if (!byTool.has(tool)) byTool.set(tool, { tool, group: entry.group, schemaBytes: 0 })
        }
      }
    }
    toolSchemaCatalogCache = [...byTool.values()]
    return toolSchemaCatalogCache
  }

  function parseAfterMinutes(raw: unknown): number | undefined {
    if (typeof raw !== 'string' || raw.trim() === '') return undefined
    const parsed = Number(raw)
    if (!Number.isFinite(parsed)) return undefined
    return Math.max(1, Math.min(1440, Math.round(parsed)))
  }

  function taskAgeMinutes(task: ObservabilityTask, nowMs = Date.now()): number {
    const created = Date.parse(task.createdAt)
    if (!Number.isFinite(created)) return 0
    return Math.max(0, Math.round((nowMs - created) / 60_000))
  }

  function withTaskAge(task: ObservabilityTask, nowMs = Date.now()): ObservabilityTask & { ageMinutes: number } {
    return { ...task, ageMinutes: taskAgeMinutes(task, nowMs) }
  }

  const observabilityOtel = otelConfigFrom(stores.config)
  let surfacePinCache: { pin: TaskSurfacePin; readAtMs: number } | null = null

  async function currentTaskSurfacePin(nowMs = Date.now()): Promise<TaskSurfacePin | null> {
    if (surfacePinCache && nowMs - surfacePinCache.readAtMs < 60_000) return surfacePinCache.pin
    const pin = await readSurfacePin(join(consoleRoot(), 'surface-pin.json'))
    if (!pin) return null
    const snapshot: TaskSurfacePin = {
      toolDescriptionsDigest: pin.toolDescriptionsDigest,
      skillsDigest: pin.skillsDigest,
      toolCount: pin.toolCount,
      skillCount: pin.skillCount,
      capturedAt: new Date(nowMs).toISOString(),
    }
    surfacePinCache = { pin: snapshot, readAtMs: nowMs }
    return snapshot
  }

  function ownerLabelForTask(task: ObservabilityTask): string {
    return task.ownerTokenId ? `tok_${task.ownerTokenId.slice(0, 8)}` : 'operator'
  }

  function emitTaskOtel(input: Omit<OtelObservabilityEventInput, 'taskId' | 'ownerLabel'>, task: ObservabilityTask): void {
    if (!observabilityOtel) return
    void emitOtelObservabilityEvent(
      { ...input, taskId: task.id, ownerLabel: ownerLabelForTask(task), atMs: input.atMs ?? Date.now() },
      observabilityOtel,
    ).catch(() => undefined)
  }

  async function recordRegressionEvent(
    task: ObservabilityTask,
    regression: TaskRegressionInput,
    nowMs: number,
  ): Promise<void> {
    await stores.events.record({
      name: 'observability.regression.opened',
      ownerId: task.ownerTokenId,
      ts: new Date(nowMs).toISOString(),
      data: {
        taskId: task.id,
        subject: task.subject,
        trigger: regression.trigger,
        triggers: regression.triggers.join(','),
        windowLabel: regression.windowLabel,
        calls: regression.calls,
        errors: regression.errors,
        surfaceDigest: regression.surfacePin?.toolDescriptionsDigest ?? null,
        surfaceChanged: regression.surfaceChangedSinceAccept,
        measurementId: regression.measurementId,
        link: regression.link,
      },
    }).catch(() => undefined)
    emitTaskOtel({
      name: 'mcp.observability.regression',
      action: 'opened',
      status: 'open',
      trigger: regression.trigger,
      windowLabel: regression.windowLabel ?? undefined,
      surfaceDigest: regression.surfacePin?.toolDescriptionsDigest,
      surfaceChanged: regression.surfaceChangedSinceAccept ?? undefined,
      calls: regression.calls,
      errors: regression.errors,
      atMs: nowMs,
    }, task)
  }

  // R529: bounded daily digest history and effectiveness alert history.
  const digestHistoryFile = join(stores.config.home, 'sla-digest-history.json')
  const effectivenessAlertFile = join(stores.config.home, 'effectiveness-alerts.json')
  const osirisStallAlertFile = join(stores.config.home, 'osiris-stall-alerts.json')
  const MAX_HISTORY_FILE_BYTES = 1_000_000

  async function readSlaDigestHistory(): Promise<Array<{ digest: ReturnType<typeof buildSlaDigest>; sentAt: string; deliveries: number }>> {
    try {
      const info = await stat(digestHistoryFile)
      if (!info.isFile() || info.size > MAX_HISTORY_FILE_BYTES) return []
      const raw = await readTextFile(digestHistoryFile)
      if (!raw) return []
      const parsed = JSON.parse(raw) as { digests?: unknown }
      if (!Array.isArray(parsed.digests)) return []
      return parsed.digests.filter((entry): entry is { digest: ReturnType<typeof buildSlaDigest>; sentAt: string; deliveries: number } => {
        if (!entry || typeof entry !== 'object') return false
        const row = entry as Record<string, unknown>
        return Boolean(row.digest) && typeof row.digest === 'object' && typeof (row.digest as Record<string, unknown>).date === 'string'
      }).slice(-60)
    } catch {
      return []
    }
  }

  async function saveSlaDigestHistory(digest: ReturnType<typeof buildSlaDigest>, nowMs: number, deliveries: number): Promise<void> {
    await withLock(join(stores.config.home, '.locks'), 'sla-digest-history', async () => {
      const history = await readSlaDigestHistory()
      const entry = { digest, sentAt: new Date(nowMs).toISOString(), deliveries }
      const next = history.filter((row) => row.digest.date !== digest.date).concat(entry).slice(-60)
      await writeFileAtomic(digestHistoryFile, `${JSON.stringify({ version: 1, digests: next })}\n`, { mode: 0o600 })
    })
  }

  async function readEffectivenessAlertHistory(): Promise<Array<{ at: string; date: string; eventId: string | null; alert: Record<string, unknown> }>> {
    try {
      const info = await stat(effectivenessAlertFile)
      if (!info.isFile() || info.size > MAX_HISTORY_FILE_BYTES) return []
      const raw = await readTextFile(effectivenessAlertFile)
      if (!raw) return []
      const parsed = JSON.parse(raw) as { alerts?: unknown }
      if (!Array.isArray(parsed.alerts)) return []
      return parsed.alerts.filter((entry): entry is { at: string; date: string; eventId: string | null; alert: Record<string, unknown> } => {
        if (!entry || typeof entry !== 'object') return false
        const row = entry as Record<string, unknown>
        return typeof row.at === 'string' && typeof row.date === 'string' && Boolean(row.alert) && typeof row.alert === 'object'
      }).slice(-50)
    } catch {
      return []
    }
  }

  // R529: emit observability.effectiveness.decline once per UTC day while the
  // sustained-decline alert is active; every emission is kept in bounded history.
  async function maybeEmitEffectivenessAlert(nowMs: number): Promise<{ emitted: boolean; alert: ReturnType<typeof buildRecommendationEffectivenessTimeline>['alert'] | null }> {
    return withLock(join(stores.config.home, '.locks'), 'effectiveness-alerts', async () => {
      const date = new Date(nowMs).toISOString().slice(0, 10)
      let lastAlertDate: string | null = null
      try {
        const raw = await readTextFile(effectivenessAlertFile)
        if (raw && raw.length <= MAX_HISTORY_FILE_BYTES) {
          const parsed = JSON.parse(raw) as { lastAlertDate?: unknown }
          if (typeof parsed.lastAlertDate === 'string') lastAlertDate = parsed.lastAlertDate
        }
      } catch {
        lastAlertDate = null
      }
      const { tasks } = await listTasksWithTrends({ ownerId: null, operator: true }, nowMs)
      const timeline = buildRecommendationEffectivenessTimeline(tasks, { nowMs, days: 30 })
      if (!timeline.alert.active || lastAlertDate === date) return { emitted: false, alert: timeline.alert }
      const recorded = await stores.events.record({
        name: 'observability.effectiveness.decline',
        ownerId: null,
        ts: new Date(nowMs).toISOString(),
        data: {
          date,
          reason: timeline.alert.reason ?? 'sustained_decline',
          recentEffectiveRatePct: timeline.alert.recentEffectiveRatePct,
          previousEffectiveRatePct: timeline.alert.previousEffectiveRatePct,
          dropPct: timeline.alert.dropPct,
          consecutiveDecliningDays: timeline.alert.consecutiveDecliningDays,
          recentRecommendations: timeline.alert.recentRecommendations,
          previousRecommendations: timeline.alert.previousRecommendations,
          detail: timeline.alert.detail,
          link: '/api/observability/effectiveness/alerts',
        },
      }).catch(() => null)
      const eventId = recorded && typeof recorded === 'object' && typeof (recorded as { id?: unknown }).id === 'string'
        ? (recorded as { id: string }).id
        : null
      const history = await readEffectivenessAlertHistory()
      history.push({ at: new Date(nowMs).toISOString(), date, eventId, alert: { ...timeline.alert } })
      await writeFileAtomic(effectivenessAlertFile, `${JSON.stringify({ version: 1, lastAlertDate: date, alerts: history.slice(-50) })}\n`, { mode: 0o600 })
      return { emitted: true, alert: timeline.alert }
    })
  }

  // R527/R528/R529: automatic SLA escalation, snooze reminders, second-level
  // escalation, daily digest, channel delivery and skill catalog diff events.
  async function maybeEmitSlaDigest(nowMs: number): Promise<{ emitted: boolean; digest: ReturnType<typeof buildSlaDigest> | null; deliveries: number; queued: number }> {
    const now = new Date(nowMs)
    const hour = Math.max(0, Math.min(23, stores.config.slaDigestHourUtc))
    if (now.getUTCHours() < hour) return { emitted: false, digest: null, deliveries: 0, queued: 0 }
    const date = now.toISOString().slice(0, 10)
    const stateFile = join(stores.config.home, 'sla-digest-state.json')
    return withLock(join(stores.config.home, '.locks'), 'sla-digest', async () => {
      let lastDate: string | null = null
      try {
        const raw = await readTextFile(stateFile)
        if (raw && raw.length <= 4096) {
          const parsed = JSON.parse(raw) as { lastDigestDate?: unknown }
          if (typeof parsed.lastDigestDate === 'string') lastDate = parsed.lastDigestDate
        }
      } catch {
        lastDate = null
      }
      if (lastDate === date) return { emitted: false, digest: null, deliveries: 0, queued: 0 }
      const tasks = await stores.observabilityTasks.list()
      const digest = buildSlaDigest(tasks, {
        nowMs,
        targetMinutes: 60,
        routes: stores.config.slaRoutes,
      })
      if (digest.openRegressions > 0) {
        await stores.events.record({
          name: 'observability.sla.digest',
          ownerId: null,
          ts: now.toISOString(),
          data: {
            date: digest.date,
            generatedAt: digest.generatedAt,
            targetMinutes: digest.targetMinutes,
            openRegressions: digest.openRegressions,
            breached: digest.breached,
            secondLevel: digest.secondLevel,
            groups: digest.groups.slice(0, 10).map((group) => ({
              key: group.key,
              team: group.team,
              onCall: group.onCall,
              level1Target: group.level1Target,
              level2Target: group.level2Target,
              routedBy: group.routedBy,
              open: group.open,
              breached: group.breached,
              atRisk: group.atRisk,
              secondLevel: group.secondLevel,
              oldestAgeMinutes: group.oldestAgeMinutes,
            })),
          },
        }).catch(() => undefined)
      }
      let queuedCount = 0
      if (digest.openRegressions > 0) {
        for (const group of digest.groups.slice(0, 20)) {
          const resolution = resolveSlaRoute({ team: group.team, onCall: group.onCall }, stores.config.slaRoutes)
          const route = resolution.routeKey ? stores.config.slaRoutes[resolution.routeKey] : null
          if (!resolution.routeKey || !route || route.channels.length === 0) continue
          const queued = await slaDelivery.enqueue(resolution.routeKey, route, 'sla_digest', {
            event: 'sla_digest',
            date: digest.date,
            team: group.team ?? undefined,
            onCall: group.onCall ?? undefined,
            openRegressions: group.open,
            breached: group.breached,
            secondLevel: group.secondLevel,
            target: group.level1Target,
            secondLevelTarget: group.level2Target,
            link: `/api/observability/sla/digests/${digest.date}?format=md`,
          }, nowMs)
          queuedCount += queued.enqueued.length
        }
        const processed = await slaDelivery.processQueue(nowMs, { limit: 10 })
        const digestDelivered = processed.filter((record) => record.event === 'sla_digest' && record.outcome === 'delivered').length
        await saveSlaDigestHistory(digest, nowMs, digestDelivered)
        await writeFileAtomic(stateFile, `${JSON.stringify({ version: 1, lastDigestDate: date })}\n`, { mode: 0o600 })
        return { emitted: true, digest, deliveries: processed.filter((record) => record.outcome === 'delivered').length, queued: queuedCount }
      }
      await writeFileAtomic(stateFile, `${JSON.stringify({ version: 1, lastDigestDate: date })}\n`, { mode: 0o600 })
      return { emitted: false, digest, deliveries: 0, queued: 0 }
    })
  }

  // R530: turn current osiris_* development recommendations into real MCP
  // tasks automatically. Existing tasks for the same recommendation (any
  // status) are kept, so the watch never recreates a dismissed or verified
  // task; accept -> resolve(evidence) -> verify then runs through the normal
  // task loop.
  async function syncOsirisTasks(nowMs: number): Promise<{ created: number; total: number; recommendations: number }> {
    const operatorAccess = { operator: true, ownerId: null }
    const events = await stores.traces.read({ limit: 5000, access: operatorAccess })
    const reports = await stores.observabilityFeedback.list(operatorAccess)
    const model = buildOsirisFeedbackReadModel(events, reports, {
      nowMs,
      windowMinutes: 1440,
      costPerMillionTokensUsd: stores.config.osirisCostPerMillionTokensUsd,
    })
    const existing = await stores.observabilityTasks.list(operatorAccess)
    const existingIds = new Set(existing.map((task) => task.recommendationId))
    const surfacePin = await currentTaskSurfacePin(nowMs)
    let created = 0
    for (const recommendation of model.recommendations) {
      if (existingIds.has(recommendation.id)) continue
      const task = await stores.observabilityTasks.accept({
        recommendationId: recommendation.id,
        kind: recommendation.kind,
        severity: recommendation.severity,
        subjectType: 'tool',
        subject: recommendation.subject,
        group: 'osiris',
        reason: recommendation.reason,
        numbers: { ...recommendation.numbers },
        action: recommendation.action,
        windowMinutes: 1440,
        afterMinutes: 60,
        surfacePin,
      }, null, nowMs)
      created += 1
      existingIds.add(recommendation.id)
      emitTaskOtel({
        name: 'mcp.observability.task',
        action: 'accepted',
        status: task.status,
        effectStatus: 'osiris_auto',
        surfaceDigest: surfacePin?.toolDescriptionsDigest,
        atMs: nowMs,
      }, task)
    }
    return { created, total: existing.length + created, recommendations: model.recommendations.length }
  }

  // R532: read the bounded stall alert history for Call health.
  async function readOsirisStallHistory(limit = 20): Promise<Array<Record<string, unknown>>> {
    try {
      const raw = await readTextFile(osirisStallAlertFile)
      if (!raw || raw.length > MAX_HISTORY_FILE_BYTES) return []
      const parsed = JSON.parse(raw) as { alerts?: unknown }
      if (!Array.isArray(parsed.alerts)) return []
      return parsed.alerts
        .filter((row) => Boolean(row) && typeof row === 'object')
        .slice(-Math.max(1, Math.min(100, limit)))
        .reverse() as Array<Record<string, unknown>>
    } catch {
      return []
    }
  }

  const OSIRIS_STALL_WATCH_MAX_TASKS = 100
  const OSIRIS_STALL_ALERTS_MAX = 100
  const OSIRIS_STALL_ALERT_MAX_AGE_MS = 30 * 24 * 60 * 60_000
  const OSIRIS_STALL_DAILY_KEY_MAX_AGE_MS = 2 * 24 * 60 * 60_000

  async function readOsirisStallHistoryMeta(): Promise<{ trimmedStart: boolean; trimmedAt: string | null }> {
    try {
      const raw = await readTextFile(osirisStallAlertFile)
      if (!raw || raw.length > MAX_HISTORY_FILE_BYTES) return { trimmedStart: false, trimmedAt: null }
      const parsed = JSON.parse(raw) as { trimmedStart?: unknown; trimmedAt?: unknown }
      return {
        trimmedStart: parsed.trimmedStart === true,
        trimmedAt: typeof parsed.trimmedAt === 'string' ? parsed.trimmedAt : null,
      }
    } catch {
      return { trimmedStart: false, trimmedAt: null }
    }
  }

  // R531/R532: alert when an accepted/resolved osiris_* task waits for
  // verification longer than AGENT_ENV_OSIRIS_STALL_MS (default 24h). The first
  // alert goes to the SLA route channels; later UTC days send a daily reminder;
  // after AGENT_ENV_OSIRIS_STALL_LEVEL2_MS the second-level target is paged
  // once. Webhooks keep SLA quiet hours, paging bypasses them. History is
  // bounded and exposed to Call health.
  async function maybeEmitOsirisStalled(
    loop: ReturnType<typeof buildOsirisTaskLoop>,
    nowMs: number,
    stallMs: number,
    level2Ms: number,
  ): Promise<{
    detected: number
    emitted: number
    reminders: number
    escalated: number
    queued: number
    thresholdMinutes: number
    stallThresholdMinutes: number
    level2Minutes: number
    taskIds: string[]
    watched: number
    watchLimit: number
    truncated: boolean
  }> {
    const stalled = loop.tasks.filter((row) => row.stalled)
    const thresholdMinutes = Math.max(1, Math.round(stallMs / 60_000))
    const level2Minutes = Math.max(1, Math.round(level2Ms / 60_000))
    if (stalled.length === 0) {
      return { detected: 0, emitted: 0, reminders: 0, escalated: 0, queued: 0, thresholdMinutes, stallThresholdMinutes: thresholdMinutes, level2Minutes, taskIds: [], watched: 0, watchLimit: OSIRIS_STALL_WATCH_MAX_TASKS, truncated: false }
    }
    return withLock(join(stores.config.home, '.locks'), 'osiris-stall-alerts', async () => {
      const date = new Date(nowMs).toISOString().slice(0, 10)
      const nowIso = new Date(nowMs).toISOString()
      let keys: Record<string, string> = {}
      let tasks: Record<string, { firstAlertAt: string; lastAlertDate: string; level2At: string | null }> = {}
      let alerts: Array<Record<string, unknown>> = []
      let trimmedStart = false
      let trimmedAt: string | null = null
      let trimmedNow = false
      try {
        const raw = await readTextFile(osirisStallAlertFile)
        if (raw && raw.length <= MAX_HISTORY_FILE_BYTES) {
          const parsed = JSON.parse(raw) as { keys?: unknown; tasks?: unknown; alerts?: unknown; trimmedStart?: unknown; trimmedAt?: unknown }
          trimmedStart = parsed.trimmedStart === true
          trimmedAt = typeof parsed.trimmedAt === 'string' ? parsed.trimmedAt : null
          if (parsed.keys && typeof parsed.keys === 'object' && !Array.isArray(parsed.keys)) {
            for (const [key, value] of Object.entries(parsed.keys as Record<string, unknown>).slice(-500)) {
              if (typeof value === 'string') keys[key] = value
            }
          }
          if (parsed.tasks && typeof parsed.tasks === 'object' && !Array.isArray(parsed.tasks)) {
            for (const [key, value] of Object.entries(parsed.tasks as Record<string, unknown>).slice(-200)) {
              if (!value || typeof value !== 'object' || Array.isArray(value)) continue
              const row = value as Record<string, unknown>
              if (typeof row.firstAlertAt === 'string' && typeof row.lastAlertDate === 'string') {
                tasks[key] = {
                  firstAlertAt: row.firstAlertAt,
                  lastAlertDate: row.lastAlertDate,
                  level2At: typeof row.level2At === 'string' ? row.level2At : null,
                }
              }
            }
          }
          if (Array.isArray(parsed.alerts)) {
            alerts = parsed.alerts.filter((row) => Boolean(row) && typeof row === 'object').slice(-100) as Array<Record<string, unknown>>
          }
        }
      } catch {
        keys = {}
        tasks = {}
        alerts = []
      }
      // R534: age/count retention for stall history; trimming is recorded in state.
      const alertCutoff = nowMs - OSIRIS_STALL_ALERT_MAX_AGE_MS
      const keptAlerts = alerts.filter((row) => {
        const at = typeof row.at === 'string' ? Date.parse(row.at) : Number.NaN
        return Number.isFinite(at) && at >= alertCutoff
      })
      if (keptAlerts.length !== alerts.length) trimmedNow = true
      alerts = keptAlerts
      if (alerts.length > OSIRIS_STALL_ALERTS_MAX) {
        alerts = alerts.slice(-OSIRIS_STALL_ALERTS_MAX)
        trimmedNow = true
      }
      let emitted = 0
      let reminders = 0
      let escalated = 0
      let queued = 0
      const taskIds: string[] = []
      const watchBatch = stalled.slice(0, OSIRIS_STALL_WATCH_MAX_TASKS)
      for (const row of watchBatch) {
        const baseKey = `${row.id}:${row.status}`
        let taskState = tasks[baseKey]
        const existing = Boolean(taskState)
        if (!taskState) {
          taskState = { firstAlertAt: nowIso, lastAlertDate: '', level2At: null }
          tasks[baseKey] = taskState
        }
        const resolveRoute = () => {
          const resolution = resolveSlaRoute({ team: row.team, onCall: row.onCall, assignee: row.assignee }, stores.config.slaRoutes)
          const route = resolution.routeKey ? stores.config.slaRoutes[resolution.routeKey] ?? null : null
          return { routeKey: resolution.routeKey, route }
        }
        const enqueueStall = async (
          event: 'osiris_stalled' | 'osiris_stalled_reminder' | 'osiris_stalled_level2',
          level: 1 | 2,
        ): Promise<{ routeKey: string | null; queued: number; outcomes: string[] }> => {
          const { routeKey, route } = resolveRoute()
          if (!routeKey || !route || route.channels.length === 0) return { routeKey, queued: 0, outcomes: [] }
          const enqueued = await slaDelivery.enqueue(routeKey, route, event, {
            event,
            taskId: row.id,
            subject: row.subject,
            team: row.team ?? undefined,
            onCall: row.onCall ?? undefined,
            assignee: row.assignee ?? undefined,
            level,
            target: level === 2 ? route.level2 : route.level1,
            secondLevelTarget: route.level2,
            ageMinutes: row.ageMinutes,
            targetMinutes: level === 2 ? level2Minutes : thresholdMinutes,
            date,
            link: row.link,
          }, nowMs)
          return {
            routeKey,
            queued: enqueued.enqueued.length,
            outcomes: [...enqueued.records.map((record) => record.outcome)],
          }
        }
        const dailyKey = `${baseKey}:${date}`
        if (!keys[dailyKey]) {
          const isReminder = existing && taskState.lastAlertDate !== '' && taskState.lastAlertDate !== date
          const alertKind = isReminder ? 'reminder' : 'initial'
          const event = isReminder ? 'osiris_stalled_reminder' : 'osiris_stalled'
          const recorded = await stores.events.record({
            name: 'observability.osiris.task.stalled',
            ownerId: null,
            ts: nowIso,
            data: {
              date,
              taskId: row.id,
              recommendationId: row.recommendationId,
              kind: row.kind,
              subject: row.subject,
              status: row.status,
              ageMinutes: row.ageMinutes,
              stalledForMinutes: row.ageMinutes,
              thresholdMinutes,
              alertKind,
              reminder: isReminder,
              level: 1,
              link: row.link,
            },
          }).catch(() => null)
          const eventId = recorded && typeof recorded === 'object' && typeof (recorded as { id?: unknown }).id === 'string'
            ? (recorded as { id: string }).id
            : null
          const delivery = await enqueueStall(event, 1)
          queued += delivery.queued
          keys[dailyKey] = nowIso
          if (!taskState.firstAlertAt) taskState.firstAlertAt = nowIso
          taskState.lastAlertDate = date
          alerts.push({
            at: nowIso,
            date,
            taskId: row.id,
            status: row.status,
            kind: row.kind,
            subject: row.subject,
            alertKind,
            level: 1,
            ageMinutes: row.ageMinutes,
            thresholdMinutes,
            eventId,
            routeKey: delivery.routeKey,
            queued: delivery.queued,
            outcomes: delivery.outcomes,
          })
          emitted += 1
          if (isReminder) reminders += 1
          if (!taskIds.includes(row.id)) taskIds.push(row.id)
        }
        const level2Key = `${baseKey}:level2`
        const firstMs = Date.parse(taskState.firstAlertAt)
        if (!keys[level2Key] && Number.isFinite(firstMs) && nowMs - firstMs >= level2Ms) {
          const recorded = await stores.events.record({
            name: 'observability.osiris.task.stalled',
            ownerId: null,
            ts: nowIso,
            data: {
              date,
              taskId: row.id,
              recommendationId: row.recommendationId,
              kind: row.kind,
              subject: row.subject,
              status: row.status,
              ageMinutes: row.ageMinutes,
              stalledForMinutes: row.ageMinutes,
              thresholdMinutes,
              level2Minutes,
              alertKind: 'level2',
              reminder: false,
              level: 2,
              escalationLevel: 2,
              secondLevelTarget: resolveRoute().route?.level2 ?? null,
              link: row.link,
            },
          }).catch(() => null)
          const eventId = recorded && typeof recorded === 'object' && typeof (recorded as { id?: unknown }).id === 'string'
            ? (recorded as { id: string }).id
            : null
          const delivery = await enqueueStall('osiris_stalled_level2', 2)
          queued += delivery.queued
          keys[level2Key] = nowIso
          taskState.level2At = nowIso
          alerts.push({
            at: nowIso,
            date,
            taskId: row.id,
            status: row.status,
            kind: row.kind,
            subject: row.subject,
            alertKind: 'level2',
            level: 2,
            ageMinutes: row.ageMinutes,
            thresholdMinutes,
            level2Minutes,
            eventId,
            routeKey: delivery.routeKey,
            queued: delivery.queued,
            outcomes: delivery.outcomes,
          })
          escalated += 1
          if (!taskIds.includes(row.id)) taskIds.push(row.id)
        }
      }
      // R533: drop alert state for tasks that are no longer stalled so a
      // later regression starts a fresh firstAlertAt/level2 episode.
      const activeBases = new Set(stalled.map((row) => `${row.id}:${row.status}`))
      const keptTasks: typeof tasks = {}
      for (const base of activeBases) {
        if (tasks[base]) keptTasks[base] = tasks[base]!
      }
      tasks = keptTasks
      const keptKeys: Record<string, string> = {}
      const todayUtcMs = Date.parse(`${date}T00:00:00.000Z`)
      for (const [key, value] of Object.entries(keys)) {
        let keep = false
        for (const base of activeBases) {
          if (key === `${base}:level2`) {
            keep = true
            break
          }
          if (key.startsWith(`${base}:`)) {
            const keyDate = key.slice(base.length + 1)
            const keyDateMs = /^\d{4}-\d{2}-\d{2}$/.test(keyDate) ? Date.parse(`${keyDate}T00:00:00.000Z`) : Number.NaN
            keep = !Number.isFinite(keyDateMs) || todayUtcMs - keyDateMs <= OSIRIS_STALL_DAILY_KEY_MAX_AGE_MS
            break
          }
        }
        if (keep) keptKeys[key] = value
        else trimmedNow = true
      }
      if (Object.keys(keptKeys).length !== Object.keys(keys).length) trimmedNow = true
      if (Object.keys(tasks).length !== Object.keys(keptTasks).length) trimmedNow = true
      keys = keptKeys
      const trimmedKeys = Object.fromEntries(Object.entries(keys).slice(-500))
      if (Object.keys(trimmedKeys).length !== Object.keys(keys).length) trimmedNow = true
      const trimmedTasks = Object.fromEntries(Object.entries(tasks).slice(-200))
      if (Object.keys(trimmedTasks).length !== Object.keys(tasks).length) trimmedNow = true
      if (alerts.length > OSIRIS_STALL_ALERTS_MAX) {
        alerts = alerts.slice(-OSIRIS_STALL_ALERTS_MAX)
        trimmedNow = true
      }
      if (trimmedNow) {
        trimmedStart = true
        trimmedAt = nowIso
      }
      const persistedAlerts = alerts.slice(-OSIRIS_STALL_ALERTS_MAX)
      await writeFileAtomic(osirisStallAlertFile, `${JSON.stringify({ version: 1, keys: trimmedKeys, tasks: trimmedTasks, alerts: persistedAlerts, trimmedStart, trimmedAt })}\n`, { mode: 0o600 })
      return {
        detected: stalled.length, emitted, reminders, escalated, queued, thresholdMinutes, stallThresholdMinutes: thresholdMinutes, level2Minutes, taskIds,
        watched: watchBatch.length, watchLimit: OSIRIS_STALL_WATCH_MAX_TASKS, truncated: stalled.length > watchBatch.length,
      }
    })
  }

  // R532: Prometheus/JSON export and the signed audit-chain file for SLA queue
  // metrics. Each export is an Ed25519-signed file under sla-metrics-exports/
  // and one chain entry whose prevHash matches the previous entry hash.
  const slaMetricsExportsDir = join(stores.config.home, 'sla-metrics-exports')
  const slaMetricsChainFile = join(stores.config.home, 'sla-metrics-audit-chain.json')

  interface SlaMetricsChainState {
    entries: Array<Record<string, unknown>>
    trimmedStart: boolean
    firstIndex: number | null
    trimmedAt: string | null
    error: string | null
  }

  async function readSlaMetricsChainState(): Promise<SlaMetricsChainState> {
    const empty: SlaMetricsChainState = { entries: [], trimmedStart: false, firstIndex: null, trimmedAt: null, error: null }
    let raw: string | null
    try {
      raw = await readTextFile(slaMetricsChainFile)
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return empty
      return { ...empty, error: 'chain_file_unreadable' }
    }
    if (!raw) return empty
    if (raw.length > MAX_HISTORY_FILE_BYTES) return { ...empty, error: 'chain_file_too_large' }
    try {
      const parsed = JSON.parse(raw) as { entries?: unknown; trimmedStart?: unknown; firstIndex?: unknown; trimmedAt?: unknown }
      if (!Array.isArray(parsed.entries)) return { ...empty, error: 'chain_file_invalid' }
      const entries = parsed.entries.filter((row) => Boolean(row) && typeof row === 'object' && !Array.isArray(row)) as Array<Record<string, unknown>>
      const firstEntryIndex = typeof entries[0]?.index === 'number' && Number.isInteger(entries[0].index) ? entries[0].index as number : null
      return {
        entries,
        trimmedStart: parsed.trimmedStart === true || (firstEntryIndex !== null && firstEntryIndex > 1),
        firstIndex: typeof parsed.firstIndex === 'number' && Number.isInteger(parsed.firstIndex) ? parsed.firstIndex : firstEntryIndex,
        trimmedAt: typeof parsed.trimmedAt === 'string' ? parsed.trimmedAt : null,
        error: null,
      }
    } catch {
      return { ...empty, error: 'chain_file_invalid' }
    }
  }

  async function pruneSlaExportFiles(keptEntries: Array<Record<string, unknown>>, nowMs: number, options: { apply?: boolean } = {}): Promise<{
    kept: Array<Record<string, unknown>>
    trimmed: boolean
    droppedIds: string[]
    droppedBytes: number
  }> {
    const apply = options.apply !== false
    let files: Array<{ id: string; path: string; size: number; mtimeMs: number }> = []
    try {
      const names = await readdir(slaMetricsExportsDir)
      for (const name of names) {
        const match = /^(slaexp_[a-f0-9]{16})\.json$/.exec(name)
        if (!match) continue
        try {
          const info = await stat(join(slaMetricsExportsDir, name))
          if (info.isFile()) files.push({ id: match[1], path: join(slaMetricsExportsDir, name), size: info.size, mtimeMs: info.mtimeMs })
        } catch { /* file vanished */ }
      }
    } catch { /* directory missing */ }
    let trimmed = false
    const droppedIds: string[] = []
    const failedDeletes = new Set<string>()
    const fileById = new Map(files.map((file) => [file.id, file]))
    const removedIds = new Set<string>()
    const isPresent = (file: { id: string; path: string }): boolean => apply ? existsSync(file.path) : !removedIds.has(file.id)
    const dropFile = async (id: string): Promise<boolean> => {
      if (!id) return false
      const file = fileById.get(id)
      if (!apply) {
        if (!file || removedIds.has(id)) return false
        removedIds.add(id)
        droppedIds.push(id)
        trimmed = true
        return true
      }
      const path = file?.path ?? join(slaMetricsExportsDir, `${id}.json`)
      try {
        await unlink(path)
        droppedIds.push(id)
        trimmed = true
        return true
      } catch (error) {
        return (error as NodeJS.ErrnoException).code === 'ENOENT'
      }
    }
    const referenced = (id: string): boolean => keptEntries.some((entry) => entry.id === id)
    for (const file of files) {
      if (!referenced(file.id) && nowMs - file.mtimeMs > SLA_EXPORT_ORPHAN_MAX_AGE_MS) {
        if (!(await dropFile(file.id))) failedDeletes.add(file.id)
      }
    }
    let kept = [...keptEntries]
    let remaining = files.filter((file) => isPresent(file))
    const totalBytes = (list: typeof remaining): number => list.reduce((sum, file) => sum + file.size, 0)
    let guard = 0
    while ((remaining.length > SLA_EXPORT_FILE_MAX_COUNT || totalBytes(remaining) > SLA_EXPORT_DIR_MAX_BYTES) && remaining.length > 1 && guard < 1000) {
      guard += 1
      const sorted = [...remaining].sort((a, b) => a.mtimeMs - b.mtimeMs || a.id.localeCompare(b.id))
      const oldestOrphan = sorted.find((file) => !kept.some((entry) => entry.id === file.id) && !failedDeletes.has(file.id))
      if (oldestOrphan) {
        // Avoid spinning on a file the process cannot remove.
        if (!(await dropFile(oldestOrphan.id))) failedDeletes.add(oldestOrphan.id)
      } else if (kept.length > 1) {
        let oldestEntry: Record<string, unknown> = kept[0]
        let oldestEntryIndex = typeof kept[0].index === 'number' ? kept[0].index : Number.MAX_SAFE_INTEGER
        for (const entry of kept.slice(1)) {
          const curIndex = typeof entry.index === 'number' ? entry.index : Number.MAX_SAFE_INTEGER
          if (curIndex < oldestEntryIndex) {
            oldestEntry = entry
            oldestEntryIndex = curIndex
          }
        }
        const dropId = typeof oldestEntry.id === 'string' ? oldestEntry.id : ''
        kept = kept.filter((entry) => entry !== oldestEntry)
        if (dropId && !(await dropFile(dropId))) failedDeletes.add(dropId)
        trimmed = true
      } else {
        const target = sorted.find((file) => isPresent(file) && !failedDeletes.has(file.id))
        if (!target) break
        if (!(await dropFile(target.id))) failedDeletes.add(target.id)
      }
      remaining = files.filter((file) => isPresent(file))
    }
    const droppedBytes = [...new Set(droppedIds)].reduce((sum, id) => sum + (fileById.get(id)?.size ?? 0), 0)
    return { kept, trimmed, droppedIds, droppedBytes }
  }

  async function exportSlaMetricsAudit(format: SlaMetricsFormat): Promise<{
    entry: Record<string, unknown>
    file: Record<string, unknown>
  }> {
    const status = await slaDelivery.queueStatus(20)
    return withLock(join(stores.config.home, '.locks'), 'sla-metrics-audit-chain', async () => {
      await ensureDir(slaMetricsExportsDir)
      const chainState = await readSlaMetricsChainState()
      if (chainState.error) throw new Error(`SLA_EXPORT_CHAIN_${chainState.error.toUpperCase()}`)
      let entries = [...chainState.entries]
      let trimmedStart = chainState.trimmedStart
      let trimmedAt = chainState.trimmedAt
      const last = entries[entries.length - 1]
      const index = typeof last?.index === 'number' && Number.isFinite(last.index) ? Math.max(0, Math.trunc(last.index)) + 1 : 1
      const prevHash = typeof last?.entryHash === 'string' && /^[a-f0-9]{64}$/.test(last.entryHash) ? last.entryHash : '0'.repeat(64)
      const createdAt = new Date().toISOString()
      const id = `slaexp_${createHash('sha256').update(`${createdAt}:${format}:${prevHash}`).digest('hex').slice(0, 16)}`
      const { content } = renderSlaMetricsContent(status, format)
      const contentSha256 = createHash('sha256').update(content, 'utf8').digest('hex')
      const signingPayload = slaMetricsSigningPayload({ id, createdAt, format, contentSha256, prevHash })
      const stamp = await stores.snapshots.signCanonicalPayload(signingPayload)
      const relativePath = `sla-metrics-exports/${id}.json`
      const built = buildSlaMetricsExport({
        status,
        format,
        id,
        index,
        createdAt,
        prevHash,
        stamp: { algorithm: 'Ed25519', ...stamp },
        filePath: relativePath,
      })
      const absolutePath = join(slaMetricsExportsDir, `${id}.json`)
      await writeFileAtomic(absolutePath, `${JSON.stringify(built.file, null, 2)}\n`, { mode: 0o600 })
      entries.push(built.chainEntry as unknown as Record<string, unknown>)
      const nowMs = Date.parse(createdAt)
      const trimmed = trimSlaMetricsChain(
        entries as Array<{ id: string; index: number; createdAt: string } & Record<string, unknown>>,
        nowMs,
        { maxEntries: SLA_EXPORT_CHAIN_MAX_ENTRIES, maxAgeMs: SLA_EXPORT_CHAIN_MAX_AGE_MS },
      )
      entries = trimmed.kept as Array<Record<string, unknown>>
      for (const dropped of trimmed.dropped) {
        if (/^slaexp_[a-f0-9]{16}$/.test(dropped.id)) {
          try { await unlink(join(slaMetricsExportsDir, `${dropped.id}.json`)) } catch { /* missing */ }
        }
      }
      const dirPrune = await pruneSlaExportFiles(entries, nowMs)
      entries = dirPrune.kept
      const didTrim = trimmed.trimmed || dirPrune.trimmed
      if (didTrim) {
        trimmedStart = true
        trimmedAt = createdAt
      }
      const firstIndex = typeof entries[0]?.index === 'number' && Number.isInteger(entries[0].index) ? entries[0].index as number : null
      if (firstIndex !== null && firstIndex > 1) trimmedStart = true
      const persisted: Record<string, unknown> = {
        version: 1,
        entries,
        trimmedStart,
        firstIndex,
        trimmedAt,
      }
      await writeFileAtomic(slaMetricsChainFile, `${JSON.stringify(persisted)}\n`, { mode: 0o600 })
      return {
        entry: built.chainEntry as unknown as Record<string, unknown>,
        file: built.file as unknown as Record<string, unknown>,
      }
    })
  }

  const OSIRIS_STALL_ALERT_MAX_AGE_DAYS = 30
  const OSIRIS_STALL_DAILY_KEY_MAX_AGE_DAYS = 2
  const SLA_DELIVERY_MAX_AGE_DAYS = 365
  const SKILL_SYNC_RUN_MAX_AGE_DAYS = 30
  const SKILL_SYNC_BACKOFF_MAX_AGE_DAYS = 7

  function retentionPolicyPreview(): Record<string, unknown> {
    return {
      version: 1,
      slaAuditChain: {
        maxEntries: SLA_EXPORT_CHAIN_MAX_ENTRIES,
        maxAgeDays: Math.round(SLA_EXPORT_CHAIN_MAX_AGE_MS / 86_400_000),
        maxFileBytes: MAX_HISTORY_FILE_BYTES,
      },
      slaMetricsExports: {
        maxFiles: SLA_EXPORT_FILE_MAX_COUNT,
        maxDirBytes: SLA_EXPORT_DIR_MAX_BYTES,
        orphanMaxAgeHours: Math.round(SLA_EXPORT_ORPHAN_MAX_AGE_MS / 3_600_000),
      },
      osirisStallAlerts: {
        maxAlerts: OSIRIS_STALL_ALERTS_MAX,
        maxAlertAgeDays: OSIRIS_STALL_ALERT_MAX_AGE_DAYS,
        maxKeys: 500,
        maxTasks: 200,
        dailyKeyMaxAgeDays: OSIRIS_STALL_DAILY_KEY_MAX_AGE_DAYS,
        watchLimit: OSIRIS_STALL_WATCH_MAX_TASKS,
      },
      slaDeliveries: {
        maxRecords: SLA_DELIVERY_MAX_RECORDS,
        maxHistory: SLA_QUEUE_HISTORY_MAX,
        maxAgeDays: SLA_DELIVERY_MAX_AGE_DAYS,
        maxJobs: SLA_QUEUE_MAX_JOBS,
        maxDeadLetters: SLA_DEAD_LETTER_MAX,
        deadLetterMaxAgeDays: Math.round(SLA_DEAD_LETTER_MAX_AGE_MS / 86_400_000),
        dedupeTtlHours: Math.round(SLA_DELIVERY_DEDUPE_TTL_MS / 3_600_000),
      },
      skillSyncState: {
        maxRuns: SKILL_SYNC_MAX_RUNS,
        maxRunAgeDays: SKILL_SYNC_RUN_MAX_AGE_DAYS,
        maxBackoffs: SKILL_SYNC_MAX_BACKOFFS,
        maxBackoffAgeDays: SKILL_SYNC_BACKOFF_MAX_AGE_DAYS,
        maxBytes: SKILL_SYNC_MAX_STATE_BYTES,
      },
      tasks: {
        maxEntries: TASK_MAX_STORED,
        maxAgeDays: TASK_MAX_AGE_DAYS,
        archiveMaxBytes: stores.config.observabilityTaskArchiveMaxBytes,
        archiveMaxFiles: stores.config.observabilityTaskArchiveMaxFiles,
      },
    }
  }

  function timeBounds(values: Array<number | null | undefined>): { oldestAt: string | null; newestAt: string | null } {
    const finite = values.filter((value): value is number => typeof value === 'number' && Number.isFinite(value))
    if (finite.length === 0) return { oldestAt: null, newestAt: null }
    return { oldestAt: new Date(Math.min(...finite)).toISOString(), newestAt: new Date(Math.max(...finite)).toISOString() }
  }

  async function statFileInfo(path: string): Promise<{ exists: boolean; sizeBytes: number; mtimeMs: number | null }> {
    try {
      const info = await stat(path)
      return { exists: info.isFile(), sizeBytes: info.isFile() ? info.size : 0, mtimeMs: info.isFile() ? info.mtimeMs : null }
    } catch {
      return { exists: false, sizeBytes: 0, mtimeMs: null }
    }
  }

  async function readTasksArchiveStatus(archiveDir: string, limits: { maxBytes: number; maxFiles: number }): Promise<{
    dir: string
    exists: boolean
    files: number
    sizeBytes: number
    entries: number
    oldestAt: string | null
    newestAt: string | null
    limits: { maxBytes: number; maxFiles: number }
    overLimit: boolean
  }> {
    const files = await listTaskArchiveFiles(archiveDir)
    const sizeBytes = files.reduce((sum, file) => sum + file.sizeBytes, 0)
    const entries = files.reduce((sum, file) => sum + file.entries, 0)
    const times = files.map((file) => file.mtimeMs)
    return {
      dir: 'observability-tasks-archive',
      exists: files.length > 0 || existsSync(archiveDir),
      files: files.length,
      sizeBytes,
      entries,
      limits,
      overLimit: files.length > limits.maxFiles || (files.length > 1 && sizeBytes > limits.maxBytes),
      ...timeBounds(times),
    }
  }

  function retentionHealthMetric(used: number, limit: number): { status: 'ok' | 'warn' | 'critical'; used: number; limit: number; percent: number } {
    const percent = limit > 0 ? Math.round((used / limit) * 100) : 0
    return { status: percent >= 100 ? 'critical' : percent >= 80 ? 'warn' : 'ok', used, limit, percent }
  }

  function worstRetentionHealth(statuses: Array<'ok' | 'warn' | 'critical'>): 'ok' | 'warn' | 'critical' {
    return statuses.includes('critical') ? 'critical' : statuses.includes('warn') ? 'warn' : 'ok'
  }

  async function pruneOsirisStallAlerts(nowMs: number, options: { apply?: boolean } = {}): Promise<{
    changed: boolean
    droppedAlerts: number
    droppedKeys: number
    droppedTasks: number
  }> {
    const apply = options.apply !== false
    const raw = await readTextFile(osirisStallAlertFile)
    if (!raw) return { changed: false, droppedAlerts: 0, droppedKeys: 0, droppedTasks: 0 }
    const parsed = JSON.parse(raw) as { keys?: unknown; tasks?: unknown; alerts?: unknown; trimmedStart?: unknown; trimmedAt?: unknown }
    const keys = parsed.keys && typeof parsed.keys === 'object' && !Array.isArray(parsed.keys) ? parsed.keys as Record<string, unknown> : {}
    const tasks = parsed.tasks && typeof parsed.tasks === 'object' && !Array.isArray(parsed.tasks) ? parsed.tasks as Record<string, unknown> : {}
    const alerts = Array.isArray(parsed.alerts) ? parsed.alerts.filter((row) => Boolean(row) && typeof row === 'object' && !Array.isArray(row)) as Array<Record<string, unknown>> : []
    const alertCutoff = nowMs - OSIRIS_STALL_ALERT_MAX_AGE_DAYS * 86_400_000
    const keptAlerts = alerts.filter((row) => {
      const at = typeof row.at === 'string' ? Date.parse(row.at) : Number.NaN
      return Number.isFinite(at) && at >= alertCutoff
    }).slice(-OSIRIS_STALL_ALERTS_MAX)
    const todayUtcMs = Date.parse(`${new Date(nowMs).toISOString().slice(0, 10)}T00:00:00.000Z`)
    const dayCutoff = todayUtcMs - OSIRIS_STALL_DAILY_KEY_MAX_AGE_MS
    const keptKeys: Record<string, unknown> = {}
    for (const [key, value] of Object.entries(keys)) {
      const suffix = key.includes(':') ? key.slice(key.indexOf(':') + 1) : ''
      if (/^\d{4}-\d{2}-\d{2}$/.test(suffix)) {
        const keyMs = Date.parse(`${suffix}T00:00:00.000Z`)
        if (!Number.isFinite(keyMs) || keyMs < dayCutoff) continue
      }
      keptKeys[key] = value
    }
    const trimmedKeys = Object.fromEntries(Object.entries(keptKeys).slice(-500))
    const trimmedTasks = Object.fromEntries(Object.entries(tasks).slice(-200))
    const droppedAlerts = alerts.length - keptAlerts.length
    const droppedKeys = Object.keys(keys).length - Object.keys(trimmedKeys).length
    const droppedTasks = Object.keys(tasks).length - Object.keys(trimmedTasks).length
    const changed = droppedAlerts > 0 || droppedKeys > 0 || droppedTasks > 0
    if (changed && apply) {
      const trimmedAt = new Date(nowMs).toISOString()
      await writeFileAtomic(osirisStallAlertFile, `${JSON.stringify({
        version: 1,
        keys: trimmedKeys,
        tasks: trimmedTasks,
        alerts: keptAlerts,
        trimmedStart: true,
        trimmedAt,
      })}\n`, { mode: 0o600 })
    }
    return { changed, droppedAlerts, droppedKeys, droppedTasks }
  }

  async function readRetentionStatus(): Promise<Record<string, unknown>> {
    const nowMs = Date.now()
    const chainState = await readSlaMetricsChainState()
    const chainStat = await statFileInfo(slaMetricsChainFile)
    const chainTimes = chainState.entries.map((entry) => typeof entry.createdAt === 'string' ? Date.parse(entry.createdAt) : Number.NaN)
    const chain = {
      file: 'sla-metrics-audit-chain.json',
      exists: chainStat.exists,
      sizeBytes: chainStat.sizeBytes,
      entries: chainState.entries.length,
      trimmedStart: chainState.trimmedStart,
      trimmedAt: chainState.trimmedAt,
      firstIndex: chainState.firstIndex,
      ...timeBounds(chainTimes),
      ...(chainState.error ? { error: chainState.error } : {}),
    }
    const chainIds = new Set(chainState.entries.map((entry) => typeof entry.id === 'string' ? entry.id : '').filter(Boolean))
    let exportFiles: Array<{ id: string; sizeBytes: number; mtimeMs: number }> = []
    try {
      const names = await readdir(slaMetricsExportsDir)
      for (const name of names) {
        const match = /^(slaexp_[a-f0-9]{16})\.json$/.exec(name)
        if (!match) continue
        try {
          const info = await stat(join(slaMetricsExportsDir, name))
          if (info.isFile()) exportFiles.push({ id: match[1], sizeBytes: info.size, mtimeMs: info.mtimeMs })
        } catch { /* vanished */ }
      }
    } catch { /* missing directory */ }
    const orphanEntries = exportFiles
      .filter((file) => !chainIds.has(file.id))
      .sort((a, b) => a.mtimeMs - b.mtimeMs || a.id.localeCompare(b.id))
      .map((file) => ({
        id: file.id,
        sizeBytes: file.sizeBytes,
        mtimeAt: new Date(file.mtimeMs).toISOString(),
        ageMs: Math.max(0, nowMs - file.mtimeMs),
        olderThanOrphanMaxAge: nowMs - file.mtimeMs > SLA_EXPORT_ORPHAN_MAX_AGE_MS,
      }))
    const exports = {
      dir: 'sla-metrics-exports',
      exists: exportFiles.length > 0 || existsSync(slaMetricsExportsDir),
      files: exportFiles.length,
      sizeBytes: exportFiles.reduce((sum, file) => sum + file.sizeBytes, 0),
      orphanFiles: orphanEntries.length,
      orphanBytes: orphanEntries.reduce((sum, file) => sum + file.sizeBytes, 0),
      orphans: orphanEntries,
      ...timeBounds(exportFiles.map((file) => file.mtimeMs)),
    }
    let osirisState: Record<string, unknown> = {}
    const osirisStat = await statFileInfo(osirisStallAlertFile)
    if (osirisStat.exists) {
      try {
        const raw = await readTextFile(osirisStallAlertFile)
        if (raw) osirisState = JSON.parse(raw) as Record<string, unknown>
      } catch { osirisState = {} }
    }
    const osirisAlerts = Array.isArray(osirisState.alerts) ? osirisState.alerts.filter((row) => Boolean(row) && typeof row === 'object') as Array<Record<string, unknown>> : []
    const osirisStallAlerts = {
      file: 'osiris-stall-alerts.json',
      exists: osirisStat.exists,
      sizeBytes: osirisStat.sizeBytes,
      alerts: osirisAlerts.length,
      keys: osirisState.keys && typeof osirisState.keys === 'object' && !Array.isArray(osirisState.keys) ? Object.keys(osirisState.keys as Record<string, unknown>).length : 0,
      tasks: osirisState.tasks && typeof osirisState.tasks === 'object' && !Array.isArray(osirisState.tasks) ? Object.keys(osirisState.tasks as Record<string, unknown>).length : 0,
      trimmedStart: osirisState.trimmedStart === true,
      trimmedAt: typeof osirisState.trimmedAt === 'string' ? osirisState.trimmedAt : null,
      ...timeBounds(osirisAlerts.map((row) => typeof row.at === 'string' ? Date.parse(row.at) : Number.NaN)),
    }
    const slaDeliveriesFile = join(stores.config.home, 'sla-deliveries.json')
    const slaStat = await statFileInfo(slaDeliveriesFile)
    let slaState: Record<string, unknown> = {}
    if (slaStat.exists) {
      try {
        const raw = await readTextFile(slaDeliveriesFile)
        if (raw) slaState = JSON.parse(raw) as Record<string, unknown>
      } catch { slaState = {} }
    }
    const slaDeliveriesRows = Array.isArray(slaState.deliveries) ? slaState.deliveries as Array<Record<string, unknown>> : []
    const slaHistoryRows = Array.isArray(slaState.history) ? slaState.history as Array<Record<string, unknown>> : []
    const slaDeliveries = {
      file: 'sla-deliveries.json',
      exists: slaStat.exists,
      sizeBytes: slaStat.sizeBytes,
      deliveries: slaDeliveriesRows.length,
      history: slaHistoryRows.length,
      queue: Array.isArray(slaState.queue) ? slaState.queue.length : 0,
      deadLetters: Array.isArray(slaState.deadLetters) ? slaState.deadLetters.length : 0,
      ...timeBounds([...slaDeliveriesRows, ...slaHistoryRows].map((row) => typeof row.at === 'string' ? Date.parse(row.at) : Number.NaN)),
    }
    const skillFile = join(stores.config.home, 'skill-sync-state.json')
    const skillStat = await statFileInfo(skillFile)
    let skillState: Record<string, unknown> = {}
    if (skillStat.exists) {
      try {
        const raw = await readTextFile(skillFile)
        if (raw) skillState = JSON.parse(raw) as Record<string, unknown>
      } catch { skillState = {} }
    }
    const skillRuns = Array.isArray(skillState.runs) ? skillState.runs as Array<Record<string, unknown>> : []
    const skillSyncState = {
      file: 'skill-sync-state.json',
      exists: skillStat.exists,
      sizeBytes: skillStat.sizeBytes,
      runs: skillRuns.length,
      backoffs: skillState.backoffs && typeof skillState.backoffs === 'object' && !Array.isArray(skillState.backoffs) ? Object.keys(skillState.backoffs as Record<string, unknown>).length : 0,
      ...timeBounds(skillRuns.map((run) => typeof run.startedAt === 'string' ? Date.parse(run.startedAt) : Number.NaN)),
    }
    const tasksFile = join(stores.config.home, 'observability-tasks.json')
    const tasksStat = await statFileInfo(tasksFile)
    let tasksState: Record<string, unknown> = {}
    if (tasksStat.exists) {
      try {
        const raw = await readTextFile(tasksFile)
        if (raw) tasksState = JSON.parse(raw) as Record<string, unknown>
      } catch { tasksState = {} }
    }
    const rawTasks = Array.isArray(tasksState.tasks) ? tasksState.tasks.filter((row) => Boolean(row) && typeof row === 'object') as ObservabilityTask[] : []
    const prunedTasks = pruneObservabilityTasks(rawTasks, nowMs)
    const byOwner: Record<string, number> = {}
    for (const task of prunedTasks.kept) {
      const owner = task.ownerTokenId ?? 'unattributed'
      byOwner[owner] = (byOwner[owner] ?? 0) + 1
    }
    const archiveDir = join(stores.config.home, 'observability-tasks-archive')
    const archive = await readTasksArchiveStatus(archiveDir, {
      maxBytes: stores.config.observabilityTaskArchiveMaxBytes,
      maxFiles: stores.config.observabilityTaskArchiveMaxFiles,
    })
    const tasks = {
      file: 'observability-tasks.json',
      exists: tasksStat.exists,
      sizeBytes: tasksStat.sizeBytes,
      tasks: rawTasks.length,
      retainedTasks: prunedTasks.kept.length,
      trimmedStart: tasksState.trimmedStart === true || prunedTasks.trimmed,
      trimmedAt: prunedTasks.trimmed ? new Date(nowMs).toISOString() : (typeof tasksState.trimmedAt === 'string' ? tasksState.trimmedAt : null),
      byOwner,
      archive,
      ...timeBounds(prunedTasks.kept.map((task) => Date.parse(task.updatedAt) || Date.parse(task.createdAt))),
    }
    const policy = retentionPolicyPreview() as {
      slaAuditChain: { maxEntries: number }
      slaMetricsExports: { maxFiles: number; maxDirBytes: number }
      osirisStallAlerts: { maxAlerts: number; maxKeys: number; maxTasks: number }
      slaDeliveries: { maxRecords: number; maxHistory: number; maxJobs: number; maxDeadLetters: number }
      skillSyncState: { maxRuns: number; maxBackoffs: number }
      tasks: { maxEntries: number; archiveMaxBytes: number; archiveMaxFiles: number }
    }
    const healthStates = {
      chain: {
        entries: retentionHealthMetric(chainState.entries.length, policy.slaAuditChain.maxEntries),
        error: chainState.error,
      },
      exports: {
        files: retentionHealthMetric(exportFiles.length, policy.slaMetricsExports.maxFiles),
        bytes: retentionHealthMetric(exports.sizeBytes, policy.slaMetricsExports.maxDirBytes),
        orphans: { count: exports.orphanFiles, bytes: exports.orphanBytes, old: orphanEntries.filter((file) => file.olderThanOrphanMaxAge).length },
      },
      osirisStallAlerts: {
        alerts: retentionHealthMetric(osirisAlerts.length, policy.osirisStallAlerts.maxAlerts),
        keys: retentionHealthMetric(osirisStallAlerts.keys, policy.osirisStallAlerts.maxKeys),
        tasks: retentionHealthMetric(osirisStallAlerts.tasks, policy.osirisStallAlerts.maxTasks),
      },
      slaDeliveries: {
        deliveries: retentionHealthMetric(slaDeliveriesRows.length, policy.slaDeliveries.maxRecords),
        history: retentionHealthMetric(slaHistoryRows.length, policy.slaDeliveries.maxHistory),
        queue: retentionHealthMetric(slaDeliveries.queue, policy.slaDeliveries.maxJobs),
        deadLetters: retentionHealthMetric(slaDeliveries.deadLetters, policy.slaDeliveries.maxDeadLetters),
      },
      skillSyncState: {
        runs: retentionHealthMetric(skillRuns.length, policy.skillSyncState.maxRuns),
        backoffs: retentionHealthMetric(skillSyncState.backoffs, policy.skillSyncState.maxBackoffs),
      },
      tasks: {
        entries: retentionHealthMetric(prunedTasks.kept.length, policy.tasks.maxEntries),
        archiveFiles: retentionHealthMetric(archive.files, policy.tasks.archiveMaxFiles),
        archiveBytes: retentionHealthMetric(archive.sizeBytes, policy.tasks.archiveMaxBytes),
      },
    }
    const metricList: Array<{ label: string; metric: { status: 'ok' | 'warn' | 'critical'; used: number; limit: number; percent: number } }> = [
      { label: 'chain:entries', metric: healthStates.chain.entries },
      { label: 'exports:files', metric: healthStates.exports.files },
      { label: 'exports:bytes', metric: healthStates.exports.bytes },
      { label: 'osirisStallAlerts:alerts', metric: healthStates.osirisStallAlerts.alerts },
      { label: 'osirisStallAlerts:keys', metric: healthStates.osirisStallAlerts.keys },
      { label: 'osirisStallAlerts:tasks', metric: healthStates.osirisStallAlerts.tasks },
      { label: 'slaDeliveries:deliveries', metric: healthStates.slaDeliveries.deliveries },
      { label: 'slaDeliveries:history', metric: healthStates.slaDeliveries.history },
      { label: 'slaDeliveries:queue', metric: healthStates.slaDeliveries.queue },
      { label: 'slaDeliveries:deadLetters', metric: healthStates.slaDeliveries.deadLetters },
      { label: 'skillSyncState:runs', metric: healthStates.skillSyncState.runs },
      { label: 'skillSyncState:backoffs', metric: healthStates.skillSyncState.backoffs },
      { label: 'tasks:entries', metric: healthStates.tasks.entries },
      { label: 'tasks:archiveFiles', metric: healthStates.tasks.archiveFiles },
      { label: 'tasks:archiveBytes', metric: healthStates.tasks.archiveBytes },
    ]
    const warnings = metricList
      .filter((entry) => entry.metric.status !== 'ok')
      .map((entry) => `${entry.label}:${entry.metric.percent}%`)
    if (healthStates.exports.orphans.old > 0) warnings.push(`exports:orphans:${exports.orphanFiles}`)
    if (chainState.error) warnings.push(`chain:error:${chainState.error}`)
    const healthStatus = chainState.error
      ? 'critical'
      : healthStates.exports.orphans.old > 0 && worstRetentionHealth(metricList.map((entry) => entry.metric.status)) === 'ok'
        ? 'warn'
        : worstRetentionHealth(metricList.map((entry) => entry.metric.status))
    const health = {
      status: healthStatus,
      warnings,
      states: healthStates,
    }
    return {
      generatedAt: new Date(nowMs).toISOString(),
      policy,
      health,
      chain,
      exports,
      osirisStallAlerts,
      slaDeliveries,
      skillSyncState,
      tasks,
    }
  }

  async function evaluateTaskSlaWatchUnlocked(nowMs = Date.now()): Promise<Record<string, unknown>> {
    await stores.observabilityTasks.prune(nowMs).catch(() => null)
    const changes = await stores.observabilityTasks.evaluateSla(nowMs, 60, {
      routes: stores.config.slaRoutes,
      secondLevelMinutes: stores.config.slaSecondLevelMinutes,
    })
    let breached = 0
    let reminded = 0
    let escalatedLevel2 = 0
    let queued = 0
    for (const change of changes) {
      const task = change.task
      if (change.action === 'sla_breached') {
        breached += 1
        await stores.events.record({
          name: 'observability.sla.breached',
          ownerId: task.ownerTokenId,
          ts: new Date(nowMs).toISOString(),
          data: {
            taskId: task.id,
            subject: task.subject,
            subjectType: task.subjectType,
            group: task.group,
            trigger: task.lastRegression?.trigger ?? null,
            regressedAt: change.sla?.regressedAt ?? null,
            dueAt: change.sla?.dueAt ?? null,
            ageMinutes: change.sla?.ageMinutes ?? 0,
            targetMinutes: change.sla?.targetMinutes ?? 60,
            assignee: task.assignee,
            team: task.team,
            onCall: task.onCall,
            escalationLevel: 1,
            escalationTarget: change.escalation?.target ?? task.escalationTarget,
            secondLevelTarget: change.escalation?.level2 ?? task.secondLevelTarget,
            routedBy: change.escalation?.routedBy ?? null,
            link: `/api/observability/tasks/${encodeURIComponent(task.id)}/report`,
          },
        }).catch(() => undefined)
        const routeResolution = resolveSlaRoute(task, stores.config.slaRoutes)
        const route = routeResolution.routeKey ? stores.config.slaRoutes[routeResolution.routeKey] : null
        if (routeResolution.routeKey && route && route.channels.length > 0) {
          const enqueued = await slaDelivery.enqueue(routeResolution.routeKey, route, 'sla_breached', {
            event: 'sla_breached',
            taskId: task.id,
            subject: task.subject,
            group: task.group,
            team: task.team ?? undefined,
            onCall: task.onCall ?? undefined,
            assignee: task.assignee ?? undefined,
            level: 1,
            target: change.escalation?.target ?? task.escalationTarget ?? route.level1,
            secondLevelTarget: change.escalation?.level2 ?? task.secondLevelTarget ?? route.level2,
            ageMinutes: change.sla?.ageMinutes ?? 0,
            targetMinutes: change.sla?.targetMinutes ?? 60,
            dueAt: change.sla?.dueAt ?? undefined,
            link: `/api/observability/tasks/${encodeURIComponent(task.id)}/report`,
          }, nowMs)
          queued += enqueued.enqueued.length
        }
        emitTaskOtel({
          name: 'mcp.observability.task',
          action: 'sla_breached',
          status: task.status,
          trigger: task.lastRegression?.trigger,
          atMs: nowMs,
        }, task)
      } else if (change.action === 'escalated_level2') {
        escalatedLevel2 += 1
        await stores.events.record({
          name: 'observability.sla.escalated',
          ownerId: task.ownerTokenId,
          ts: new Date(nowMs).toISOString(),
          data: {
            taskId: task.id,
            subject: task.subject,
            subjectType: task.subjectType,
            group: task.group,
            trigger: task.lastRegression?.trigger ?? null,
            level: 2,
            target: change.escalation?.target ?? task.secondLevelTarget ?? 'sla-lead',
            escalationTarget: change.escalation?.level1 ?? task.escalationTarget ?? 'oncall',
            secondLevelTarget: change.escalation?.level2 ?? task.secondLevelTarget ?? 'sla-lead',
            routedBy: change.escalation?.routedBy ?? 'fallback',
            ageMinutes: change.sla?.ageMinutes ?? 0,
            secondLevelMinutes: stores.config.slaSecondLevelMinutes,
            assignee: task.assignee,
            team: task.team,
            onCall: task.onCall,
            link: `/api/observability/tasks/${encodeURIComponent(task.id)}/report`,
          },
        }).catch(() => undefined)
        const routeResolution = resolveSlaRoute(task, stores.config.slaRoutes)
        const route = routeResolution.routeKey ? stores.config.slaRoutes[routeResolution.routeKey] : null
        if (routeResolution.routeKey && route && route.channels.length > 0) {
          const enqueued = await slaDelivery.enqueue(routeResolution.routeKey, route, 'escalated_level2', {
            event: 'escalated_level2',
            taskId: task.id,
            subject: task.subject,
            group: task.group,
            team: task.team ?? undefined,
            onCall: task.onCall ?? undefined,
            assignee: task.assignee ?? undefined,
            level: 2,
            target: change.escalation?.target ?? change.escalation?.level2 ?? task.secondLevelTarget ?? route.level2,
            secondLevelTarget: change.escalation?.level2 ?? task.secondLevelTarget ?? route.level2,
            ageMinutes: change.sla?.ageMinutes ?? 0,
            targetMinutes: change.sla?.targetMinutes ?? 60,
            dueAt: change.sla?.dueAt ?? undefined,
            link: `/api/observability/tasks/${encodeURIComponent(task.id)}/report`,
          }, nowMs)
          queued += enqueued.enqueued.length
        }
        emitTaskOtel({
          name: 'mcp.observability.task',
          action: 'escalated_level2',
          status: task.status,
          trigger: task.lastRegression?.trigger,
          atMs: nowMs,
        }, task)
      } else {
        reminded += 1
        emitTaskOtel({
          name: 'mcp.observability.task',
          action: 'reminded',
          status: task.status,
          trigger: task.lastRegression?.trigger,
          atMs: nowMs,
        }, task)
      }
    }
    const digest = await maybeEmitSlaDigest(nowMs)
    const effectiveness = await maybeEmitEffectivenessAlert(nowMs)
    const osirisTasks = await syncOsirisTasks(nowMs)
    const osirisLoop = buildOsirisTaskLoop(await stores.observabilityTasks.list(), { nowMs, stallMs: stores.config.osirisStallMs })
    const osirisStalled = await maybeEmitOsirisStalled(osirisLoop, nowMs, stores.config.osirisStallMs, stores.config.osirisStallLevel2Ms)
    const processed = await slaDelivery.processQueue(nowMs, { limit: 10 })
    const processedDelivered = processed.filter((record) => record.outcome === 'delivered').length
    const queue = await slaDelivery.queueStatus(20)
    return {
      ok: true,
      generatedAt: new Date(nowMs).toISOString(),
      breached,
      reminded,
      escalatedLevel2,
      deliveries: processedDelivered + digest.deliveries,
      queued: queued + digest.queued,
      queue: {
        counts: queue.counts,
        limits: queue.limits,
        metrics: queue.metrics,
        deadLetterAging: queue.deadLetterAging,
        history: queue.history.slice(0, 10),
        oldestQueuedAt: queue.queued[0]?.createdAt ?? null,
        deadLetters: queue.deadLetters.slice(0, 10),
      },
      osirisTasks,
      osirisStalled,
      digestEmitted: digest.emitted,
      digest: digest.digest,
      effectivenessAlert: {
        emitted: effectiveness.emitted,
        active: effectiveness.alert?.active ?? false,
        reason: effectiveness.alert?.reason ?? null,
        dropPct: effectiveness.alert?.dropPct ?? 0,
      },
      changes: changes.map((change) => ({
        action: change.action,
        taskId: change.task.id,
        subject: change.task.subject,
        regressedAt: change.sla?.regressedAt ?? null,
        dueAt: change.sla?.dueAt ?? null,
        ageMinutes: change.sla?.ageMinutes ?? 0,
        state: change.sla?.state ?? null,
        assignee: change.task.assignee,
        team: change.task.team,
        onCall: change.task.onCall,
        escalationLevel: change.task.escalationLevel,
        escalationTarget: change.escalation?.target ?? change.task.escalationTarget,
        secondLevelTarget: change.escalation?.level2 ?? change.task.secondLevelTarget,
        routedBy: change.escalation?.routedBy ?? null,
      })),
    }
  }

  let slaWatchRunning = false

  // R530: backpressure for the long-running SLA watch. A second manual or
  // timer call while a watch is still running gets SLA_WATCH_BUSY (HTTP 409)
  // instead of stacking delivery, digest and task-sync work in parallel.
  async function evaluateTaskSlaWatch(nowMs = Date.now()): Promise<Record<string, unknown>> {
    if (slaWatchRunning) {
      return { ok: false, busy: true, code: 'SLA_WATCH_BUSY', generatedAt: new Date(nowMs).toISOString() }
    }
    slaWatchRunning = true
    try {
      return await evaluateTaskSlaWatchUnlocked(nowMs)
    } finally {
      slaWatchRunning = false
    }
  }

  function queueSummaryRows(tasks: readonly ObservabilityTask[], nowMs: number): Record<string, number> {
    const open = tasks.filter((task) => task.status === 'open')
    const regressed = open.filter((task) => task.regressed)
    const slas = regressed.map((task) => taskQueueSla(task, nowMs)).filter((sla): sla is NonNullable<typeof sla> => sla !== null)
    return {
      open: open.length,
      openRegressions: regressed.length,
      unassigned: regressed.filter((task) => !task.assignee).length,
      teamAssigned: regressed.filter((task) => Boolean(task.team)).length,
      onCallAssigned: regressed.filter((task) => Boolean(task.onCall)).length,
      escalated: regressed.filter((task) => Boolean(task.slaBreachedAt)).length,
      acknowledged: regressed.filter((task) => task.acknowledged).length,
      snoozed: slas.filter((sla) => sla.snoozeActive).length,
      slaOk: slas.filter((sla) => sla.state === 'ok').length,
      slaAtRisk: slas.filter((sla) => sla.state === 'at_risk').length,
      slaBreached: slas.filter((sla) => sla.state === 'breached').length,
    }
  }

  async function evaluateTaskRegressions(
    access: ReturnType<typeof ownerAccessFor>,
    tasks: readonly ObservabilityTask[],
    events: Awaited<ReturnType<typeof stores.traces.read>>,
    reports: Awaited<ReturnType<typeof stores.observabilityFeedback.list>>,
    nowMs: number,
    trendCache?: Map<string, TaskTrend | null>,
  ): Promise<ObservabilityTask[]> {
    const observed = tasks.filter(
      (task) => (task.status === 'resolved' || task.status === 'verified') && task.evidence && task.resolvedAt,
    )
    if (observed.length === 0) return [...tasks]
    let changed = false
    const surfacePin = await currentTaskSurfacePin(nowMs)
    for (const task of observed) {
      let trend: TaskTrend | null
      if (trendCache?.has(task.id)) trend = trendCache.get(task.id) ?? null
      else {
        trend = buildTaskTrend(task, events, reports, { nowMs })
        trendCache?.set(task.id, trend)
      }
      const regression = buildTaskRegression(task, trend, nowMs)
      if (regression) {
        regression.surfacePin = surfacePin
        regression.surfaceChangedSinceAccept = surfacePin && task.acceptedSurfacePin
          ? surfacePin.toolDescriptionsDigest !== task.acceptedSurfacePin.toolDescriptionsDigest
          : null
        const result = await stores.observabilityTasks.reopenResolved(task.id, regression, nowMs)
        if (result.ok) {
          changed = true
          await recordRegressionEvent(result.task, regression, nowMs)
        }
        continue
      }
      if (task.status !== 'resolved') continue
      const verification = buildTaskVerification(task, trend, nowMs)
      if (!verification) continue
      const result = await stores.observabilityTasks.verifyResolved(task.id, verification, nowMs)
      if (result.ok) {
        changed = true
        emitTaskOtel({
          name: 'mcp.observability.task',
          action: 'verified',
          status: 'verified',
          verdict: trend?.verdict,
          effectStatus: trend?.verdict,
          windowLabel: '4x',
          calls: verification.calls,
          errors: verification.errors,
          atMs: nowMs,
        }, result.task)
      }
    }
    return changed ? await stores.observabilityTasks.list(access) : [...tasks]
  }

  async function listTasksWithTrends(
    access: ReturnType<typeof ownerAccessFor>,
    nowMs: number,
    supplied?: {
      events?: Awaited<ReturnType<typeof stores.traces.read>>
      reports?: Awaited<ReturnType<typeof stores.observabilityFeedback.list>>
    },
  ): Promise<{ tasks: ObservabilityTask[]; trendByTask: Map<string, TaskTrend | null> }> {
    let tasks = await stores.observabilityTasks.list(access)
    const needsTrend = tasks.some((task) => task.evidence && task.resolvedAt)
    const trendByTask = new Map<string, TaskTrend | null>()
    if (!needsTrend) return { tasks, trendByTask }
    const events = supplied?.events ?? (await stores.traces.read({ limit: 5000, access }))
    const reports = supplied?.reports ?? (await stores.observabilityFeedback.list(access))
    tasks = await evaluateTaskRegressions(access, tasks, events, reports, nowMs, trendByTask)
    for (const task of tasks) {
      if (!task.evidence || !task.resolvedAt || trendByTask.has(task.id)) continue
      trendByTask.set(task.id, buildTaskTrend(task, events, reports, { nowMs }))
    }
    return { tasks, trendByTask }
  }

  function taskTrendRows(
    tasks: readonly ObservabilityTask[],
    trendByTask: Map<string, TaskTrend | null>,
  ): Array<Record<string, unknown>> {
    const rows: Array<Record<string, unknown>> = []
    for (const task of tasks) {
      const trend = trendByTask.get(task.id)
      if (!trend) continue
      rows.push({
        taskId: task.id,
        recommendationId: task.recommendationId,
        kind: task.kind,
        severity: task.severity,
        subjectType: task.subjectType,
        subject: task.subject,
        group: task.group,
        status: task.status,
        regressed: task.regressed,
        regressionCount: task.regressionCount,
        regressedFrom: task.regressedFrom,
        verified: task.verified,
        verifiedAt: task.verifiedAt,
        lastVerification: task.lastVerification,
        evidenceAt: task.evidence?.recordedAt ?? task.resolvedAt,
        trend,
      })
    }
    return rows
  }

  function taskRegressionRows(tasks: readonly ObservabilityTask[]): Array<Record<string, unknown>> {
    const rows: Array<Record<string, unknown>> = []
    for (const task of tasks) {
      for (const regression of task.regressions) {
        rows.push({
          taskId: task.id,
          recommendationId: task.recommendationId,
          kind: task.kind,
          subject: task.subject,
          group: task.group,
          status: task.status,
          ...regression,
        })
      }
    }
    return rows
  }

  function taskSummaryRows(tasks: readonly ObservabilityTask[]): Array<{ status: string; count: number }> {
    return ['open', 'accepted', 'resolved', 'verified', 'dismissed'].map((status) => ({
      status,
      count: tasks.filter((task) => task.status === status).length,
    }))
  }

  function taskVerifiedRows(tasks: readonly ObservabilityTask[]): Array<Record<string, unknown>> {
    const rows: Array<Record<string, unknown>> = []
    for (const task of tasks) {
      if (!task.verified && task.status !== 'verified') continue
      const verification = task.lastVerification
      rows.push({
        taskId: task.id,
        recommendationId: task.recommendationId,
        kind: task.kind,
        subjectType: task.subjectType,
        subject: task.subject,
        group: task.group,
        status: task.status,
        verified: true,
        verifiedAt: task.verifiedAt ?? verification?.at ?? null,
        measurementId: verification?.measurementId ?? task.verifyMeasurementId ?? null,
        link: verification?.link ?? null,
        windowLabel: verification?.windowLabel ?? '4x',
        calls: verification?.calls ?? 0,
        errors: verification?.errors ?? 0,
        baselineCalls: verification?.baselineCalls ?? 0,
        baselineErrors: verification?.baselineErrors ?? 0,
        baselineErrorRate: verification?.baselineErrorRate ?? 0,
        errorRate: verification?.errorRate ?? 0,
        reductionPct: verification?.reductionPct ?? null,
        verification,
      })
    }
    return rows
  }

  function taskRegressionSummary(tasks: readonly ObservabilityTask[], nowMs: number): Record<string, unknown> {
    const openTasks = tasks.filter((task) => task.status === 'open' && task.regressed && task.lastRegression)
    const rows = openTasks.map((task) => {
      const regression = task.lastRegression!
      const calls = regression.calls
      const errors = regression.errors
      return {
        taskId: task.id,
        recommendationId: task.recommendationId,
        kind: task.kind,
        subjectType: task.subjectType,
        subject: task.subject,
        group: task.group,
        status: task.status,
        regressedAt: task.regressedAt ?? regression.at,
        fromStatus: regression.fromStatus ?? task.regressedFrom ?? 'resolved',
        reason: 'REGRESSED' as const,
        trigger: regression.trigger,
        triggers: regression.triggers,
        surfacePin: regression.surfacePin,
        surfaceChangedSinceAccept: regression.surfaceChangedSinceAccept,
        windowLabel: regression.windowLabel,
        windowStatus: regression.windowStatus,
        calls,
        errors,
        errorRate: calls > 0 ? Math.round((errors / calls) * 1000) / 1000 : 0,
        originalCount: regression.originalCount,
        patternErrors: regression.patternErrors,
        patternRecurrence: regression.patternRecurrence,
        p95Ms: regression.p95Ms,
        baselineP95Ms: regression.baselineP95Ms,
        p95Regression: regression.p95Regression,
        measurementId: regression.measurementId,
        link: regression.link,
        verifiedBefore: (regression.fromStatus ?? task.regressedFrom) === 'verified',
      }
    })
    const oldest = [...rows].sort((a, b) => {
      const aMs = Date.parse(a.regressedAt)
      const bMs = Date.parse(b.regressedAt)
      return (Number.isFinite(aMs) ? aMs : 0) - (Number.isFinite(bMs) ? bMs : 0) || a.taskId.localeCompare(b.taskId)
    })[0] ?? null
    const worst = [...rows].sort((a, b) =>
      b.errorRate - a.errorRate ||
      b.errors - a.errors ||
      Number(b.patternRecurrence) - Number(a.patternRecurrence) ||
      b.calls - a.calls ||
      a.taskId.localeCompare(b.taskId),
    )[0] ?? null
    const fromVerified = rows.filter((row) => row.verifiedBefore).length
    const triggerCounts: Record<string, number> = Object.fromEntries(REGRESSION_TRIGGERS.map((trigger) => [trigger, 0]))
    for (const row of rows) triggerCounts[row.trigger] = (triggerCounts[row.trigger] ?? 0) + 1
    return {
      open: rows.length,
      triggerCounts,
      verified: fromVerified,
      fromVerified,
      fromResolved: rows.length - fromVerified,
      verifiedTasks: tasks.filter((task) => task.verified).length,
      oldest,
      worst,
      generatedAt: new Date(nowMs).toISOString(),
    }
  }

  function collectObservabilityRows(
    events: Awaited<ReturnType<typeof stores.traces.read>>,
    options: {
      windowMinutes?: number
      afterMinutes?: number
      name?: string | null
      group?: string | null
      sort?: string | null
      order?: string | null
    },
  ): { report: ReturnType<typeof buildToolObservability>; rows: ToolObservabilityRow[] } {
    const rows: ToolObservabilityRow[] = []
    let report: ReturnType<typeof buildToolObservability> | null = null
    let offset = 0
    for (let page = 0; page < 50; page += 1) {
      const current = buildToolObservability(events, { ...options, limit: 100, offset })
      if (!report) report = current
      rows.push(...current.tools)
      if (!current.paging.hasMore || current.paging.nextOffset === null) break
      offset = current.paging.nextOffset
    }
    return {
      report: report ?? buildToolObservability(events, { ...options, limit: 100, offset: 0 }),
      rows,
    }
  }

  // R533/R535/R536: shared validation for recommendation filters, cursor and export.
  const RECOMMENDATION_EXPORT_MAX_PAGE_SIZE = 1000
  const RECOMMENDATION_CURSOR_CONTEXT_MESSAGE = 'Kursor rekomendacji nie pasuje do bieżących filtrów ani okna. Odśwież listę.'
  function parseRecommendationFilterQuery(
    query: Record<string, unknown>,
    paging: { limit?: number; offset?: number } = {},
  ): {
    ok: boolean
    code?: string
    name: string | null
    group: string | null
    kind: string | null
    severity: string | null
    dataOnly: boolean
    expand: string | null
    after: string | null
    allowPageSizeChange: boolean
  } {
    const name = typeof query.name === 'string' ? query.name : null
    const group = typeof query.group === 'string' ? query.group : null
    const kind = typeof query.kind === 'string' ? query.kind : null
    const afterRaw = typeof query.after === 'string' ? query.after.trim() : ''
    const base = { name, group, kind, severity: null as string | null, dataOnly: false, expand: null as string | null, after: null as string | null, allowPageSizeChange: false }
    if (kind && !(RECOMMENDATION_KINDS as readonly string[]).includes(kind)) {
      return { ok: false, code: 'INVALID_RECOMMENDATION_KIND', ...base, kind }
    }
    const rawSeverity = typeof query.severity === 'string' ? query.severity.trim().toLowerCase() : ''
    if (rawSeverity && rawSeverity !== 'high' && rawSeverity !== 'medium' && rawSeverity !== 'low') {
      return { ok: false, code: 'INVALID_RECOMMENDATION_SEVERITY', ...base, severity: null }
    }
    const rawDataOnly = typeof query.dataOnly === 'string' ? query.dataOnly.trim().toLowerCase() : ''
    if (rawDataOnly && rawDataOnly !== '1' && rawDataOnly !== 'true' && rawDataOnly !== '0' && rawDataOnly !== 'false') {
      return { ok: false, code: 'INVALID_RECOMMENDATION_DATA_ONLY', ...base, severity: rawSeverity || null }
    }
    const dataOnly = rawDataOnly === '1' || rawDataOnly === 'true'
    const rawExpand = typeof query.expand === 'string' ? query.expand.trim() : ''
    if (rawExpand && rawExpand !== 'never_used') {
      return { ok: false, code: 'INVALID_RECOMMENDATION_EXPAND', ...base, severity: rawSeverity || null, dataOnly }
    }
    const rawAllowPageSizeChange = typeof query.allowPageSizeChange === 'string' ? query.allowPageSizeChange.trim().toLowerCase() : ''
    if (rawAllowPageSizeChange && rawAllowPageSizeChange !== '1' && rawAllowPageSizeChange !== 'true' && rawAllowPageSizeChange !== '0' && rawAllowPageSizeChange !== 'false') {
      return { ok: false, code: 'INVALID_RECOMMENDATION_ALLOW_PAGE_SIZE_CHANGE', ...base, severity: rawSeverity || null, dataOnly }
    }
    const allowPageSizeChange = rawAllowPageSizeChange === '1' || rawAllowPageSizeChange === 'true'
    let after: string | null = null
    if (afterRaw) {
      const parsed = parseRecommendationCursor(afterRaw)
      if (!parsed.ok) return { ok: false, code: 'INVALID_RECOMMENDATION_CURSOR', ...base, severity: rawSeverity || null, dataOnly }
      // R536/R537: filters and window are always bound; v3 also binds limit/offset
      // unless the caller explicitly opts into allowPageSizeChange.
      const contextOptions = {
        windowMinutes: typeof query.windowMinutes === 'string' ? Number(query.windowMinutes) : undefined,
        afterMinutes: parseAfterMinutes(query.afterMinutes),
        name,
        group,
        kind,
        severity: rawSeverity || null,
        dataOnly,
        expand: rawExpand || null,
        cursorLimit: paging.limit,
        cursorOffset: paging.offset,
      }
      if (!recommendationCursorMatchesContext(parsed.cursor, contextOptions, allowPageSizeChange)) {
        return { ok: false, code: 'INVALID_RECOMMENDATION_CURSOR_CONTEXT', ...base, severity: rawSeverity || null, dataOnly }
      }
      after = afterRaw
    }
    return { ok: true, name, group, kind, severity: rawSeverity || null, dataOnly, expand: rawExpand || null, after, allowPageSizeChange }
  }

  function collectRecommendationsForExport(
    events: Awaited<ReturnType<typeof stores.traces.read>>,
    reports: Awaited<ReturnType<typeof stores.observabilityFeedback.list>>,
    options: {
      nowMs?: number
      windowMinutes?: number
      afterMinutes?: number
      name?: string | null
      group?: string | null
      kind?: string | null
      dataOnly?: boolean
      severity?: string | null
      expand?: string | null
      tasks?: readonly ObservabilityTask[]
    },
  ): ReturnType<typeof buildToolRecommendations>['recommendations'] {
    const catalog = getToolSchemaCatalog()
    const all: ReturnType<typeof buildToolRecommendations>['recommendations'] = []
    let offset = 0
    while (true) {
      const current = buildToolRecommendations(events, catalog, {
        ...options,
        expand: options.expand ?? undefined,
        limit: 100,
        offset,
        reports,
        osirisCostPerMillionTokensUsd: stores.config.osirisCostPerMillionTokensUsd,
      })
      all.push(...current.recommendations)
      if (!current.paging.hasMore || current.paging.nextOffset === null) break
      if (current.paging.nextOffset <= offset) break
      offset = current.paging.nextOffset
    }
    return all
  }

  function findRecommendationById(
    id: string,
    events: Awaited<ReturnType<typeof stores.traces.read>>,
    reports: Awaited<ReturnType<typeof stores.observabilityFeedback.list>>,
    options: {
      windowMinutes?: number
      afterMinutes?: number
      nowMs?: number
      tasks?: readonly ObservabilityTask[]
    } = {},
  ): ReturnType<typeof buildToolRecommendations>['recommendations'][number] | null {
    const catalog = getToolSchemaCatalog()
    let offset = 0
    while (true) {
      const current = buildToolRecommendations(events, catalog, {
        ...options,
        expand: 'never_used',
        limit: 100,
        offset,
        reports,
        osirisCostPerMillionTokensUsd: stores.config.osirisCostPerMillionTokensUsd,
      })
      const found = current.recommendations.find((recommendation) => recommendation.id === id)
      if (found) return found
      if (!current.paging.hasMore || current.paging.nextOffset === null) break
      if (current.paging.nextOffset <= offset) break
      offset = current.paging.nextOffset
    }
    return null
  }

  function buildEffectsExport(
    recommendations: ReturnType<typeof buildToolRecommendations>['recommendations'],
    feedbackInsights: ReturnType<typeof buildFeedbackReadModel> | null,
    toolRows: readonly ToolObservabilityRow[],
    windowMinutes: number,
    afterMinutes: number,
  ): {
    window: { windowMinutes: number; afterMinutes: number }
    summary: { total: number; byStatus: Record<string, number> }
    recommendations: Array<Record<string, unknown>>
    patterns: Array<Record<string, unknown>>
    tools: Array<Record<string, unknown>>
    csv: ToolObservabilityCsvEffectRow[]
  } {
    const byStatus: Record<string, number> = Object.fromEntries(EFFECT_STATUSES.map((status) => [status, 0]))
    const csv: ToolObservabilityCsvEffectRow[] = []
    const recommendationRows: Array<Record<string, unknown>> = []
    const patternRows: Array<Record<string, unknown>> = []
    const toolEffectRows: Array<Record<string, unknown>> = []
    for (const recommendation of recommendations) {
      byStatus[recommendation.effect.status] = (byStatus[recommendation.effect.status] ?? 0) + 1
      recommendationRows.push({
        id: recommendation.id,
        kind: recommendation.kind,
        severity: recommendation.severity,
        subjectType: recommendation.subjectType,
        subject: recommendation.subject,
        group: recommendation.group,
        status: recommendation.effect.status,
        baselineAt: recommendation.effect.baselineAt,
        before: recommendation.effect.before,
        after: recommendation.effect.after,
        effect: recommendation.effect,
      })
      csv.push({
        id: recommendation.id,
        scope: 'recommendation',
        kind: recommendation.kind,
        subject: recommendation.subject,
        status: recommendation.effect.status,
        baselineAt: recommendation.effect.baselineAt,
        windowMinutes: recommendation.effect.windowMinutes,
        afterMinutes: recommendation.effect.afterMinutes,
        beforeCalls: recommendation.effect.before.calls,
        beforeErrors: recommendation.effect.before.errors,
        beforeErrorRate: recommendation.effect.before.errorRate,
        beforeP95Ms: recommendation.effect.before.p95Ms,
        afterCalls: recommendation.effect.after.calls,
        afterErrors: recommendation.effect.after.errors,
        afterErrorRate: recommendation.effect.after.errorRate,
        afterP95Ms: recommendation.effect.after.p95Ms,
      })
    }
    for (const pattern of feedbackInsights?.errorPatterns ?? []) {
      byStatus[pattern.effect.status] = (byStatus[pattern.effect.status] ?? 0) + 1
      patternRows.push({
        tool: pattern.tool,
        message: pattern.message,
        count: pattern.count,
        status: pattern.effect.status,
        baselineAt: pattern.effect.baselineAt,
        before: pattern.effect.before,
        after: pattern.effect.after,
        effect: pattern.effect,
      })
      csv.push({
        id: `feedback_error_pattern:${pattern.tool}:${pattern.message}`.slice(0, 180),
        scope: 'pattern',
        kind: 'feedback_error_pattern',
        subject: pattern.tool,
        status: pattern.effect.status,
        baselineAt: pattern.effect.baselineAt,
        windowMinutes: pattern.effect.windowMinutes,
        afterMinutes: pattern.effect.afterMinutes,
        beforeCalls: pattern.effect.before.calls,
        beforeErrors: pattern.effect.before.errors,
        beforeErrorRate: pattern.effect.before.errorRate,
        beforeP95Ms: pattern.effect.before.p95Ms,
        afterCalls: pattern.effect.after.calls,
        afterErrors: pattern.effect.after.errors,
        afterErrorRate: pattern.effect.after.errorRate,
        afterP95Ms: pattern.effect.after.p95Ms,
      })
    }
    for (const row of toolRows) {
      byStatus[row.effect.status] = (byStatus[row.effect.status] ?? 0) + 1
      toolEffectRows.push({
        tool: row.tool,
        group: row.group,
        status: row.effect.status,
        baselineAt: row.effect.baselineAt,
        before: row.effect.before,
        after: row.effect.after,
        effect: row.effect,
      })
      csv.push({
        id: `tool:${row.tool}`,
        scope: 'tool',
        kind: 'tool',
        subject: row.tool,
        status: row.effect.status,
        baselineAt: row.effect.baselineAt,
        windowMinutes: row.effect.windowMinutes,
        afterMinutes: row.effect.afterMinutes,
        beforeCalls: row.effect.before.calls,
        beforeErrors: row.effect.before.errors,
        beforeErrorRate: row.effect.before.errorRate,
        beforeP95Ms: row.effect.before.p95Ms,
        afterCalls: row.effect.after.calls,
        afterErrors: row.effect.after.errors,
        afterErrorRate: row.effect.after.errorRate,
        afterP95Ms: row.effect.after.p95Ms,
      })
    }
    return {
      window: { windowMinutes, afterMinutes },
      summary: { total: recommendations.length + (feedbackInsights?.errorPatterns.length ?? 0) + toolRows.length, byStatus },
      recommendations: recommendationRows,
      patterns: patternRows,
      tools: toolEffectRows,
      csv,
    }
  }

  // R519: tool behaviour read model and per-tool anomaly alerts. Reads the
  // existing owner-scoped trace events; no new store, no new notification
  // channel. Operator sees all, a token sees only its own calls. R520 adds the
  // owner-scoped feedback source quality from the separate feedback store.
  app.get('/api/observability/tools', requireScope('traces:read'), async (req, res) => {
    try {
      const access = ownerAccessFor(req)
      const events = await stores.traces.read({ limit: 5000, access })
      const afterMinutes = parseAfterMinutes(req.query.afterMinutes)
      const report = buildToolObservability(events, {
        windowMinutes: typeof req.query.windowMinutes === 'string' ? Number(req.query.windowMinutes) : undefined,
        afterMinutes,
        name: typeof req.query.name === 'string' ? req.query.name : null,
        group: typeof req.query.group === 'string' ? req.query.group : null,
        sort: typeof req.query.sort === 'string' ? req.query.sort : null,
        order: typeof req.query.order === 'string' ? req.query.order : null,
        limit: typeof req.query.limit === 'string' ? Number(req.query.limit) : undefined,
        offset: typeof req.query.offset === 'string' ? Number(req.query.offset) : undefined,
      })
      const reports = await stores.observabilityFeedback.list(access)
      const nowMs = Date.parse(report.generatedAt)
      const feedback = buildFeedbackReadModel(reports, events, {
        nowMs,
        windowMinutes: report.window.minutes,
        afterMinutes,
      })
      const { tasks: accessibleTasks, trendByTask } = await listTasksWithTrends(access, nowMs, { events, reports })
      sendRedactedJson(res, 200, {
        ok: true,
        ...report,
        feedback,
        taskTrends: taskTrendRows(accessibleTasks, trendByTask),
        regressionSummary: taskRegressionSummary(accessibleTasks, nowMs),
      })
    } catch (error) {
      sendRedactedJson(res, 500, { ok: false, error: describeError(error) })
    }
  })

  // R520/R521: data-driven recommendations per tool and per group. Built from
  // the R519 read model, the committed tool schema snapshot and feedback.
  // R533/R534/R535: ranked recommendation export. CSV and NDJSON stream page
  // by page with no fixed row cap; page/pageSize return a bounded slice and
  // pageSize > 100 is assembled from multiple 100-row pages. `after` is a
  // snapshot cursor; CSV/NDJSON accept it too.
  app.get('/api/observability/recommendations/export', requireScope('traces:read'), async (req, res) => {
    try {
      const rawFormat = typeof req.query.format === 'string' ? req.query.format.trim().toLowerCase() : 'json'
      if (rawFormat !== 'csv' && rawFormat !== 'json' && rawFormat !== 'ndjson') {
        sendRedactedJson(res, 400, { ok: false, code: 'INVALID_RECOMMENDATION_EXPORT_FORMAT', error: 'INVALID_RECOMMENDATION_EXPORT_FORMAT' })
        return
      }
      const rawPageBeforeCursor = typeof req.query.page === 'string' ? req.query.page.trim() : ''
      const rawAfterBeforeCursor = typeof req.query.after === 'string' ? req.query.after.trim() : ''
      if (/^[1-9]\d*$/.test(rawPageBeforeCursor) && rawAfterBeforeCursor) {
        sendRedactedJson(res, 400, { ok: false, code: 'INVALID_RECOMMENDATION_PAGING', error: 'INVALID_RECOMMENDATION_PAGING' })
        return
      }
      const rawContextPageSize = typeof req.query.pageSize === 'string' ? req.query.pageSize.trim() : ''
      const contextPageSize = /^[1-9]\d*$/.test(rawContextPageSize) && Number(rawContextPageSize) <= RECOMMENDATION_EXPORT_MAX_PAGE_SIZE
        ? Number(rawContextPageSize)
        : 100
      const filterParams = parseRecommendationFilterQuery(req.query as Record<string, unknown>, { limit: contextPageSize, offset: 0 })
      if (!filterParams.ok) {
        sendRedactedJson(res, 400, {
          ok: false,
          code: filterParams.code,
          error: filterParams.code,
          ...(filterParams.code === 'INVALID_RECOMMENDATION_CURSOR_CONTEXT' ? { message: RECOMMENDATION_CURSOR_CONTEXT_MESSAGE } : {}),
        })
        return
      }
      const rawPage = typeof req.query.page === 'string' ? req.query.page.trim() : ''
      const rawPageSize = typeof req.query.pageSize === 'string' ? req.query.pageSize.trim() : ''
      if (rawPage && !/^[1-9]\d*$/.test(rawPage)) {
        sendRedactedJson(res, 400, { ok: false, code: 'INVALID_RECOMMENDATION_PAGE', error: 'INVALID_RECOMMENDATION_PAGE' })
        return
      }
      if (rawPageSize && !/^[1-9]\d*$/.test(rawPageSize)) {
        sendRedactedJson(res, 400, { ok: false, code: 'INVALID_RECOMMENDATION_PAGE_SIZE', error: 'INVALID_RECOMMENDATION_PAGE_SIZE' })
        return
      }
      if (rawPage && filterParams.after) {
        sendRedactedJson(res, 400, { ok: false, code: 'INVALID_RECOMMENDATION_PAGING', error: 'INVALID_RECOMMENDATION_PAGING' })
        return
      }
      const parsedPageSize = rawPageSize ? Number(rawPageSize) : 100
      if (parsedPageSize < 1 || parsedPageSize > RECOMMENDATION_EXPORT_MAX_PAGE_SIZE) {
        sendRedactedJson(res, 400, { ok: false, code: 'INVALID_RECOMMENDATION_PAGE_SIZE', error: 'INVALID_RECOMMENDATION_PAGE_SIZE' })
        return
      }
      const page = rawPage ? Number(rawPage) : (rawPageSize && !filterParams.after ? 1 : null)
      if (page !== null && (!Number.isSafeInteger(page) || page < 1)) {
        sendRedactedJson(res, 400, { ok: false, code: 'INVALID_RECOMMENDATION_PAGE', error: 'INVALID_RECOMMENDATION_PAGE' })
        return
      }
      const pageSize = parsedPageSize
      const access = ownerAccessFor(req)
      const events = await stores.traces.read({ limit: 5000, access })
      const fixedNowMs = Date.now()
      // R536: follow-up cursor pages keep the original snapshot time (asOf) in every nextCursor.
      const parsedAfterCursor = filterParams.after ? parseRecommendationCursor(filterParams.after) : null
      const snapshotMs = parsedAfterCursor && parsedAfterCursor.ok ? parsedAfterCursor.cursor.asOf : fixedNowMs
      const afterMinutes = parseAfterMinutes(req.query.afterMinutes)
      const reports = await stores.observabilityFeedback.list(access)
      const { tasks: accessibleTasks } = await listTasksWithTrends(access, fixedNowMs, { events, reports })
      const baseOptions: Parameters<typeof buildToolRecommendations>[2] = {
        nowMs: fixedNowMs,
        windowMinutes: typeof req.query.windowMinutes === 'string' ? Number(req.query.windowMinutes) : undefined,
        afterMinutes,
        name: filterParams.name,
        group: filterParams.group,
        kind: filterParams.kind,
        dataOnly: filterParams.dataOnly,
        severity: filterParams.severity,
        expand: filterParams.expand,
        cursorLimit: pageSize,
        cursorOffset: 0,
        allowPageSizeChange: filterParams.allowPageSizeChange,
        reports,
        tasks: accessibleTasks,
        osirisCostPerMillionTokensUsd: stores.config.osirisCostPerMillionTokensUsd,
      }
      const catalog = getToolSchemaCatalog()
      type RecommendationRow = ReturnType<typeof buildToolRecommendations>['recommendations'][number]
      type RecommendationReport = ReturnType<typeof buildToolRecommendations>
      const buildChunk = (after: string | null, offset: number, limit: number): RecommendationReport =>
        buildToolRecommendations(events, catalog, { ...baseOptions, after, offset, limit: Math.max(1, Math.min(100, limit)) })

      const collectRange = (start: number, count: number): { rows: RecommendationRow[]; total: number; first: RecommendationReport } => {
        const rows: RecommendationRow[] = []
        let offset = start
        let total = 0
        let first: RecommendationReport | null = null
        while (rows.length < count) {
          const chunk = buildChunk(null, offset, count - rows.length)
          if (!first) {
            first = chunk
            total = chunk.paging.total
          }
          rows.push(...chunk.recommendations)
          if (!chunk.paging.hasMore || chunk.paging.nextOffset === null || chunk.paging.nextOffset <= offset || chunk.recommendations.length === 0) break
          offset = chunk.paging.nextOffset
        }
        return { rows: rows.slice(0, count), total, first: first ?? buildChunk(null, start, 1) }
      }

      const collectAfter = (after: string, count: number): { rows: RecommendationRow[]; total: number; consumed: number; first: RecommendationReport; nextCursor: string | null } => {
        const rows: RecommendationRow[] = []
        let token: string | null = after
        let total = 0
        let consumed = 0
        let first: RecommendationReport | null = null
        let nextCursor: string | null = null
        while (token && rows.length < count) {
          const chunk = buildChunk(token, 0, count - rows.length)
          if (!first) {
            first = chunk
            total = chunk.paging.total
            consumed = chunk.paging.offset
          }
          rows.push(...chunk.recommendations)
          nextCursor = chunk.paging.nextCursor
          if (rows.length >= count || !nextCursor || chunk.recommendations.length === 0 || nextCursor === token) break
          token = nextCursor
        }
        return { rows: rows.slice(0, count), total, consumed, first: first ?? buildChunk(after, 0, 1), nextCursor }
      }

      const collectAll = (after: string | null): { rows: RecommendationRow[]; total: number; consumed: number; first: RecommendationReport } => {
        const rows: RecommendationRow[] = []
        let token: string | null = after
        let total = 0
        let consumed = 0
        let first: RecommendationReport | null = null
        while (true) {
          const chunk = buildChunk(token, 0, 100)
          if (!first) {
            first = chunk
            total = chunk.paging.total
            consumed = chunk.paging.offset
          }
          rows.push(...chunk.recommendations)
          const next = chunk.paging.nextCursor
          if (!next || next === token || chunk.recommendations.length === 0) break
          token = next
        }
        return { rows, total, consumed, first: first ?? buildChunk(after, 0, 100) }
      }

      const bounded = page !== null || Boolean(rawPageSize)
      if (bounded) {
        const wantsCursor = page === null && Boolean(filterParams.after)
        const start = page === null ? 0 : (page - 1) * pageSize
        const slice = wantsCursor && filterParams.after
          ? (() => {
              const result = collectAfter(filterParams.after, pageSize)
              const hasMore = result.consumed + result.rows.length < result.total
              const last = result.rows[result.rows.length - 1]
              return {
                rows: result.rows,
                total: result.total,
                consumed: result.consumed,
                first: result.first,
                hasMore,
                nextCursor: hasMore && last ? (() => { const context = recommendationFilterContext(baseOptions); return encodeRecommendationCursor(snapshotMs, recommendationSortKey(last), context.hash, context.limit, context.offset) })() : null,
              }
            })()
          : (() => {
              const result = collectRange(start, pageSize)
              const hasMore = start + result.rows.length < result.total
              const last = result.rows[result.rows.length - 1]
              return {
                rows: result.rows,
                total: result.total,
                consumed: start,
                first: result.first,
                hasMore,
                nextCursor: hasMore && last ? (() => { const context = recommendationFilterContext(baseOptions); return encodeRecommendationCursor(snapshotMs, recommendationSortKey(last), context.hash, context.limit, context.offset) })() : null,
              }
            })()
        const { first, rows, total, consumed, hasMore, nextCursor } = slice
        res.setHeader('X-Total-Count', String(total))
        res.setHeader('X-Returned-Count', String(rows.length))
        res.setHeader('X-Recommendation-Ranking', 'impact,severity,calls')
        res.setHeader('Cache-Control', 'no-store')
        if (page !== null) {
          res.setHeader('X-Page', String(page))
          res.setHeader('X-Page-Size', String(pageSize))
        }
        if (nextCursor) res.setHeader('X-Next-Cursor', nextCursor)
        if (rawFormat === 'ndjson') {
          res.status(200)
            .setHeader('Content-Type', 'application/x-ndjson; charset=utf-8')
            .setHeader('Content-Disposition', `attachment; filename="${page === null ? 'tool-recommendations-cursor' : `tool-recommendations-p${page}`}.ndjson"`)
          const meta = {
            kind: 'meta', format: 'ndjson', ranking: ['impact', 'severity', 'calls'], filters: first.filters,
            total, returned: rows.length, page, pageSize, after: filterParams.after, nextCursor, generatedAt: first.generatedAt,
          }
          res.write(`${JSON.stringify(meta)}\n`)
          for (const rec of rows) res.write(`${JSON.stringify(rec)}\n`)
          res.end()
          return
        }
        if (rawFormat === 'csv') {
          res.status(200)
            .setHeader('Content-Type', 'text/csv; charset=utf-8')
            .setHeader('Content-Disposition', `attachment; filename="${page === null ? 'tool-recommendations-cursor' : `tool-recommendations-p${page}`}.csv"`)
          res.write(RECOMMENDATION_CSV_HEADER)
          res.write(buildRecommendationsCsvRows(rows))
          res.end()
          return
        }
        sendRedactedJson(res, 200, {
          ok: true,
          ...first,
          recommendations: rows,
          paging: {
            limit: pageSize,
            offset: consumed,
            total,
            returned: rows.length,
            hasMore,
            nextOffset: hasMore ? consumed + rows.length : null,
            nextCursor,
            after: filterParams.after,
          },
          export: { format: 'json', page, pageSize, total, returned: rows.length, after: filterParams.after, nextCursor, ranking: ['impact', 'severity', 'calls'] },
        })
        return
      }

      const first = buildChunk(filterParams.after, 0, 100)
      const total = first.paging.total
      const consumed = first.paging.offset
      const returned = Math.max(0, total - consumed)
      res.setHeader('X-Total-Count', String(total))
      res.setHeader('X-Returned-Count', String(returned))
      res.setHeader('X-Recommendation-Ranking', 'impact,severity,calls')
      res.setHeader('Cache-Control', 'no-store')
      if (rawFormat === 'ndjson') {
        res.status(200)
          .setHeader('Content-Type', 'application/x-ndjson; charset=utf-8')
          .setHeader('Content-Disposition', 'attachment; filename="tool-recommendations.ndjson"')
        const meta = {
          kind: 'meta', format: 'ndjson', ranking: ['impact', 'severity', 'calls'], filters: first.filters,
          total, returned, page: null, pageSize: null, after: filterParams.after, nextCursor: null, generatedAt: first.generatedAt,
        }
        res.write(`${JSON.stringify(meta)}\n`)
        let current = first
        let token: string | null = filterParams.after
        while (true) {
          if (res.destroyed) return
          for (const rec of current.recommendations) res.write(`${JSON.stringify(rec)}\n`)
          const next = current.paging.nextCursor
          if (!next || next === token || current.recommendations.length === 0) break
          token = next
          current = buildChunk(next, 0, 100)
        }
        res.end()
        return
      }
      if (rawFormat === 'csv') {
        res.status(200)
          .setHeader('Content-Type', 'text/csv; charset=utf-8')
          .setHeader('Content-Disposition', 'attachment; filename="tool-recommendations.csv"')
        res.write(RECOMMENDATION_CSV_HEADER)
        let current = first
        let token: string | null = filterParams.after
        while (true) {
          if (res.destroyed) return
          if (current.recommendations.length > 0) res.write(buildRecommendationsCsvRows(current.recommendations))
          const next = current.paging.nextCursor
          if (!next || next === token || current.recommendations.length === 0) break
          token = next
          current = buildChunk(next, 0, 100)
        }
        res.end()
        return
      }
      const all = collectAll(filterParams.after)
      sendRedactedJson(res, 200, {
        ok: true,
        ...all.first,
        recommendations: all.rows,
        paging: {
          limit: Math.max(1, total),
          offset: all.consumed,
          total: all.total,
          returned: all.rows.length,
          hasMore: false,
          nextOffset: null,
          nextCursor: null,
          after: filterParams.after,
        },
        export: { format: 'json', page: null, pageSize: null, total: all.total, returned: all.rows.length, after: filterParams.after, nextCursor: null, ranking: ['impact', 'severity', 'calls'] },
      })
    } catch (error) {
      sendRedactedJson(res, 500, { ok: false, error: describeError(error) })
    }
  })

  app.get('/api/observability/recommendations', requireScope('traces:read'), async (req, res) => {
    try {
      const access = ownerAccessFor(req)
      const events = await stores.traces.read({ limit: 5000, access })
      const filterParams = parseRecommendationFilterQuery(req.query as Record<string, unknown>, {
        limit: typeof req.query.limit === 'string' ? Number(req.query.limit) : undefined,
        offset: typeof req.query.offset === 'string' ? Number(req.query.offset) : undefined,
      })
      if (!filterParams.ok) {
        sendRedactedJson(res, 400, {
          ok: false,
          code: filterParams.code,
          error: filterParams.code,
          ...(filterParams.code === 'INVALID_RECOMMENDATION_CURSOR_CONTEXT' ? { message: RECOMMENDATION_CURSOR_CONTEXT_MESSAGE } : {}),
        })
        return
      }
      const reports = await stores.observabilityFeedback.list(access)
      const afterMinutes = parseAfterMinutes(req.query.afterMinutes)
      const nowMs = Date.now()
      const { tasks: accessibleTasks, trendByTask } = await listTasksWithTrends(access, nowMs, { events, reports })
      const report = buildToolRecommendations(events, getToolSchemaCatalog(), {
        nowMs,
        windowMinutes: typeof req.query.windowMinutes === 'string' ? Number(req.query.windowMinutes) : undefined,
        afterMinutes,
        name: filterParams.name,
        group: filterParams.group,
        kind: filterParams.kind,
        dataOnly: filterParams.dataOnly,
        severity: filterParams.severity,
        expand: filterParams.expand,
        after: filterParams.after,
        allowPageSizeChange: filterParams.allowPageSizeChange,
        limit: typeof req.query.limit === 'string' ? Number(req.query.limit) : undefined,
        offset: typeof req.query.offset === 'string' ? Number(req.query.offset) : undefined,
        reports,
        tasks: accessibleTasks,
        osirisCostPerMillionTokensUsd: stores.config.osirisCostPerMillionTokensUsd,
      })
      const feedback = buildFeedbackReadModel(reports, events, {
        nowMs,
        windowMinutes: report.window.minutes,
        afterMinutes,
      })
      sendRedactedJson(res, 200, {
        ok: true,
        ...report,
        feedback,
        taskTrends: taskTrendRows(accessibleTasks, trendByTask),
        regressionSummary: taskRegressionSummary(accessibleTasks, nowMs),
      })
    } catch (error) {
      sendRedactedJson(res, 500, { ok: false, error: describeError(error) })
    }
  })

  // R520/R521: owner-scoped feedback summary, aggregated insights and the list
  // of saved reports with source, windowMinutes, result, tool, limit and offset.
  app.get('/api/observability/feedback', requireScope('traces:read'), async (req, res) => {
    try {
      const access = ownerAccessFor(req)
      const resultRaw = typeof req.query.result === 'string' ? req.query.result.trim().toLowerCase() : ''
      if (resultRaw && resultRaw !== 'ok' && resultRaw !== 'error') {
        sendRedactedJson(res, 400, { ok: false, code: 'FEEDBACK_FILTER_INVALID', error: 'FEEDBACK_FILTER_INVALID' })
        return
      }
      const nowMs = Date.now()
      const sourceRaw = typeof req.query.source === 'string' ? req.query.source.trim() : ''
      let windowMinutes: number | null = null
      if (typeof req.query.windowMinutes === 'string' && req.query.windowMinutes.trim() !== '') {
        const parsed = Number(req.query.windowMinutes)
        if (Number.isFinite(parsed)) windowMinutes = Math.max(1, Math.min(1440, Math.round(parsed)))
      }
      const allReports = await stores.observabilityFeedback.list(access)
      const scopedReports = sourceRaw
        ? allReports.filter((report) => report.source.toLowerCase() === sourceRaw.toLowerCase())
        : allReports
      const events = await stores.traces.read({ limit: 5000, access })
      const afterMinutes = parseAfterMinutes(req.query.afterMinutes)
      const feedback = buildFeedbackReadModel(scopedReports, events, { nowMs, windowMinutes, afterMinutes })
      const list = listFeedbackReports(allReports, {
        nowMs,
        source: sourceRaw || null,
        windowMinutes,
        result: resultRaw || null,
        tool: typeof req.query.tool === 'string' ? req.query.tool : null,
        limit: typeof req.query.limit === 'string' ? Number(req.query.limit) : undefined,
        offset: typeof req.query.offset === 'string' ? Number(req.query.offset) : undefined,
      })
      sendRedactedJson(res, 200, {
        ok: true,
        ...feedback,
        filters: list.filters,
        paging: list.paging,
        reports: list.reports,
      })
    } catch (error) {
      sendRedactedJson(res, 500, { ok: false, error: describeError(error) })
    }
  })

  // R520: accept an external observability report (for example from osiris).
  // Same scope and ownership as /api/traces; bounded size and strict validation.
  app.post('/api/observability/feedback', requireScope('traces:read'), async (req, res) => {
    try {
      const declared = Number.parseInt(String(req.headers['content-length'] ?? ''), 10)
      if (Number.isFinite(declared) && declared > FEEDBACK_MAX_REPORT_BYTES) {
        sendRedactedJson(res, 413, {
          ok: false,
          code: 'FEEDBACK_TOO_LARGE',
          error: `Report is ${declared} bytes; limit is ${FEEDBACK_MAX_REPORT_BYTES}.`,
          limitBytes: FEEDBACK_MAX_REPORT_BYTES,
        })
        return
      }
      const validation = validateFeedbackReport(req.body)
      if (!validation.ok) {
        sendRedactedJson(res, validation.status, { ok: false, code: validation.code, error: validation.message })
        return
      }
      const access = ownerAccessFor(req)
      const ownerTokenId = access.operator ? null : (access.ownerId ?? null)
      const saved = await stores.observabilityFeedback.submit(validation.report, ownerTokenId)
      const reports = await stores.observabilityFeedback.list(access)
      const events = await stores.traces.read({ limit: 5000, access })
      const feedback = buildFeedbackReadModel(reports, events, { nowMs: Date.now(), windowMinutes: 60 })
      sendRedactedJson(res, 201, {
        ok: true,
        format: TOOL_LEARNING_FEEDBACK_FORMAT,
        accepted: true,
        report: { id: saved.id, source: saved.source, receivedAt: saved.receivedAt, calls: saved.calls.length },
        feedback,
      })
    } catch (error) {
      sendRedactedJson(res, 500, { ok: false, error: describeError(error) })
    }
  })

  // R522: recommendation tasks with implementation evidence. Accepting a
  // recommendation creates an owner-scoped task. Resolving it requires a
  // non-empty commit, SHA or description. A token only sees its own tasks;
  // an operator sees every task.
  app.get('/api/observability/tasks', requireScope('traces:read'), async (req, res) => {
    try {
      const access = ownerAccessFor(req)
      const nowMs = Date.now()
      const rawStatus = typeof req.query.status === 'string' ? req.query.status.trim().toLowerCase() : ''
      const statusFilter = ['open', 'accepted', 'resolved', 'verified', 'dismissed'].includes(rawStatus) ? rawStatus : null
      const rawRegressed = typeof req.query.regressed === 'string' ? req.query.regressed.trim().toLowerCase() : ''
      let regressedFilter: boolean | null = null
      if (rawRegressed === '1' || rawRegressed === 'true') regressedFilter = true
      else if (rawRegressed === '0' || rawRegressed === 'false') regressedFilter = false
      const rawVerified = typeof req.query.verified === 'string' ? req.query.verified.trim().toLowerCase() : ''
      const rawTrigger = typeof req.query.trigger === 'string' ? req.query.trigger.trim().toLowerCase() : ''
      const triggerFilter = rawTrigger && (REGRESSION_TRIGGERS as readonly string[]).includes(rawTrigger) ? rawTrigger : null
      let verifiedFilter: boolean | null = null
      if (rawVerified === '1' || rawVerified === 'true') verifiedFilter = true
      else if (rawVerified === '0' || rawVerified === 'false') verifiedFilter = false
      if ((rawStatus && !statusFilter) || (rawRegressed && regressedFilter === null) || (rawVerified && verifiedFilter === null) || (rawTrigger && !triggerFilter)) {
        sendRedactedJson(res, 400, { ok: false, code: 'TASK_FILTER_INVALID', error: 'TASK_FILTER_INVALID' })
        return
      }
      const { tasks: allTasks, trendByTask } = await listTasksWithTrends(access, nowMs)
      const filtered = allTasks.filter((task) => {
        if (statusFilter && task.status !== statusFilter) return false
        if (regressedFilter !== null && task.regressed !== regressedFilter) return false
        if (verifiedFilter !== null && task.verified !== verifiedFilter) return false
        if (triggerFilter && (!task.regressed || (task.lastRegression?.trigger ?? '') !== triggerFilter)) return false
        return true
      })
      const rawLimit = typeof req.query.limit === 'string' ? req.query.limit.trim() : '25'
      const rawOffset = typeof req.query.offset === 'string' ? req.query.offset.trim() : '0'
      if (!/^\d+$/.test(rawLimit) || !/^\d+$/.test(rawOffset)) {
        sendRedactedJson(res, 400, { ok: false, code: 'TASK_PAGING_INVALID', error: 'TASK_PAGING_INVALID' })
        return
      }
      const limit = Math.max(1, Math.min(100, Number.parseInt(rawLimit, 10)))
      const offset = Math.max(0, Number.parseInt(rawOffset, 10))
      const regressionOrder = regressedFilter === true || statusFilter === 'open'
      const ordered = regressionOrder ? sortTasksByRegression(filtered) : filtered
      const paged = ordered.slice(offset, offset + limit)
      const nextOffset = offset + paged.length < ordered.length ? offset + paged.length : null
      const byStatus = Object.fromEntries(['open', 'accepted', 'resolved', 'verified', 'dismissed'].map((status) => [status, 0])) as Record<string, number>
      for (const task of allTasks) byStatus[task.status] = (byStatus[task.status] ?? 0) + 1
      sendRedactedJson(res, 200, {
        ok: true,
        generatedAt: new Date(nowMs).toISOString(),
        filters: { status: statusFilter, regressed: regressedFilter, verified: verifiedFilter, trigger: triggerFilter },
        sort: regressionOrder ? 'worst_regression' : 'newest',
        paging: {
          limit,
          offset,
          total: filtered.length,
          returned: paged.length,
          hasMore: nextOffset !== null,
          nextOffset,
        },
        summary: {
          total: allTasks.length,
          ...byStatus,
          regressed: allTasks.filter((task) => task.regressed).length,
          verifiedTasks: allTasks.filter((task) => task.verified).length,
        },
        regressionSummary: taskRegressionSummary(allTasks, nowMs),
        queue: queueSummaryRows(allTasks, nowMs),
        tasks: paged.map((task) => ({
          ...withTaskAge(task, nowMs),
          sla: taskQueueSla(task, nowMs, 60),
          trend: trendByTask.get(task.id) ?? null,
        })),
      })
    } catch (error) {
      sendRedactedJson(res, 500, { ok: false, error: describeError(error) })
    }
  })

  // R523: link target for an automatic regression measurement. It returns the
  // task, its full post-evidence trend and the requested window measurement.
  app.get('/api/observability/tasks/:id/trend', requireScope('traces:read'), async (req, res) => {
    try {
      const access = ownerAccessFor(req)
      const nowMs = Date.now()
      const id = String(req.params.id ?? '')
      const { tasks, trendByTask } = await listTasksWithTrends(access, nowMs)
      const task = tasks.find((entry) => entry.id === id)
      if (!task) {
        sendRedactedJson(res, 404, { ok: false, code: 'TASK_NOT_FOUND', error: 'TASK_NOT_FOUND' })
        return
      }
      const trend = trendByTask.get(task.id) ?? null
      const requestedMeasurement = typeof req.query.measurement === 'string' ? req.query.measurement : null
      const windows = trend?.windows ?? []
      const measurementWindow = requestedMeasurement
        ? (windows.find((window) => window.measurementId === requestedMeasurement) ?? null)
        : (trend?.regressionWindow ?? windows.find((window) => window.measurementId === trend?.latestMeasurementId) ?? null)
      sendRedactedJson(res, 200, {
        ok: true,
        taskId: task.id,
        measurementId: measurementWindow?.measurementId ?? requestedMeasurement,
        measurement: measurementWindow,
        trend,
        task: { ...withTaskAge(task, nowMs), sla: taskQueueSla(task, nowMs, 60), trend },
      })
    } catch (error) {
      sendRedactedJson(res, 500, { ok: false, error: describeError(error) })
    }
  })

  // R526: one-link investigation bundle with task, measurements, windows,
  // history, proof links and export hashes (JSON or Markdown).
  app.get('/api/observability/tasks/:id/report', requireScope('traces:read'), async (req, res) => {
    try {
      const formatRaw = typeof req.query.format === 'string' ? req.query.format.trim().toLowerCase() : 'json'
      if (formatRaw !== 'json' && formatRaw !== 'md' && formatRaw !== 'markdown') {
        sendRedactedJson(res, 400, { ok: false, code: 'INVALID_REPORT_FORMAT', error: 'INVALID_REPORT_FORMAT' })
        return
      }
      const access = ownerAccessFor(req)
      const nowMs = Date.now()
      const id = String(req.params.id ?? '')
      const { tasks, trendByTask } = await listTasksWithTrends(access, nowMs)
      const task = tasks.find((entry) => entry.id === id)
      if (!task) {
        sendRedactedJson(res, 404, { ok: false, code: 'TASK_NOT_FOUND', error: 'TASK_NOT_FOUND' })
        return
      }
      const trend = trendByTask.get(task.id) ?? null
      const windows = trend?.windows ?? []
      const proofLinks: Array<{ label: string; href: string }> = [
        { label: 'Investigation report (JSON)', href: `/api/observability/tasks/${encodeURIComponent(task.id)}/report?format=json` },
        { label: 'Investigation report (Markdown)', href: `/api/observability/tasks/${encodeURIComponent(task.id)}/report?format=md` },
      ]
      for (const window of windows) {
        proofLinks.push({
          label: `Trend measurement ${window.label}`,
          href: `/api/observability/tasks/${encodeURIComponent(task.id)}/trend?measurement=${encodeURIComponent(window.measurementId)}`,
        })
      }
      if (task.lastRegression) proofLinks.push({ label: `Regression ${task.lastRegression.windowLabel ?? ''}`.trim(), href: task.lastRegression.link })
      if (task.lastVerification) proofLinks.push({ label: `Verification ${task.lastVerification.windowLabel}`, href: task.lastVerification.link })
      proofLinks.push({ label: 'Observability export', href: '/api/observability/export?format=json&tasks=1' })
      const base: Record<string, any> = {
        format: 'mcp-aio-task-investigation-v1',
        generatedAt: new Date(nowMs).toISOString(),
        task: { ...withTaskAge(task, nowMs), sla: taskQueueSla(task, nowMs, 60) },
        measurements: windows,
        windows,
        trend,
        history: task.history,
        regressions: task.regressions,
        proofLinks,
        surfacePin: task.acceptedSurfacePin,
        exportHashes: { algorithm: 'sha256' },
      }
      const jsonDigest = createHash('sha256').update(JSON.stringify(base)).digest('hex')
      const preHashReport = { ...base, exportHashes: { algorithm: 'sha256', json: jsonDigest } }
      const markdownDigest = createHash('sha256').update(renderTaskInvestigationMarkdown(preHashReport)).digest('hex')
      const report = {
        ...base,
        exportHashes: { algorithm: 'sha256', json: jsonDigest, markdown: markdownDigest },
      }
      if (formatRaw === 'md' || formatRaw === 'markdown') {
        const markdown = renderTaskInvestigationMarkdown(report)
        res.setHeader('Content-Type', 'text/markdown; charset=utf-8')
        res.setHeader('Content-Disposition', `inline; filename="task-${task.id}-report.md"`)
        res.send(markdown)
        return
      }
      sendRedactedJson(res, 200, { ok: true, ...report })
    } catch (error) {
      sendRedactedJson(res, 500, { ok: false, error: describeError(error) })
    }
  })

  // R526: queue controls for open regressions: assignee, acknowledge and snooze.
  app.post('/api/observability/tasks/:id/queue', requireScope('traces:read'), async (req, res) => {
    try {
      const body = req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? (req.body as Record<string, unknown>) : {}
      const input: TaskQueueInput = {}
      if ('assignee' in body) {
        if (body.assignee !== null && typeof body.assignee !== 'string') {
          sendRedactedJson(res, 400, { ok: false, code: 'TASK_QUEUE_INVALID', error: 'TASK_QUEUE_INVALID' })
          return
        }
        input.assignee = body.assignee as string | null
      }
      for (const field of ['team', 'onCall'] as const) {
        if (!(field in body)) continue
        const value = body[field]
        if (value !== null && typeof value !== 'string') {
          sendRedactedJson(res, 400, { ok: false, code: 'TASK_QUEUE_INVALID', error: 'TASK_QUEUE_INVALID' })
          return
        }
        input[field] = value as string | null
      }
      if ('acknowledge' in body) {
        if (typeof body.acknowledge !== 'boolean') {
          sendRedactedJson(res, 400, { ok: false, code: 'TASK_QUEUE_INVALID', error: 'TASK_QUEUE_INVALID' })
          return
        }
        input.acknowledge = body.acknowledge
      }
      if ('snoozeMinutes' in body) {
        const value = body.snoozeMinutes
        if (value !== null && (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > 10080)) {
          sendRedactedJson(res, 400, { ok: false, code: 'TASK_QUEUE_INVALID', error: 'TASK_QUEUE_INVALID' })
          return
        }
        input.snoozeMinutes = value as number | null
      }
      if (Object.keys(input).length === 0) {
        sendRedactedJson(res, 400, { ok: false, code: 'TASK_QUEUE_INVALID', error: 'TASK_QUEUE_INVALID' })
        return
      }
      const access = ownerAccessFor(req)
      const nowMs = Date.now()
      const result = await stores.observabilityTasks.queueUpdate(String(req.params.id ?? ''), access, input, nowMs)
      if (!result.ok) {
        const status = result.code === 'TASK_NOT_FOUND' ? 404 : 409
        sendRedactedJson(res, status, { ok: false, code: result.code, error: result.code })
        return
      }
      emitTaskOtel({
        name: 'mcp.observability.task',
        action: result.task.history[result.task.history.length - 1]?.action ?? 'queue',
        status: result.task.status,
        atMs: nowMs,
      }, result.task)
      sendRedactedJson(res, 200, {
        ok: true,
        task: { ...withTaskAge(result.task, nowMs), sla: taskQueueSla(result.task, nowMs, 60) },
        queue: queueSummaryRows(await stores.observabilityTasks.list(access), nowMs),
      })
    } catch (error) {
      sendRedactedJson(res, 500, { ok: false, error: describeError(error) })
    }
  })

  // R527/R528: manual trigger for the SLA watch (same code as the automatic timer).
  // The watch mutates every owner's task and emits system events, so it is operator-only.
  app.post('/api/observability/sla/evaluate', requireScope('traces:read'), requireOperatorRole, async (_req, res) => {
    try {
      const result = await evaluateTaskSlaWatch(Date.now())
      if (result.busy === true) {
        sendRedactedJson(res, 409, result)
        return
      }
      sendRedactedJson(res, 200, result)
    } catch (error) {
      sendRedactedJson(res, 500, { ok: false, error: describeError(error) })
    }
  })

  // R530: SLA delivery queue preview and manual retry (operator only). The
  // preview never exposes channel URLs or payload bodies, only hashes and
  // redacted error text.
  app.get('/api/observability/sla/queue', requireScope('traces:read'), requireOperatorRole, async (req, res) => {
    try {
      const rawLimit = typeof req.query.limit === 'string' ? req.query.limit.trim() : '50'
      if (!/^\d+$/.test(rawLimit)) {
        sendRedactedJson(res, 400, { ok: false, code: 'INVALID_QUEUE_LIMIT', error: 'INVALID_QUEUE_LIMIT' })
        return
      }
      const limit = Math.max(1, Math.min(200, Number.parseInt(rawLimit, 10)))
      const status = await slaDelivery.queueStatus(limit)
      sendRedactedJson(res, 200, {
        ok: true,
        generatedAt: status.generatedAt,
        counts: status.counts,
        limits: status.limits,
        metrics: status.metrics,
        deadLetterAging: status.deadLetterAging,
        history: status.history,
        paging: { limit, queued: status.queued.length, deadLetters: status.deadLetters.length },
        queued: status.queued.slice(0, limit),
        deadLetters: status.deadLetters.slice(0, limit),
      })
    } catch (error) {
      sendRedactedJson(res, 500, { ok: false, error: describeError(error) })
    }
  })

  // R532: SLA queue metrics in Prometheus text or JSON form (operator only).
  app.get('/api/observability/sla/queue/metrics', requireScope('traces:read'), requireOperatorRole, async (req, res) => {
    try {
      const rawFormat = typeof req.query.format === 'string' ? req.query.format.trim().toLowerCase() : 'json'
      const format: SlaMetricsFormat | null =
        rawFormat === 'json' ? 'json'
          : rawFormat === 'prometheus' || rawFormat === 'prom' ? 'prometheus'
            : null
      if (!format) {
        sendRedactedJson(res, 400, { ok: false, code: 'INVALID_SLA_METRICS_FORMAT', error: 'INVALID_SLA_METRICS_FORMAT' })
        return
      }
      const status = await slaDelivery.queueStatus(20)
      const rendered = renderSlaMetricsContent(status, format)
      res.status(200)
        .setHeader('Content-Type', rendered.contentType)
        .setHeader('Cache-Control', 'no-store')
        .send(rendered.content)
    } catch (error) {
      sendRedactedJson(res, 500, { ok: false, error: describeError(error) })
    }
  })

  // R532: write a signed metrics export file and append it to the audit chain.
  app.post('/api/observability/sla/queue/metrics/export', requireScope('traces:read'), requireOperatorRole, async (req, res) => {
    try {
      const body = req.body && typeof req.body === 'object' ? req.body as Record<string, unknown> : {}
      const rawFormat = typeof body.format === 'string' ? body.format.trim().toLowerCase() : 'json'
      const format: SlaMetricsFormat | null =
        rawFormat === 'json' ? 'json'
          : rawFormat === 'prometheus' || rawFormat === 'prom' ? 'prometheus'
            : null
      if (!format) {
        sendRedactedJson(res, 400, { ok: false, code: 'INVALID_SLA_METRICS_FORMAT', error: 'INVALID_SLA_METRICS_FORMAT' })
        return
      }
      const result = await exportSlaMetricsAudit(format)
      sendRedactedJson(res, 201, { ok: true, export: result.entry, file: result.file })
    } catch (error) {
      sendRedactedJson(res, 500, { ok: false, error: describeError(error) })
    }
  })

  // R535: retention status for long-running operator state files.
  app.get('/api/observability/retention', requireScope('traces:read'), requireOperatorRole, async (req, res) => {
    try {
      const status = await readRetentionStatus()
      sendRedactedJson(res, 200, { ok: true, ...status })
    } catch (error) {
      sendRedactedJson(res, 500, { ok: false, error: describeError(error) })
    }
  })

  // R536: operator-triggered retention prune. dryRun is the default; a real run
  // writes only after each state computes its plan and records who did what.
  app.post('/api/observability/retention/prune', requireScope('traces:read'), requireOperatorRole, async (req, res) => {
    try {
      const body = req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body as Record<string, unknown> : {}
      if (body.dryRun !== undefined && typeof body.dryRun !== 'boolean') {
        sendRedactedJson(res, 400, { ok: false, code: 'INVALID_RETENTION_PRUNE_DRY_RUN', error: 'INVALID_RETENTION_PRUNE_DRY_RUN' })
        return
      }
      const dryRun = body.dryRun !== false
      const caller = (req as Request & { caller?: AuthenticatedCaller }).caller
      const actor = caller?.label ?? 'operator'
      const actorTokenId = caller?.tokenId ?? null
      const nowMs = Date.now()
      const actions: Record<string, Record<string, unknown>> = {}
      try {
        const chainResult = await withLock(join(stores.config.home, '.locks'), 'sla-metrics-audit-chain', async () => {
          const chainState = await readSlaMetricsChainState()
          if (chainState.error) throw new Error(`SLA_EXPORT_CHAIN_${chainState.error.toUpperCase()}`)
          const chainEntries = chainState.entries as Array<Record<string, unknown> & { id: string; index: number; createdAt: string }>
          const trimmed = trimSlaMetricsChain(chainEntries, nowMs, {
            maxEntries: SLA_EXPORT_CHAIN_MAX_ENTRIES,
            maxAgeMs: SLA_EXPORT_CHAIN_MAX_AGE_MS,
          })
          const files = await pruneSlaExportFiles(trimmed.kept, nowMs, { apply: !dryRun })
          const entriesDropped = chainState.entries.length - files.kept.length
          const chainChanged = trimmed.trimmed || entriesDropped > 0
          let trimmedStart = chainState.trimmedStart
          let firstIndex = chainState.firstIndex
          let trimmedAt = chainState.trimmedAt
          if (chainChanged) {
            trimmedStart = true
            const firstKept = files.kept[0]?.index
            if (typeof firstKept === 'number' && Number.isInteger(firstKept)) firstIndex = firstKept
            trimmedAt = new Date(nowMs).toISOString()
            if (!dryRun) {
              const persisted = { version: 1, entries: files.kept, trimmedStart, firstIndex, trimmedAt }
              await writeFileAtomic(slaMetricsChainFile, `${JSON.stringify(persisted)}\n`, { mode: 0o600 })
            }
          }
          return {
            changed: chainChanged || files.trimmed,
            droppedEntries: entriesDropped,
            keptEntries: files.kept.length,
            droppedFiles: files.droppedIds.length,
            droppedFileIds: files.droppedIds,
            droppedBytes: files.droppedBytes,
            trimmedStart,
            firstIndex: firstIndex ?? null,
            trimmedAt,
          }
        })
        actions.chain = {
          applied: !dryRun,
          changed: chainResult.changed,
          droppedEntries: chainResult.droppedEntries,
          keptEntries: chainResult.keptEntries,
          trimmedStart: chainResult.trimmedStart,
          firstIndex: chainResult.firstIndex,
          trimmedAt: chainResult.trimmedAt,
        }
        actions.exports = {
          applied: !dryRun,
          changed: chainResult.droppedFiles > 0,
          droppedFiles: chainResult.droppedFiles,
          droppedFileIds: chainResult.droppedFileIds,
          droppedBytes: chainResult.droppedBytes,
        }
      } catch (error) {
        const message = describeError(error)
        actions.chain = { applied: !dryRun, changed: false, error: message }
        actions.exports = { applied: !dryRun, changed: false, error: message }
      }
      try {
        const result = await pruneOsirisStallAlerts(nowMs, { apply: !dryRun })
        actions.osirisStallAlerts = { applied: !dryRun, ...result }
      } catch (error) {
        actions.osirisStallAlerts = { applied: !dryRun, changed: false, error: describeError(error) }
      }
      try {
        const result = await slaDelivery.pruneRetention(nowMs, { dryRun })
        actions.slaDeliveries = { applied: !dryRun, ...result }
      } catch (error) {
        actions.slaDeliveries = { applied: !dryRun, changed: false, error: describeError(error) }
      }
      try {
        const result = await skillSync.pruneRetention(nowMs, { dryRun })
        actions.skillSyncState = { applied: !dryRun, ...result }
      } catch (error) {
        actions.skillSyncState = { applied: !dryRun, changed: false, error: describeError(error) }
      }
      try {
        const result = await stores.observabilityTasks.prune(nowMs, { dryRun })
        const rotatedFiles = result.archiveRotations.reduce((sum, rotation) => sum + rotation.removedFiles.length, 0)
        actions.tasks = {
          applied: !dryRun,
          changed: result.trimmed || result.archived > 0 || result.archiveRotations.length > 0,
          dropped: result.dropped,
          trimmed: result.trimmed,
          archived: result.archived,
          archiveFile: result.archiveFile,
          archiveRotations: result.archiveRotations.length,
          archiveRotatedFiles: rotatedFiles,
        }
      } catch (error) {
        actions.tasks = { applied: !dryRun, changed: false, error: describeError(error) }
      }
      const status = await readRetentionStatus()
      const errors = Object.entries(actions).filter(([, action]) => typeof action.error === 'string').map(([state]) => state)
      const changedStates = Object.entries(actions)
        .filter(([, action]) => action.changed === true)
        .map(([state]) => state)
      const at = new Date(nowMs).toISOString()
      let event: { id?: string } | null = null
      try {
        event = await stores.events.record({
          name: 'observability.retention.pruned',
          ownerId: null,
          ts: at,
          data: {
            actor,
            actorTokenId,
            dryRun,
            changedStates: changedStates.join(',') || 'none',
            droppedEntries: Number(actions.chain?.droppedEntries ?? 0),
            droppedFiles: Number(actions.exports?.droppedFiles ?? 0),
            droppedAlerts: Number(actions.osirisStallAlerts?.droppedAlerts ?? 0),
            droppedDeliveries: Number(actions.slaDeliveries?.droppedDeliveries ?? 0),
            droppedRuns: Number(actions.skillSyncState?.droppedRuns ?? 0),
            droppedTasks: Number(actions.tasks?.dropped ?? 0),
            archivedTasks: Number(actions.tasks?.archived ?? 0),
            archiveRotations: Number(actions.tasks?.archiveRotations ?? 0),
            archiveRotatedFiles: Number(actions.tasks?.archiveRotatedFiles ?? 0),
            orphanFiles: status.exports ? (status.exports as { orphanFiles?: number }).orphanFiles ?? 0 : 0,
            errorStates: errors.join(',') || 'none',
          },
        })
      } catch { event = null }
      sendRedactedJson(res, 200, {
        ok: errors.length === 0,
        dryRun,
        generatedAt: at,
        actor: { label: actor, tokenId: actorTokenId, role: 'admin' },
        actions,
        orphans: (status.exports as { orphans?: unknown }).orphans ?? [],
        health: status.health,
        audit: {
          recorded: Boolean(event),
          eventId: event?.id ?? null,
          event: 'observability.retention.pruned',
          at,
          actor,
          dryRun,
          changedStates,
        },
        retention: status,
      })
    } catch (error) {
      sendRedactedJson(res, 500, { ok: false, error: describeError(error) })
    }
  })

  function parseRetentionTimeValue(raw: unknown): { ok: true; ms: number | null } | { ok: false } {
    if (raw === undefined || raw === null) return { ok: true, ms: null }
    if (typeof raw === 'number') return Number.isFinite(raw) && raw >= 0 ? { ok: true, ms: Math.trunc(raw) } : { ok: false }
    if (typeof raw !== 'string') return { ok: false }
    const trimmed = raw.trim()
    if (!trimmed) return { ok: true, ms: null }
    if (/^\d+$/.test(trimmed)) {
      const numeric = Number(trimmed)
      return Number.isSafeInteger(numeric) ? { ok: true, ms: numeric } : { ok: false }
    }
    const parsed = Date.parse(trimmed)
    return Number.isFinite(parsed) ? { ok: true, ms: parsed } : { ok: false }
  }

  // R537: filtered read of archived tasks (operator only, newest first).
  app.get('/api/observability/retention/tasks-archive', requireScope('traces:read'), requireOperatorRole, async (req, res) => {
    try {
      const fromParsed = parseRetentionTimeValue(req.query.from)
      const toParsed = parseRetentionTimeValue(req.query.to)
      const rawOwner = typeof req.query.owner === 'string' ? req.query.owner.trim() : ''
      const rawLimit = typeof req.query.limit === 'string' ? req.query.limit.trim() : ''
      const rawOffset = typeof req.query.offset === 'string' ? req.query.offset.trim() : ''
      if (!fromParsed.ok || !toParsed.ok || rawOwner.length > 120 || (fromParsed.ms !== null && toParsed.ms !== null && fromParsed.ms > toParsed.ms)) {
        sendRedactedJson(res, 400, { ok: false, code: 'INVALID_TASK_ARCHIVE_RANGE', error: 'INVALID_TASK_ARCHIVE_RANGE' })
        return
      }
      if ((rawLimit && !/^[1-9]\d*$/.test(rawLimit)) || (rawOffset && !/^\d+$/.test(rawOffset))) {
        sendRedactedJson(res, 400, { ok: false, code: 'INVALID_TASK_ARCHIVE_PAGING', error: 'INVALID_TASK_ARCHIVE_PAGING' })
        return
      }
      const limit = rawLimit ? Number(rawLimit) : 100
      const offset = rawOffset ? Number(rawOffset) : 0
      if (limit < 1 || limit > 500 || !Number.isSafeInteger(offset) || offset < 0) {
        sendRedactedJson(res, 400, { ok: false, code: 'INVALID_TASK_ARCHIVE_PAGING', error: 'INVALID_TASK_ARCHIVE_PAGING' })
        return
      }
      const archiveDir = join(stores.config.home, 'observability-tasks-archive')
      const result = await readTaskArchiveEntries(archiveDir, {
        fromMs: fromParsed.ms,
        toMs: toParsed.ms,
        ownerTokenId: rawOwner || null,
        limit,
        offset,
      })
      sendRedactedJson(res, 200, {
        ok: true,
        generatedAt: new Date().toISOString(),
        dir: 'observability-tasks-archive',
        filters: {
          from: fromParsed.ms === null ? null : new Date(fromParsed.ms).toISOString(),
          to: toParsed.ms === null ? null : new Date(toParsed.ms).toISOString(),
          owner: rawOwner || null,
        },
        matched: result.matched,
        filesScanned: result.filesScanned,
        skippedInvalid: result.skippedInvalid,
        entries: result.entries,
        paging: {
          limit,
          offset,
          total: result.total,
          returned: result.entries.length,
          hasMore: offset + result.entries.length < result.total,
          nextOffset: offset + result.entries.length < result.total ? offset + result.entries.length : null,
        },
      })
    } catch (error) {
      sendRedactedJson(res, 500, { ok: false, error: describeError(error) })
    }
  })

  // R537: restore archived tasks matching time/owner filters into the active store.
  app.post('/api/observability/retention/tasks-archive/restore', requireScope('traces:read'), requireOperatorRole, async (req, res) => {
    try {
      const body = req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body as Record<string, unknown> : {}
      if (body.dryRun !== undefined && typeof body.dryRun !== 'boolean') {
        sendRedactedJson(res, 400, { ok: false, code: 'INVALID_TASK_ARCHIVE_DRY_RUN', error: 'INVALID_TASK_ARCHIVE_DRY_RUN' })
        return
      }
      if (body.refreshUpdatedAt !== undefined && typeof body.refreshUpdatedAt !== 'boolean') {
        sendRedactedJson(res, 400, { ok: false, code: 'INVALID_TASK_ARCHIVE_REFRESH', error: 'INVALID_TASK_ARCHIVE_REFRESH' })
        return
      }
      const fromParsed = parseRetentionTimeValue(body.from)
      const toParsed = parseRetentionTimeValue(body.to)
      const rawOwner = body.owner === undefined || body.owner === null ? '' : typeof body.owner === 'string' ? body.owner.trim() : null
      if (!fromParsed.ok || !toParsed.ok || rawOwner === null || rawOwner.length > 120 || (fromParsed.ms !== null && toParsed.ms !== null && fromParsed.ms > toParsed.ms)) {
        sendRedactedJson(res, 400, { ok: false, code: 'INVALID_TASK_ARCHIVE_RANGE', error: 'INVALID_TASK_ARCHIVE_RANGE' })
        return
      }
      const dryRun = body.dryRun !== false
      const refreshUpdatedAt = body.refreshUpdatedAt === true
      const nowMs = Date.now()
      const archiveDir = join(stores.config.home, 'observability-tasks-archive')
      const result = await readTaskArchiveEntries(archiveDir, {
        fromMs: fromParsed.ms,
        toMs: toParsed.ms,
        ownerTokenId: rawOwner || null,
        limit: 500,
        offset: 0,
      })
      const restored = await stores.observabilityTasks.restoreArchived(result.entries.map((entry) => entry.task), {
        dryRun,
        refreshUpdatedAt,
        nowMs,
      })
      sendRedactedJson(res, 200, {
        ok: true,
        refreshUpdatedAt,
        generatedAt: new Date(nowMs).toISOString(),
        filters: {
          from: fromParsed.ms === null ? null : new Date(fromParsed.ms).toISOString(),
          to: toParsed.ms === null ? null : new Date(toParsed.ms).toISOString(),
          owner: rawOwner || null,
        },
        matched: result.matched,
        filesScanned: result.filesScanned,
        skippedArchiveInvalid: result.skippedInvalid,
        ...restored,
      })
    } catch (error) {
      sendRedactedJson(res, 500, { ok: false, error: describeError(error) })
    }
  })

  // R537: operator history of retention prune audit events, newest first, with filters and pages.
  app.get('/api/observability/retention/audit', requireScope('traces:read'), requireOperatorRole, async (req, res) => {
    try {
      const fromParsed = parseRetentionTimeValue(req.query.from)
      const toParsed = parseRetentionTimeValue(req.query.to)
      const rawActor = typeof req.query.actor === 'string' ? req.query.actor.trim() : ''
      const rawDryRun = typeof req.query.dryRun === 'string' ? req.query.dryRun.trim().toLowerCase() : ''
      const rawPage = typeof req.query.page === 'string' ? req.query.page.trim() : ''
      const rawLimit = typeof req.query.limit === 'string' ? req.query.limit.trim() : ''
      if (!fromParsed.ok || !toParsed.ok || rawActor.length > 120 || (fromParsed.ms !== null && toParsed.ms !== null && fromParsed.ms > toParsed.ms)) {
        sendRedactedJson(res, 400, { ok: false, code: 'INVALID_RETENTION_AUDIT_RANGE', error: 'INVALID_RETENTION_AUDIT_RANGE' })
        return
      }
      if (rawDryRun && rawDryRun !== 'true' && rawDryRun !== 'false' && rawDryRun !== '1' && rawDryRun !== '0') {
        sendRedactedJson(res, 400, { ok: false, code: 'INVALID_RETENTION_AUDIT_DRY_RUN', error: 'INVALID_RETENTION_AUDIT_DRY_RUN' })
        return
      }
      if ((rawPage && !/^[1-9]\d*$/.test(rawPage)) || (rawLimit && !/^[1-9]\d*$/.test(rawLimit))) {
        sendRedactedJson(res, 400, { ok: false, code: 'INVALID_RETENTION_AUDIT_PAGING', error: 'INVALID_RETENTION_AUDIT_PAGING' })
        return
      }
      const page = rawPage ? Number(rawPage) : 1
      const limit = rawLimit ? Number(rawLimit) : 20
      if (!Number.isSafeInteger(page) || page < 1 || !Number.isSafeInteger(limit) || limit < 1 || limit > 100) {
        sendRedactedJson(res, 400, { ok: false, code: 'INVALID_RETENTION_AUDIT_PAGING', error: 'INVALID_RETENTION_AUDIT_PAGING' })
        return
      }
      const dryRunFilter = rawDryRun === 'true' || rawDryRun === '1' ? true : rawDryRun === 'false' || rawDryRun === '0' ? false : null
      const sinceIso = fromParsed.ms === null ? '1970-01-01T00:00:00.000Z' : new Date(fromParsed.ms).toISOString()
      const collected: Array<Record<string, unknown>> = []
      let cursor: string | undefined
      for (let pass = 0; pass < 20; pass += 1) {
        const eventPage = await stores.events.list({
          access: { operator: true },
          name: 'observability.retention.pruned',
          since: sinceIso,
          cursor: pass === 0 ? undefined : cursor,
          limit: 100,
        })
        for (const event of eventPage.events) {
          const data = event.data
          const actor = typeof data.actor === 'string' ? data.actor : 'operator'
          const eventDryRun = data.dryRun === true
          const tsMs = Date.parse(event.ts)
          if (rawActor && actor !== rawActor) continue
          if (dryRunFilter !== null && eventDryRun !== dryRunFilter) continue
          if (toParsed.ms !== null && (!Number.isFinite(tsMs) || tsMs > toParsed.ms)) continue
          collected.push({
            id: event.id,
            seq: event.seq,
            ts: event.ts,
            name: event.name,
            actor,
            actorTokenId: typeof data.actorTokenId === 'string' ? data.actorTokenId : null,
            dryRun: eventDryRun,
            changedStates: typeof data.changedStates === 'string' && data.changedStates !== 'none' ? data.changedStates.split(',') : [],
            counts: {
              droppedEntries: Number(data.droppedEntries ?? 0),
              droppedFiles: Number(data.droppedFiles ?? 0),
              droppedAlerts: Number(data.droppedAlerts ?? 0),
              droppedDeliveries: Number(data.droppedDeliveries ?? 0),
              droppedRuns: Number(data.droppedRuns ?? 0),
              droppedTasks: Number(data.droppedTasks ?? 0),
              archivedTasks: Number(data.archivedTasks ?? 0),
              archiveRotations: Number(data.archiveRotations ?? 0),
              archiveRotatedFiles: Number(data.archiveRotatedFiles ?? 0),
              orphanFiles: Number(data.orphanFiles ?? 0),
            },
            errorStates: typeof data.errorStates === 'string' && data.errorStates !== 'none' ? data.errorStates.split(',') : [],
            description: event.description,
          })
        }
        if (!eventPage.hasMore || !eventPage.cursor || eventPage.cursor === cursor) break
        cursor = eventPage.cursor
      }
      collected.sort((a, b) => {
        const ta = Date.parse(String(a.ts))
        const tb = Date.parse(String(b.ts))
        if (ta !== tb) return tb - ta
        return Number(b.seq ?? 0) - Number(a.seq ?? 0)
      })
      const total = collected.length
      const pages = Math.max(1, Math.ceil(total / limit))
      const slice = collected.slice((page - 1) * limit, page * limit)
      sendRedactedJson(res, 200, {
        ok: true,
        generatedAt: new Date().toISOString(),
        event: 'observability.retention.pruned',
        filters: {
          from: fromParsed.ms === null ? null : new Date(fromParsed.ms).toISOString(),
          to: toParsed.ms === null ? null : new Date(toParsed.ms).toISOString(),
          actor: rawActor || null,
          dryRun: dryRunFilter,
        },
        events: slice,
        pagination: {
          page,
          limit,
          total,
          pages,
          returned: slice.length,
          hasMore: page < pages,
          hasPrevious: page > 1,
        },
      })
    } catch (error) {
      sendRedactedJson(res, 500, { ok: false, error: describeError(error) })
    }
  })

  // R537: downloadable orphan-export report in CSV or JSON form (operator only).
  app.get('/api/observability/retention/orphans', requireScope('traces:read'), requireOperatorRole, async (req, res) => {
    try {
      const rawFormat = typeof req.query.format === 'string' ? req.query.format.trim().toLowerCase() : 'json'
      if (rawFormat !== 'csv' && rawFormat !== 'json') {
        sendRedactedJson(res, 400, { ok: false, code: 'INVALID_RETENTION_ORPHAN_FORMAT', error: 'INVALID_RETENTION_ORPHAN_FORMAT' })
        return
      }
      const status = await readRetentionStatus()
      const exports = status.exports as { orphanFiles?: number; orphanBytes?: number; orphans?: Array<Record<string, unknown>> }
      const orphans = Array.isArray(exports?.orphans) ? exports.orphans : []
      const generatedAt = new Date().toISOString()
      const stamp = generatedAt.slice(0, 10)
      if (rawFormat === 'csv') {
        const cell = (value: unknown): string => {
          const text = value === null || value === undefined ? '' : String(value)
          return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text
        }
        const rows = [
          'file,sizeBytes,mtimeAt,ageHours,olderThanOrphanMaxAge',
          ...orphans.map((row) => [
            cell(row.id),
            cell(row.sizeBytes ?? 0),
            cell(row.mtimeAt ?? ''),
            cell(typeof row.ageMs === 'number' ? (row.ageMs / 3_600_000).toFixed(2) : ''),
            cell(row.olderThanOrphanMaxAge === true ? 'true' : 'false'),
          ].join(',')),
        ]
        res.status(200)
          .setHeader('Content-Type', 'text/csv; charset=utf-8')
          .setHeader('Content-Disposition', `attachment; filename="retention-orphans-${stamp}.csv"`)
          .setHeader('Cache-Control', 'no-store')
          .send(`${rows.join('\r\n')}\r\n`)
        return
      }
      res.setHeader('Content-Disposition', `attachment; filename="retention-orphans-${stamp}.json"`)
      sendRedactedJson(res, 200, {
        ok: true,
        format: 'json',
        generatedAt,
        dir: 'sla-metrics-exports',
        count: orphans.length,
        orphanBytes: Number(exports?.orphanBytes ?? 0),
        orphans,
      })
    } catch (error) {
      sendRedactedJson(res, 500, { ok: false, error: describeError(error) })
    }
  })

  // R533: SLA export history with audit-chain preview (operator only).
  app.get('/api/observability/sla/queue/metrics/exports', requireScope('traces:read'), requireOperatorRole, async (req, res) => {
    try {
      const rawLimit = typeof req.query.limit === 'string' ? req.query.limit.trim() : ''
      if (rawLimit && !/^[1-9]\d*$/.test(rawLimit)) {
        sendRedactedJson(res, 400, { ok: false, code: 'INVALID_SLA_EXPORT_LIMIT', error: 'INVALID_SLA_EXPORT_LIMIT' })
        return
      }
      const parsedLimit = rawLimit ? Number(rawLimit) : 20
      if (parsedLimit < 1 || parsedLimit > 100) {
        sendRedactedJson(res, 400, { ok: false, code: 'INVALID_SLA_EXPORT_LIMIT', error: 'INVALID_SLA_EXPORT_LIMIT' })
        return
      }
      const limit = parsedLimit
      const chainState = await readSlaMetricsChainState()
      const entries = chainState.entries
      const verifiedChain = verifySlaMetricsChain(entries)
      const chain = chainState.error
        ? {
            ...verifiedChain,
            ok: false,
            checked: entries.length,
            brokenAt: typeof entries[0]?.index === 'number' ? entries[0].index as number : null,
            reason: chainState.error,
            trimmedStart: chainState.trimmedStart,
            firstIndex: chainState.firstIndex,
            lastEntryHash: typeof entries[entries.length - 1]?.entryHash === 'string' ? entries[entries.length - 1].entryHash as string : null,
          }
        : { ...verifiedChain, trimmedStart: verifiedChain.trimmedStart || chainState.trimmedStart, firstIndex: chainState.firstIndex ?? verifiedChain.firstIndex }
      const latest = entries.slice(-limit).reverse()
      const rows = []
      for (const entry of latest) {
        const id = typeof entry.id === 'string' ? entry.id : ''
        const safeId = /^slaexp_[a-f0-9]{16}$/.test(id)
        const file = typeof entry.file === 'string' && entry.file === `sla-metrics-exports/${id}.json` ? entry.file : null
        let verification: ReturnType<typeof verifySlaMetricsExport> = {
          ok: false, contentValid: false, signatureValid: false, chainEntryValid: false, reason: 'file_missing',
        }
        if (safeId && file) {
          try {
            const raw = await readTextFile(join(slaMetricsExportsDir, `${id}.json`))
            if (!raw) throw new Error('missing')
            verification = verifySlaMetricsExport(JSON.parse(raw))
          } catch {
            verification = { ok: false, contentValid: false, signatureValid: false, chainEntryValid: false, reason: 'file_unreadable' }
          }
        } else if (!safeId) {
          verification = { ok: false, contentValid: false, signatureValid: false, chainEntryValid: false, reason: 'invalid_id' }
        }
        rows.push({
          ...entry,
          downloadUrl: safeId ? `/api/observability/sla/queue/metrics/exports/${id}/download` : null,
          verification,
        })
      }
      sendRedactedJson(res, 200, {
        ok: true,
        chainFile: 'sla-metrics-audit-chain.json',
        generatedAt: new Date().toISOString(),
        totalEntries: entries.length,
        limit,
        chain,
        chainState: {
          trimmedStart: chainState.trimmedStart || chain.trimmedStart,
          firstIndex: chainState.firstIndex ?? chain.firstIndex,
          trimmedAt: chainState.trimmedAt,
        },
        retention: await readRetentionStatus(),
        exports: rows,
      })
    } catch (error) {
      sendRedactedJson(res, 500, { ok: false, error: describeError(error) })
    }
  })

  // R534: full audit chain export for offline verification (operator only).
  app.get('/api/observability/sla/queue/metrics/exports/chain', requireScope('traces:read'), requireOperatorRole, async (req, res) => {
    try {
      const format = typeof req.query.format === 'string' ? req.query.format.trim().toLowerCase() : 'json'
      if (format !== 'json' && format !== 'ndjson') {
        sendRedactedJson(res, 400, { ok: false, code: 'INVALID_SLA_CHAIN_FORMAT', error: 'INVALID_SLA_CHAIN_FORMAT' })
        return
      }
      const chainState = await readSlaMetricsChainState()
      const entries = chainState.entries
      const verifiedChain = verifySlaMetricsChain(entries)
      const chain = chainState.error
        ? {
            ...verifiedChain,
            ok: false,
            checked: entries.length,
            brokenAt: typeof entries[0]?.index === 'number' ? entries[0].index as number : null,
            reason: chainState.error,
            trimmedStart: chainState.trimmedStart,
            firstIndex: chainState.firstIndex,
            lastEntryHash: typeof entries[entries.length - 1]?.entryHash === 'string' ? entries[entries.length - 1].entryHash as string : null,
          }
        : { ...verifiedChain, trimmedStart: verifiedChain.trimmedStart || chainState.trimmedStart, firstIndex: chainState.firstIndex ?? verifiedChain.firstIndex }
      const chainMeta = {
        chainFile: 'sla-metrics-audit-chain.json',
        generatedAt: new Date().toISOString(),
        totalEntries: entries.length,
        chain,
        chainState: {
          trimmedStart: chainState.trimmedStart || chain.trimmedStart,
          firstIndex: chainState.firstIndex ?? chain.firstIndex,
          trimmedAt: chainState.trimmedAt,
        },
      }
      res.setHeader('X-Total-Count', String(entries.length))
      res.setHeader('X-Chain-Trimmed', String(chainMeta.chainState.trimmedStart))
      res.setHeader('Cache-Control', 'no-store')
      if (format === 'ndjson') {
        res.status(200)
          .setHeader('Content-Type', 'application/x-ndjson; charset=utf-8')
          .setHeader('Content-Disposition', 'attachment; filename="sla-metrics-audit-chain.ndjson"')
        const writeLine = async (value: unknown): Promise<boolean> => {
          if (res.destroyed) return false
          if (res.write(`${JSON.stringify(value)}\n`)) return true
          await new Promise<void>((resolve) => res.once('drain', resolve))
          return !res.destroyed
        }
        if (!(await writeLine({ kind: 'meta', format: 'ndjson', ...chainMeta }))) return
        for (const entry of entries) {
          if (!(await writeLine(entry))) return
        }
        res.end()
        return
      }
      sendRedactedJson(res, 200, {
        ok: true,
        format: 'json',
        ...chainMeta,
        entries,
      })
    } catch (error) {
      sendRedactedJson(res, 500, { ok: false, error: describeError(error) })
    }
  })

  // R533: download one signed SLA export file for offline verification (operator only).
  app.get('/api/observability/sla/queue/metrics/exports/:id/download', requireScope('traces:read'), requireOperatorRole, async (req, res) => {
    try {
      const id = typeof req.params.id === 'string' ? req.params.id : ''
      if (!/^slaexp_[a-f0-9]{16}$/.test(id)) {
        sendRedactedJson(res, 400, { ok: false, code: 'INVALID_SLA_EXPORT_ID', error: 'INVALID_SLA_EXPORT_ID' })
        return
      }
      let raw: string
      try {
        const loaded = await readTextFile(join(slaMetricsExportsDir, `${id}.json`))
        if (!loaded) throw new Error('missing')
        raw = loaded
      } catch {
        sendRedactedJson(res, 404, { ok: false, code: 'SLA_EXPORT_NOT_FOUND', error: 'SLA_EXPORT_NOT_FOUND' })
        return
      }
      res.status(200)
        .setHeader('Content-Type', 'application/json; charset=utf-8')
        .setHeader('Content-Disposition', `attachment; filename="${id}.json"`)
        .setHeader('Cache-Control', 'no-store')
        .send(raw.endsWith('\n') ? raw : `${raw}\n`)
    } catch (error) {
      sendRedactedJson(res, 500, { ok: false, error: describeError(error) })
    }
  })

  // R531: bulk requeue of dead letters needs one explicit confirmation flag.
  app.post('/api/observability/sla/queue/requeue', requireScope('traces:read'), requireOperatorRole, async (req, res) => {
    try {
      const body = req.body && typeof req.body === 'object' ? req.body as Record<string, unknown> : {}
      if (body.confirm !== true) {
        sendRedactedJson(res, 400, { ok: false, code: 'CONFIRMATION_REQUIRED', error: 'CONFIRMATION_REQUIRED' })
        return
      }
      let ids: string[] | undefined
      if (body.ids !== undefined) {
        if (!Array.isArray(body.ids) || body.ids.length === 0 || body.ids.length > 50 ||
          body.ids.some((id) => typeof id !== 'string' || !/^[A-Za-z0-9_-]{6,120}$/.test(id.trim()))) {
          sendRedactedJson(res, 400, { ok: false, code: 'INVALID_REQUEUE_IDS', error: 'INVALID_REQUEUE_IDS' })
          return
        }
        ids = body.ids.map((id) => (id as string).trim())
      }
      let limit: number | undefined
      if (body.limit !== undefined) {
        if (typeof body.limit !== 'number' || !Number.isInteger(body.limit) || body.limit < 1 || body.limit > 200) {
          sendRedactedJson(res, 400, { ok: false, code: 'INVALID_REQUEUE_LIMIT', error: 'INVALID_REQUEUE_LIMIT' })
          return
        }
        limit = body.limit
      }
      const result = await slaDelivery.bulkRequeue({ confirm: true, ids, limit })
      if (!result.ok) {
        sendRedactedJson(res, 400, { ok: false, code: result.code, error: result.code })
        return
      }
      sendRedactedJson(res, 200, result)
    } catch (error) {
      sendRedactedJson(res, 500, { ok: false, error: describeError(error) })
    }
  })

  app.post('/api/observability/sla/queue/:id/retry', requireScope('traces:read'), requireOperatorRole, async (req, res) => {
    try {
      const id = String(req.params.id ?? '').trim()
      if (!/^[A-Za-z0-9_-]{6,120}$/.test(id)) {
        sendRedactedJson(res, 400, { ok: false, code: 'INVALID_DELIVERY_JOB_ID', error: 'INVALID_DELIVERY_JOB_ID' })
        return
      }
      const result = await slaDelivery.retry(id)
      if (!result.ok) {
        const status = result.code === 'DELIVERY_JOB_NOT_FOUND' ? 404 : 409
        sendRedactedJson(res, status, { ok: false, code: result.code, error: result.code })
        return
      }
      sendRedactedJson(res, 200, result)
    } catch (error) {
      sendRedactedJson(res, 500, { ok: false, error: describeError(error) })
    }
  })

  // R529: SLA channel delivery history with strict paging and outcome filter.
  app.get('/api/observability/sla/deliveries', requireScope('traces:read'), requireOperatorRole, async (req, res) => {
    try {
      const rawLimit = typeof req.query.limit === 'string' ? req.query.limit.trim() : '50'
      if (!/^\d+$/.test(rawLimit)) {
        sendRedactedJson(res, 400, { ok: false, code: 'INVALID_DELIVERY_LIMIT', error: 'INVALID_DELIVERY_LIMIT' })
        return
      }
      const limit = Math.max(1, Math.min(200, Number.parseInt(rawLimit, 10)))
      const rawOutcome = typeof req.query.outcome === 'string' ? req.query.outcome.trim().toLowerCase() : ''
      const outcomes = ['delivered', 'http_error', 'suppressed_quiet_hours', 'duplicate', 'blocked', 'network_error', 'too_large', 'queue_full'] as const
      if (rawOutcome && !(outcomes as readonly string[]).includes(rawOutcome)) {
        sendRedactedJson(res, 400, { ok: false, code: 'INVALID_DELIVERY_OUTCOME', error: 'INVALID_DELIVERY_OUTCOME' })
        return
      }
      const all = await slaDelivery.history()
      const filtered = rawOutcome ? all.filter((row) => row.outcome === rawOutcome) : all
      const deliveries = filtered.slice(-limit).reverse()
      sendRedactedJson(res, 200, { ok: true, filters: { outcome: rawOutcome || null, limit }, total: filtered.length, deliveries })
    } catch (error) {
      sendRedactedJson(res, 500, { ok: false, error: describeError(error) })
    }
  })

  // R529: sent SLA digest history with Markdown export of any stored or current digest.
  app.get('/api/observability/sla/digests', requireScope('traces:read'), requireOperatorRole, async (req, res) => {
    try {
      const rawLimit = typeof req.query.limit === 'string' ? req.query.limit.trim() : '30'
      if (!/^\d+$/.test(rawLimit)) {
        sendRedactedJson(res, 400, { ok: false, code: 'INVALID_DIGEST_LIMIT', error: 'INVALID_DIGEST_LIMIT' })
        return
      }
      const limit = Math.max(1, Math.min(60, Number.parseInt(rawLimit, 10)))
      const history = (await readSlaDigestHistory()).slice(-limit).reverse()
      sendRedactedJson(res, 200, {
        ok: true,
        paging: { limit, total: history.length },
        digests: history.map((entry) => ({
          date: entry.digest.date,
          generatedAt: entry.digest.generatedAt,
          sentAt: entry.sentAt,
          deliveries: entry.deliveries,
          openRegressions: entry.digest.openRegressions,
          breached: entry.digest.breached,
          secondLevel: entry.digest.secondLevel,
          markdownUrl: `/api/observability/sla/digests/${entry.digest.date}?format=md`,
        })),
      })
    } catch (error) {
      sendRedactedJson(res, 500, { ok: false, error: describeError(error) })
    }
  })

  app.get('/api/observability/sla/digests/latest', requireScope('traces:read'), requireOperatorRole, async (req, res) => {
    try {
      const rawFormat = typeof req.query.format === 'string' ? req.query.format.trim().toLowerCase() : 'json'
      if (rawFormat !== 'json' && rawFormat !== 'md') {
        sendRedactedJson(res, 400, { ok: false, code: 'INVALID_DIGEST_FORMAT', error: 'INVALID_DIGEST_FORMAT' })
        return
      }
      const history = await readSlaDigestHistory()
      let digest = history.length > 0 ? history[history.length - 1]!.digest : null
      if (!digest) {
        const tasks = await stores.observabilityTasks.list()
        digest = buildSlaDigest(tasks, { nowMs: Date.now(), targetMinutes: 60, routes: stores.config.slaRoutes })
      }
      if (rawFormat === 'md') {
        res.status(200)
          .setHeader('Content-Type', 'text/markdown; charset=utf-8')
          .setHeader('Content-Disposition', `inline; filename="sla-digest-${digest.date}.md"`)
          .setHeader('Cache-Control', 'no-store')
          .send(renderSlaDigestMarkdown(digest))
        return
      }
      sendRedactedJson(res, 200, { ok: true, digest })
    } catch (error) {
      sendRedactedJson(res, 500, { ok: false, error: describeError(error) })
    }
  })

  app.get('/api/observability/sla/digests/:date', requireScope('traces:read'), requireOperatorRole, async (req, res) => {
    try {
      const date = String(req.params.date ?? '')
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(Date.parse(`${date}T00:00:00Z`))) {
        sendRedactedJson(res, 400, { ok: false, code: 'INVALID_DIGEST_DATE', error: 'INVALID_DIGEST_DATE' })
        return
      }
      const rawFormat = typeof req.query.format === 'string' ? req.query.format.trim().toLowerCase() : 'json'
      if (rawFormat !== 'json' && rawFormat !== 'md') {
        sendRedactedJson(res, 400, { ok: false, code: 'INVALID_DIGEST_FORMAT', error: 'INVALID_DIGEST_FORMAT' })
        return
      }
      const entry = (await readSlaDigestHistory()).find((row) => row.digest.date === date) ?? null
      if (!entry) {
        sendRedactedJson(res, 404, { ok: false, code: 'DIGEST_NOT_FOUND', error: 'DIGEST_NOT_FOUND' })
        return
      }
      if (rawFormat === 'md') {
        res.status(200)
          .setHeader('Content-Type', 'text/markdown; charset=utf-8')
          .setHeader('Content-Disposition', `inline; filename="sla-digest-${date}.md"`)
          .setHeader('Cache-Control', 'no-store')
          .send(renderSlaDigestMarkdown(entry.digest))
        return
      }
      sendRedactedJson(res, 200, { ok: true, sentAt: entry.sentAt, deliveries: entry.deliveries, digest: entry.digest })
    } catch (error) {
      sendRedactedJson(res, 500, { ok: false, error: describeError(error) })
    }
  })

  // R529: history of observability.effectiveness.decline alerts (operator only).
  app.get('/api/observability/effectiveness/alerts', requireScope('traces:read'), requireOperatorRole, async (req, res) => {
    try {
      const rawLimit = typeof req.query.limit === 'string' ? req.query.limit.trim() : '20'
      if (!/^\d+$/.test(rawLimit)) {
        sendRedactedJson(res, 400, { ok: false, code: 'INVALID_ALERT_LIMIT', error: 'INVALID_ALERT_LIMIT' })
        return
      }
      const limit = Math.max(1, Math.min(50, Number.parseInt(rawLimit, 10)))
      const all = await readEffectivenessAlertHistory()
      const alerts = all.slice(-limit).reverse()
      sendRedactedJson(res, 200, { ok: true, paging: { limit, total: all.length }, alerts })
    } catch (error) {
      sendRedactedJson(res, 500, { ok: false, error: describeError(error) })
    }
  })

  // R529: osiris-lite feedback loop: usage, errors, tokens, cost and MCP
  // development recommendations from calls to osiris_* tools.
  app.get('/api/observability/osiris', requireScope('traces:read'), async (req, res) => {
    try {
      const rawWindow = typeof req.query.windowMinutes === 'string' ? req.query.windowMinutes.trim() : '1440'
      if (!/^\d+$/.test(rawWindow)) {
        sendRedactedJson(res, 400, { ok: false, code: 'INVALID_OSIRIS_WINDOW', error: 'INVALID_OSIRIS_WINDOW' })
        return
      }
      const windowMinutes = Math.max(1, Math.min(43_200, Number.parseInt(rawWindow, 10)))
      const access = ownerAccessFor(req)
      const nowMs = Date.now()
      const events = await stores.traces.read({ limit: 5000, access })
      const reports = await stores.observabilityFeedback.list(access)
      const model = buildOsirisFeedbackReadModel(events, reports, {
        nowMs,
        windowMinutes,
        costPerMillionTokensUsd: stores.config.osirisCostPerMillionTokensUsd,
      })
      const loop = buildOsirisTaskLoop(await stores.observabilityTasks.list(access), { nowMs, stallMs: stores.config.osirisStallMs })
      const stallHistory = await readOsirisStallHistory(20)
      const stallHistoryMeta = await readOsirisStallHistoryMeta()
      sendRedactedJson(res, 200, { ok: true, ...model, loop, stallHistory, stallHistoryTrimmed: stallHistoryMeta.trimmedStart, stallHistoryTrimmedAt: stallHistoryMeta.trimmedAt, retentionPolicy: retentionPolicyPreview() })
    } catch (error) {
      sendRedactedJson(res, 500, { ok: false, error: describeError(error) })
    }
  })

  // R527/R528: aggregate recommendation effectiveness by day, kind and cohort,
  // with JSON, CSV and Markdown export plus the sustained-decline alert.
  app.get('/api/observability/recommendations/effectiveness', requireScope('traces:read'), async (req, res) => {
    try {
      const access = ownerAccessFor(req)
      const nowMs = Date.now()
      const rawDays = typeof req.query.days === 'string' ? req.query.days.trim() : '30'
      if (!/^\d+$/.test(rawDays)) {
        sendRedactedJson(res, 400, { ok: false, code: 'INVALID_EFFECTIVENESS_DAYS', error: 'INVALID_EFFECTIVENESS_DAYS' })
        return
      }
      const parsedDays = Number.parseInt(rawDays, 10)
      const days = Number.isFinite(parsedDays) ? Math.max(1, Math.min(365, parsedDays)) : 30
      const format = typeof req.query.format === 'string' ? req.query.format.trim().toLowerCase() : 'json'
      if (format !== 'json' && format !== 'csv' && format !== 'md') {
        sendRedactedJson(res, 400, { ok: false, code: 'INVALID_EFFECTIVENESS_FORMAT', error: 'INVALID_EFFECTIVENESS_FORMAT' })
        return
      }
      const { tasks } = await listTasksWithTrends(access, nowMs)
      const timeline = buildRecommendationEffectivenessTimeline(tasks, { nowMs, days })
      if (format === 'csv') {
        res.status(200)
          .setHeader('Content-Type', 'text/csv; charset=utf-8')
          .setHeader('Content-Disposition', 'inline; filename="recommendation-effectiveness.csv"')
          .setHeader('Cache-Control', 'no-store')
          .send(renderRecommendationEffectivenessCsv(timeline))
        return
      }
      if (format === 'md') {
        res.status(200)
          .setHeader('Content-Type', 'text/markdown; charset=utf-8')
          .setHeader('Content-Disposition', 'inline; filename="recommendation-effectiveness.md"')
          .setHeader('Cache-Control', 'no-store')
          .send(renderRecommendationEffectivenessMarkdown(timeline))
        return
      }
      sendRedactedJson(res, 200, { ok: true, ...timeline })
    } catch (error) {
      sendRedactedJson(res, 500, { ok: false, error: describeError(error) })
    }
  })

  app.post('/api/observability/recommendations/:id/accept', requireScope('traces:read'), async (req, res) => {
    try {
      const access = ownerAccessFor(req)
      const id = String(req.params.id ?? '')
      const events = await stores.traces.read({ limit: 5000, access })
      const reports = await stores.observabilityFeedback.list(access)
      const nowMs = Date.now()
      const { tasks } = await listTasksWithTrends(access, nowMs, { events, reports })
      const recommendation = findRecommendationById(id, events, reports, {
        nowMs,
        tasks,
        windowMinutes: typeof req.query.windowMinutes === 'string' ? Number(req.query.windowMinutes) : undefined,
        afterMinutes: parseAfterMinutes(req.query.afterMinutes),
      })
      if (!recommendation) {
        sendRedactedJson(res, 404, { ok: false, code: 'RECOMMENDATION_NOT_FOUND', error: 'RECOMMENDATION_NOT_FOUND' })
        return
      }
      const ownerTokenId = access.operator ? null : (access.ownerId ?? null)
      const surfacePin = await currentTaskSurfacePin(nowMs)
      const task = await stores.observabilityTasks.accept(
        {
          recommendationId: recommendation.id,
          kind: recommendation.kind,
          severity: recommendation.severity,
          subjectType: recommendation.subjectType,
          subject: recommendation.subject,
          group: recommendation.group,
          reason: recommendation.reason,
          numbers: recommendation.numbers,
          action: recommendation.action,
          windowMinutes: recommendation.effect.windowMinutes,
          afterMinutes: recommendation.effect.afterMinutes,
          surfacePin,
        },
        ownerTokenId,
        nowMs,
      )
      emitTaskOtel({
        name: 'mcp.observability.task',
        action: 'accepted',
        status: task.status,
        effectStatus: recommendation.effect.status,
        surfaceDigest: surfacePin?.toolDescriptionsDigest,
        atMs: nowMs,
      }, task)
      sendRedactedJson(res, 201, { ok: true, task: withTaskAge(task, nowMs), recommendation })
    } catch (error) {
      sendRedactedJson(res, 500, { ok: false, error: describeError(error) })
    }
  })

  app.post('/api/observability/recommendations/:id/resolve', requireScope('traces:read'), async (req, res) => {
    try {
      const access = ownerAccessFor(req)
      const id = String(req.params.id ?? '')
      const validation = validateTaskEvidence(req.body)
      if (!validation.ok) {
        sendRedactedJson(res, 400, { ok: false, code: validation.code, error: validation.message })
        return
      }
      const result = await stores.observabilityTasks.resolve(id, access, validation.evidence)
      if (!result.ok) {
        const status = result.code === 'TASK_NOT_FOUND' ? 404 : 409
        sendRedactedJson(res, status, { ok: false, code: result.code, error: result.code })
        return
      }
      const nowMs = Date.now()
      emitTaskOtel({
        name: 'mcp.observability.task',
        action: 'resolved',
        status: result.task.status,
        surfaceDigest: result.task.acceptedSurfacePin?.toolDescriptionsDigest,
        atMs: nowMs,
      }, result.task)
      sendRedactedJson(res, 200, { ok: true, task: { ...withTaskAge(result.task, nowMs), sla: taskQueueSla(result.task, nowMs, 60) } })
    } catch (error) {
      sendRedactedJson(res, 500, { ok: false, error: describeError(error) })
    }
  })

  app.post('/api/observability/recommendations/:id/dismiss', requireScope('traces:read'), async (req, res) => {
    try {
      const access = ownerAccessFor(req)
      const id = String(req.params.id ?? '')
      const events = await stores.traces.read({ limit: 5000, access })
      const reports = await stores.observabilityFeedback.list(access)
      const nowMs = Date.now()
      const { tasks } = await listTasksWithTrends(access, nowMs, { events, reports })
      const recommendation = findRecommendationById(id, events, reports, {
        nowMs,
        tasks,
        windowMinutes: typeof req.query.windowMinutes === 'string' ? Number(req.query.windowMinutes) : undefined,
        afterMinutes: parseAfterMinutes(req.query.afterMinutes),
      })
      if (!recommendation) {
        sendRedactedJson(res, 404, { ok: false, code: 'RECOMMENDATION_NOT_FOUND', error: 'RECOMMENDATION_NOT_FOUND' })
        return
      }
      const result = await stores.observabilityTasks.dismiss(
        {
          recommendationId: recommendation.id,
          kind: recommendation.kind,
          severity: recommendation.severity,
          subjectType: recommendation.subjectType,
          subject: recommendation.subject,
          group: recommendation.group,
          reason: recommendation.reason,
          numbers: recommendation.numbers,
          action: recommendation.action,
        },
        access,
      )
      if (!result.ok) {
        const status = result.code === 'TASK_NOT_FOUND' ? 404 : 409
        sendRedactedJson(res, status, { ok: false, code: result.code, error: result.code })
        return
      }
      sendRedactedJson(res, 200, { ok: true, task: withTaskAge(result.task) })
    } catch (error) {
      sendRedactedJson(res, 500, { ok: false, error: describeError(error) })
    }
  })

  // R520: export the R519 read model as JSON or CSV with the same filters and
  // owner scope. Default export window is the full filtered set (limit 500,
  // max 5000); R519 paging stays 1-100.
  app.get('/api/observability/export', requireScope('traces:read'), async (req, res) => {
    try {
      const formatRaw = typeof req.query.format === 'string' ? req.query.format.trim().toLowerCase() : 'json'
      if (formatRaw !== 'json' && formatRaw !== 'csv') {
        sendRedactedJson(res, 400, { ok: false, code: 'INVALID_EXPORT_FORMAT', error: 'INVALID_EXPORT_FORMAT' })
        return
      }
      const access = ownerAccessFor(req)
      const events = await stores.traces.read({ limit: 5000, access })
      const afterMinutes = parseAfterMinutes(req.query.afterMinutes)
      const { report, rows } = collectObservabilityRows(events, {
        windowMinutes: typeof req.query.windowMinutes === 'string' ? Number(req.query.windowMinutes) : undefined,
        afterMinutes,
        name: typeof req.query.name === 'string' ? req.query.name : null,
        group: typeof req.query.group === 'string' ? req.query.group : null,
        sort: typeof req.query.sort === 'string' ? req.query.sort : null,
        order: typeof req.query.order === 'string' ? req.query.order : null,
      })
      const parsedLimit = Number.parseInt(String(req.query.limit ?? '500'), 10)
      const parsedOffset = Number.parseInt(String(req.query.offset ?? '0'), 10)
      const limit = Number.isFinite(parsedLimit) ? Math.max(1, Math.min(5000, parsedLimit)) : 500
      const offset = Number.isFinite(parsedOffset) ? Math.max(0, parsedOffset) : 0
      const total = rows.length
      const paged = rows.slice(offset, offset + limit)
      const nextOffset = offset + paged.length < total ? offset + paged.length : null
      const exported = {
        ...report,
        tools: paged,
        paging: {
          limit,
          offset,
          total,
          returned: paged.length,
          hasMore: nextOffset !== null,
          nextOffset,
        },
      }
      const feedbackRequested = req.query.feedback === '1' || req.query.feedback === 'true'
      const tasksRequested = req.query.tasks === '1' || req.query.tasks === 'true'
      const exportNowMs = Date.parse(exported.generatedAt)
      const exportsEnabled = feedbackRequested || tasksRequested
      const reports = exportsEnabled ? await stores.observabilityFeedback.list(access) : []
      const feedbackDetails = exportsEnabled
        ? buildFeedbackReadModel(reports, events, {
            nowMs: exportNowMs,
            windowMinutes: exported.window.minutes,
            afterMinutes,
          })
        : null
      const feedback = feedbackRequested ? feedbackDetails : null
      const tasksWithTrends = exportsEnabled
        ? await listTasksWithTrends(access, exportNowMs, { events, reports })
        : { tasks: [] as ObservabilityTask[], trendByTask: new Map<string, TaskTrend | null>() }
      const allTasks = tasksWithTrends.tasks
      const allRecommendations = exportsEnabled
        ? collectRecommendationsForExport(events, reports, {
            nowMs: exportNowMs,
            windowMinutes: exported.window.minutes,
            afterMinutes,
            name: typeof req.query.name === 'string' ? req.query.name : null,
            group: typeof req.query.group === 'string' ? req.query.group : null,
            expand: typeof req.query.expand === 'string' ? req.query.expand : null,
            tasks: allTasks,
          })
        : []
      const effects = exportsEnabled
        ? buildEffectsExport(allRecommendations, feedbackDetails, paged, exported.window.minutes, exported.effectWindow.afterMinutes)
        : null
      const taskSummary = taskSummaryRows(allTasks)
      const regressions = tasksRequested ? taskRegressionRows(allTasks) : []
      const verifiedRows = tasksRequested ? taskVerifiedRows(allTasks) : []
      const regressionSummary = taskRegressionSummary(allTasks, exportNowMs)
      if (formatRaw === 'csv') {
        const csvExtras: ToolObservabilityCsvFeedback = {}
        if (feedback) {
          csvExtras.sources = feedback.sources
          csvExtras.topErrorTools = feedback.topErrorTools
          csvExtras.topErrorMessages = feedback.topErrorMessages
          csvExtras.feedbackOnlyErrorTools = feedback.feedbackOnlyErrorTools
        }
        if (effects) csvExtras.effects = effects.csv
        if (tasksRequested) {
          csvExtras.taskSummary = taskSummary
          csvExtras.tasks = allTasks.map((task) => ({
            id: task.id,
            recommendationId: task.recommendationId,
            kind: task.kind,
            subject: task.subject,
            status: task.status,
            createdAt: task.createdAt,
            updatedAt: task.updatedAt,
            ageMinutes: taskAgeMinutes(task, exportNowMs),
            evidenceCommit: task.evidence?.commit ?? '',
            evidenceSha: task.evidence?.sha ?? '',
            evidenceDescription: task.evidence?.description ?? '',
            verified: task.verified,
          }))
          csvExtras.regressions = regressions.map((row) => ({
            taskId: String(row.taskId ?? ''),
            recommendationId: String(row.recommendationId ?? ''),
            subject: String(row.subject ?? ''),
            reason: String(row.reason ?? 'REGRESSED'),
            at: String(row.at ?? ''),
            actor: String(row.actor ?? ''),
            measurementId: String(row.measurementId ?? ''),
            trigger: String(row.trigger ?? 'error_rate'),
            triggers: Array.isArray(row.triggers) ? row.triggers.join(',') : String(row.trigger ?? 'error_rate'),
            surfaceDigest: String((row.surfacePin as Record<string, unknown> | null)?.toolDescriptionsDigest ?? ''),
            surfaceChanged: typeof row.surfaceChangedSinceAccept === 'boolean' ? row.surfaceChangedSinceAccept : '',
            windowLabel: String(row.windowLabel ?? ''),
            windowStatus: String(row.windowStatus ?? ''),
            calls: typeof row.calls === 'number' ? row.calls : 0,
            errors: typeof row.errors === 'number' ? row.errors : 0,
            patternErrors: typeof row.patternErrors === 'number' ? row.patternErrors : '',
            patternRecurrence: row.patternRecurrence === true,
            link: String(row.link ?? ''),
            detail: String(row.detail ?? ''),
            fromStatus: String(row.fromStatus ?? ''),
          }))
          const summary = regressionSummary as Record<string, any>
          const oldest = summary.oldest as Record<string, any> | null
          const worst = summary.worst as Record<string, any> | null
          csvExtras.regressionSummary = {
            open: typeof summary.open === 'number' ? summary.open : 0,
            verified: typeof summary.verified === 'number' ? summary.verified : 0,
            fromResolved: typeof summary.fromResolved === 'number' ? summary.fromResolved : 0,
            oldestTaskId: String(oldest?.taskId ?? ''),
            oldestSubject: String(oldest?.subject ?? ''),
            oldestAt: String(oldest?.regressedAt ?? ''),
            worstTaskId: String(worst?.taskId ?? ''),
            worstSubject: String(worst?.subject ?? ''),
            worstErrorRate: typeof worst?.errorRate === 'number' ? worst.errorRate : 0,
            worstErrors: typeof worst?.errors === 'number' ? worst.errors : 0,
            worstCalls: typeof worst?.calls === 'number' ? worst.calls : 0,
            triggerCounts: summary.triggerCounts as Record<string, number>,
            queue: queueSummaryRows(allTasks, exportNowMs),
          }
          csvExtras.verified = verifiedRows.map((row) => ({
            taskId: String(row.taskId ?? ''),
            recommendationId: String(row.recommendationId ?? ''),
            subject: String(row.subject ?? ''),
            kind: String(row.kind ?? ''),
            verifiedAt: String(row.verifiedAt ?? ''),
            measurementId: String(row.measurementId ?? ''),
            link: String(row.link ?? ''),
            windowLabel: String(row.windowLabel ?? '4x'),
            calls: typeof row.calls === 'number' ? row.calls : 0,
            errors: typeof row.errors === 'number' ? row.errors : 0,
            baselineCalls: typeof row.baselineCalls === 'number' ? row.baselineCalls : 0,
            baselineErrors: typeof row.baselineErrors === 'number' ? row.baselineErrors : 0,
            reductionPct: typeof row.reductionPct === 'number' ? row.reductionPct : 0,
          }))
        }
        res.status(200)
          .setHeader('Content-Type', 'text/csv; charset=utf-8')
          .setHeader('Cache-Control', 'no-store')
          .setHeader('Content-Disposition', 'attachment; filename="tool-observability.csv"')
          .send(buildToolObservabilityCsv(exported, Object.keys(csvExtras).length > 0 ? csvExtras : undefined))
        return
      }
      const exportStallHistoryMeta = await readOsirisStallHistoryMeta()
      const payload: Record<string, unknown> = {
        ok: true,
        exportFormat: 'json',
        ...exported,
        feedback: feedback ?? buildFeedbackSummary(reports, exportNowMs),
        stallThresholdMinutes: Math.max(1, Math.round(stores.config.osirisStallMs / 60000)),
        stallHistory: await readOsirisStallHistory(100),
        stallHistoryTrimmed: exportStallHistoryMeta.trimmedStart,
        stallHistoryTrimmedAt: exportStallHistoryMeta.trimmedAt,
      }
      if (effects) payload.effects = { window: effects.window, summary: effects.summary, recommendations: effects.recommendations, patterns: effects.patterns, tools: effects.tools }
      if (tasksRequested) {
        payload.tasks = allTasks.map((task) => ({
          ...withTaskAge(task, exportNowMs),
          sla: taskQueueSla(task, exportNowMs, 60),
          trend: tasksWithTrends.trendByTask.get(task.id) ?? null,
        }))
        payload.taskSummary = taskSummary
        payload.regressions = regressions
        payload.taskTrends = taskTrendRows(allTasks, tasksWithTrends.trendByTask)
        payload.verified = verifiedRows
        payload.verifiedCount = verifiedRows.length
        payload.regressionSummary = regressionSummary
        payload.queue = queueSummaryRows(allTasks, exportNowMs)
        payload.recommendationEffectiveness = buildRecommendationEffectivenessTimeline(allTasks, { nowMs: exportNowMs, days: 30 })
      }
      sendRedactedJson(res, 200, payload)
    } catch (error) {
      sendRedactedJson(res, 500, { ok: false, error: describeError(error) })
    }
  })

  // R210: admin-only per-token period budget rows for the costs panel and the
  // token-budget API. A non-admin caller never sees budget config, usage or the
  // remaining amount, including for its own token.
  async function buildTokenBudgetRows(): Promise<Array<Record<string, unknown>>> {
    const rows = await stores.tokens.listWithBudgets()
    const out: Array<Record<string, unknown>> = []
    for (const row of rows) {
      let snapshot = null
      if (row.budget) {
        try {
          snapshot = (await stores.tokenBudgets.inspect(row.record.id, row.budget)).snapshot
        } catch {
          snapshot = null
        }
      }
      out.push({
        tokenId: row.record.id,
        label: row.record.label,
        role: row.record.role,
        active: row.record.active,
        configured: row.budget !== null,
        budget: row.budget,
        snapshot,
        forecast: snapshot ? forecastTokenBudget(snapshot) : null,
      })
    }
    return out
  }

  function tokenBudgetsPayload(items: Array<Record<string, unknown>>) {
    return {
      defaultMode: TOKEN_BUDGET_DEFAULT_MODE,
      defaultWarningPct: TOKEN_BUDGET_DEFAULT_WARNING_PCT,
      items,
    }
  }

  // R9 costs view: token budgets, current session usage, last call cost and the
  // token_savings_report payload, read from the same TraceStore methods the
  // server tools use. Nothing is added to the tool responses.
  app.get('/api/costs', requireScope('traces:read'), async (req, res) => {
    try {
      const access = ownerAccessFor(req)
      const requestedSession =
        typeof req.query.sessionId === 'string' && req.query.sessionId.trim()
          ? req.query.sessionId.trim()
          : undefined
      const recent = await stores.traces.read({ limit: 2000, access })
      const latestTool = recent.find((event) => event.kind === 'tool' && event.meta?.dispatched !== true)
      let sessionId = requestedSession ?? latestTool?.sessionId ?? null
      if (requestedSession && !access.operator && !recent.some((event) => event.sessionId === requestedSession)) {
        const ownSessionEvents = await stores.traces.read({ sessionId: requestedSession, limit: 1, access })
        if (ownSessionEvents.length === 0) sessionId = null
      }
      const budget = tokenBudgetFromConfig(stores.config)
      const usageBudget = sessionId ? await buildUsageBudget(stores.traces, stores.config, sessionId, access) : null
      const lastCall = usageBudget?.lastCall ?? null
      const session = usageBudget
        ? {
            limitTokens: usageBudget.limitTokens,
            usedTokens: usageBudget.usedTokens,
            remainingTokens: usageBudget.remainingTokens,
            usedPct: usageBudget.usedPct,
            warningAtPct: usageBudget.warningAtPct,
            hardStopAtPct: usageBudget.hardStopAtPct,
            warningAtTokens: usageBudget.warningAtTokens,
            hardStopAtTokens: usageBudget.hardStopAtTokens,
            state: usageBudget.state,
            sessionId,
            calls: usageBudget.sessionCalls,
            resultTokens: usageBudget.sessionResultTokens,
            lastAt: lastCall?.ts ?? null,
          }
        : null
      // R199: admin gets the per-token breakdown (and may filter with ?tokenId=
      // or ?tokenId=unattributed); an ordinary token stays on its own totals.
      const rawTokenFilter = typeof req.query.tokenId === 'string' ? req.query.tokenId.trim() : ''
      const tokenIdFilter = access.operator && rawTokenFilter ? rawTokenFilter : undefined
      let report = await stores.traces.tokenSavingsReport({
        limit: 50,
        access,
        ...(tokenIdFilter ? { tokenId: tokenIdFilter } : {}),
      })
      if (access.operator && report.byToken.some((row) => row.tokenId !== null)) {
        try {
          const labels = new Map((await stores.tokens.list()).map((token) => [token.id, token.label]))
          report = {
            ...report,
            byToken: report.byToken.map((row) =>
              row.tokenId === null ? row : { ...row, label: labels.get(row.tokenId) ?? null },
            ),
          }
        } catch {
          // Token store unavailable: keep tokenId-only rows.
        }
      }
      const caller = (req as Request & { caller?: AuthenticatedCaller }).caller
      const canSeeTokenBudgets = Boolean(access.operator && caller && hasScope(caller, 'admin'))
      const tokenBudgets = canSeeTokenBudgets ? tokenBudgetsPayload(await buildTokenBudgetRows()) : undefined
      sendRedactedJson(res, 200, {
        ok: true,
        generatedAt: report.generatedAt,
        budget,
        session,
        lastCall,
        report,
        ...(tokenBudgets ? { tokenBudgets } : {}),
      })
    } catch (error) {
      sendRedactedJson(res, 500, { ok: false, error: describeError(error) })
    }
  })

  // R223 (G4): admin-only operator alerts read: recent budget/SLO alert events
  // plus per-token budgets with the current-rate forecast in each snapshot.
  // Non-admin callers get 403 from requireScope('admin').
  app.get('/api/operator-alerts', requireScope('admin'), async (_req, res) => {
    try {
      const page = await stores.events.list({
        access: { operator: true },
        since: new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString(),
        limit: 50,
        filter: (event) =>
          event.name === 'budget.warning' ||
          event.name === 'budget.exceeded' ||
          event.name === 'slo.warning' ||
          event.name === 'slo.critical',
      })
      sendRedactedJson(res, 200, {
        ok: true,
        generatedAt: new Date().toISOString(),
        tokenBudgets: tokenBudgetsPayload(await buildTokenBudgetRows()),
        alerts: page.events,
      })
    } catch (error) {
      sendRedactedJson(res, 500, { ok: false, error: describeError(error) })
    }
  })

  // R230 (R31 T21): Prometheus text exposition 0.0.4. Admin-protected like the
  // other operator routes (Bearer admin token, operator session or UI token):
  // the console often sits behind a TLS reverse proxy or container, so a
  // loopback-IP check would either trust every forwarded client or block a
  // real scrape. Call counters, errors, duration, tokens and cost come from
  // the in-process series filled by the tool tracing; the budget gauge is
  // computed at scrape time from the existing per-token budgets. Labels carry
  // names and numbers only (profile, catalog tool group, tool name, status,
  // budget state/period, short token label) — never arguments, prompts,
  // results, raw token ids or secrets.
  app.get('/metrics', requireScope('admin'), async (_req, res) => {
    try {
      const budgets: PrometheusBudgetSample[] = []
      for (const row of await stores.tokens.listWithBudgets()) {
        if (!row.budget) continue
        try {
          const snapshot = (await stores.tokenBudgets.inspect(row.record.id, row.budget)).snapshot
          budgets.push({
            tokenLabel: shortTokenLabel(row.record.id),
            profile: row.record.mcpProfile ?? 'default',
            period: row.budget.period,
            state: snapshot.state,
            usedPct: snapshot.usedPct,
          })
        } catch {
          // A broken counter file must not fail the whole scrape.
        }
      }
      res
        .status(200)
        .setHeader('Content-Type', 'text/plain; version=0.0.4; charset=utf-8')
        .setHeader('Cache-Control', 'no-store')
        .send(Buffer.from(renderPrometheusMetrics(budgets), 'utf8'))
    } catch {
      res
        .status(500)
        .setHeader('Content-Type', 'text/plain; charset=utf-8')
        .setHeader('Cache-Control', 'no-store')
        .send('# metrics render failed\n')
    }
  })

  // R210: admin-only per-token budget read and configuration endpoints. Budget
  // config lives on the token record in tokens.json; counters live in the
  // locked token-budget-state.json file.
  app.get('/api/token-budgets', requireScope('traces:read'), requireAdminScope, async (_req, res) => {
    try {
      sendRedactedJson(res, 200, { ok: true, ...tokenBudgetsPayload(await buildTokenBudgetRows()) })
    } catch (error) {
      sendRedactedJson(res, 500, { ok: false, error: describeError(error) })
    }
  })

  const applyTokenBudget = async (req: Request, res: Response, tokenId: string): Promise<void> => {
    try {
      const body = req.body
      const raw =
        body && typeof body === 'object' && !Array.isArray(body) && 'budget' in (body as Record<string, unknown>)
          ? (body as Record<string, unknown>).budget
          : body
      const updated = await stores.tokens.setBudget(tokenId, raw)
      if (updated === null) {
        sendRedactedJson(res, 404, { ok: false, error: 'Nie znaleziono tokenu.' })
        return
      }
      if (!updated.ok) {
        sendRedactedJson(res, 400, { ok: false, error: updated.error })
        return
      }
      if (updated.budget === null) {
        await stores.tokenBudgets.clear(tokenId).catch(() => undefined)
        sendRedactedJson(res, 200, { ok: true, tokenId, budget: null, snapshot: null })
        return
      }
      const snapshot = (await stores.tokenBudgets.inspect(tokenId, updated.budget)).snapshot
      sendRedactedJson(res, 200, { ok: true, tokenId, budget: updated.budget, snapshot })
    } catch (error) {
      sendRedactedJson(res, 400, { ok: false, error: describeError(error) })
    }
  }

  app.put('/api/token-budgets/:tokenId', requireScope('admin'), requireOperatorRole, async (req, res) => {
    await applyTokenBudget(req, res, req.params.tokenId!)
  })
  app.put('/api/tokens/:id/budget', requireScope('admin'), requireOperatorRole, async (req, res) => {
    await applyTokenBudget(req, res, req.params.id!)
  })
  app.delete('/api/tokens/:id/budget', requireScope('admin'), requireOperatorRole, async (req, res) => {
    const updated = await stores.tokens.setBudget(req.params.id!, null)
    if (updated === null) {
      sendRedactedJson(res, 404, { ok: false, error: 'Nie znaleziono tokenu.' })
      return
    }
    await stores.tokenBudgets.clear(req.params.id!).catch(() => undefined)
    sendRedactedJson(res, 200, { ok: true, tokenId: req.params.id!, budget: null, snapshot: null })
  })

  // R54: local usage learning report, same data as usage_learning_report.
  // Read-only; the store lives in AGENT_ENV_HOME and nothing leaves the machine.
  app.get('/api/usage-learning', requireScope('traces:read'), requireAdminScope, async (req, res) => {
    try {
      const rawLimit = typeof req.query.limit === 'string' ? Number.parseInt(req.query.limit, 10) : 10
      const limit = Number.isFinite(rawLimit) ? Math.min(Math.max(rawLimit, 1), 50) : 10
      const catalogTools = [...new Set(TOOL_GROUPS.flatMap((group) => group.tools))]
      const report = stores.usageLearning.report({ limit, catalogTools })
      sendRedactedJson(res, 200, { ok: true, ...report })
    } catch (error) {
      sendRedactedJson(res, 500, { ok: false, error: describeError(error) })
    }
  })

  // R65 search probe: ranks the same catalog with the same `searchToolCatalog`
  // scorer as `tool_search`, read-only. No usage provider is passed and the
  // usage-learning store is never touched, so the probe cannot change learning.
  app.post('/api/tool-search-probe', requireScope('traces:read'), async (req, res) => {
    try {
      const schema = z.object({
        query: z.string().trim().min(1).max(400),
        lang: z.string().optional(),
      })
      const parsed = schema.safeParse(req.body)
      if (!parsed.success || (parsed.data.lang !== undefined && !isProbeLang(parsed.data.lang))) {
        sendRedactedJson(res, 400, { ok: false, error: 'invalid_request' })
        return
      }
      const lang = parsed.data.lang === undefined ? 'en' : parsed.data.lang
      const toolGroupByName = new Map<string, string>()
      for (const entry of TOOL_GROUPS) {
        for (const toolName of entry.tools) {
          if (!toolGroupByName.has(toolName)) toolGroupByName.set(toolName, entry.group)
        }
      }
      const result = await withInMemoryMcpClient(async (client) => {
        const { tools } = await client.listTools()
        return probeToolSearch(buildProbeCatalog(tools, toolGroupByName), parsed.data.query, lang)
      })
      sendRedactedJson(res, 200, { ok: true, ...result })
    } catch (error) {
      sendRedactedJson(res, 500, { ok: false, error: describeError(error) })
    }
  })

  // R78: local agent feedback entries from feedback.jsonl with type/tool/range
  // filters, counters per type and per tool, and keyset cursor paging.
  app.get('/api/feedback', requireScope('traces:read'), requireOperatorRole, async (req, res) => {
    try {
      const parsed = parseFeedbackQuery(req.query as Record<string, unknown>)
      if (!parsed.ok) {
        sendRedactedJson(res, 400, { ok: false, error: parsed.error })
        return
      }
      const page = await stores.feedback.query({ ...parsed.query, cursor: parsed.cursor })
      const items = page.items.map((entry) =>
        markFeedbackEntryForRead(entry),
      )
      sendRedactedJson(res, 200, {
        ok: true,
        generatedAt: new Date().toISOString(),
        ...page,
        items,
        range: { preset: parsed.query.range ?? 'all', ...page.range },
        limit: parsed.query.limit ?? 50,
        filters: {
          type: parsed.query.type ?? null,
          tool: parsed.query.tool ?? null,
          status: parsed.query.reviewStatus ?? null,
        },
      })
    } catch (error) {
      sendRedactedJson(res, 500, { ok: false, error: describeError(error) })
    }
  })

  // R110: operator review/quarantine transition for one feedback entry.
  app.post('/api/feedback/:id/review', requireScope('traces:write'), (req, res, next) => requireOperatorRole(req, res, next), async (req, res) => {
    try {
      const body = (req.body ?? {}) as Record<string, unknown>
      const requested = body.status ?? body.reviewStatus
      if (typeof requested !== 'string' || !(FEEDBACK_REVIEW_STATUSES as readonly string[]).includes(requested)) {
        sendRedactedJson(res, 400, { ok: false, error: 'Invalid feedback review status (expected new, reviewed or quarantined).' })
        return
      }
      const caller = (req as Request & { caller?: { tokenId?: string; label?: string; name?: string } }).caller
      const reviewedBy =
        typeof body.reviewedBy === 'string' && body.reviewedBy.trim()
          ? body.reviewedBy.trim()
          : caller?.tokenId ?? caller?.label ?? caller?.name ?? 'operator'
      const updated = await stores.feedback.setReviewStatus(req.params.id, requested as FeedbackReviewStatus, { reviewedBy })
      if (!updated) {
        sendRedactedJson(res, 404, { ok: false, error: 'Feedback entry not found.' })
        return
      }
      sendRedactedJson(res, 200, { ok: true, item: markFeedbackEntryForRead(updated) })
    } catch (error) {
      sendRedactedJson(res, 500, { ok: false, error: describeError(error) })
    }
  })

  // R101: read-only local discovery probe. Asks the loopback server for the
  // Server Card, AI Catalog and Agent Feedback documents with their proper
  // Accept headers, then proves ETag/304 and bad-Accept/406 behaviour. The
  // response keeps only whitelisted fields: no secrets and no tool list.
  app.get('/api/discovery', requireScope('traces:read'), async (req, res) => {
    try {
      const result = await probeDiscovery(localDiscoveryBaseUrl(req))
      sendRedactedJson(res, 200, {
        ok: true,
        generatedAt: new Date().toISOString(),
        endpoints: result,
      })
    } catch (error) {
      sendRedactedJson(res, 500, { ok: false, error: describeError(error) })
    }
  })

  // R109: thin HTTP adapters over the R97/R100 events delivery log and replay.
  // The log, cursor paging, outcome/subscription filters, summary and replay
  // already live in WebhookService; these routes validate input, whitelist the
  // light delivery fields and add the event name (delivery rows keep only the
  // event id/seq). Listing is read-only; replay needs admin and targets one
  // webhook-id from the log.
  async function eventNameResolver(
    rows: Array<Record<string, unknown>>,
    access: { ownerId: string | null; operator: boolean },
  ): Promise<(record: Record<string, unknown>) => string> {
    const subscriptions = await stores.webhooks.list(access)
    const nameBySubscription = new Map(subscriptions.map((subscription) => [subscription.id, subscription.name]))
    const missingSeqs = new Set<number>()
    for (const row of rows) {
      if (typeof row.subscriptionId === 'string' && nameBySubscription.has(row.subscriptionId)) continue
      if (typeof row.eventSeq === 'number' && Number.isFinite(row.eventSeq) && row.eventSeq > 0) {
        missingSeqs.add(Math.floor(row.eventSeq))
      }
    }
    const nameBySeq = new Map<number, string>()
    for (const seq of missingSeqs) {
      try {
        const page = await stores.events.list({
          access,
          cursor: encodeEventCursor(seq - 1),
          limit: 1,
        })
        const found = page.events.find((event) => event.seq === seq)
        if (found) nameBySeq.set(seq, found.name)
      } catch {
        // A pruned event cannot be named; the view shows the unknown label.
      }
    }
    return (record) => {
      const subscriptionId = typeof record.subscriptionId === 'string' ? record.subscriptionId : ''
      const fromSubscription = nameBySubscription.get(subscriptionId)
      if (fromSubscription) return fromSubscription
      const seq = typeof record.eventSeq === 'number' && Number.isFinite(record.eventSeq)
        ? Math.floor(record.eventSeq)
        : null
      return (seq !== null ? nameBySeq.get(seq) : undefined) ?? ''
    }
  }

  app.get('/api/events/subscriptions', requireScope('traces:read'), async (req, res) => {
    try {
      if (!webhooksEnabled()) {
        sendRedactedJson(res, 200, {
          ok: true,
          enabled: false,
          generatedAt: new Date().toISOString(),
          subscriptions: [],
        })
        return
      }
      // R186 (L6): a non-admin token sees only its own subscriptions; the
      // operator session (role admin) keeps the full view, the same rule as
      // the MCP events/subscriptions handler.
      const caller = (req as Request & { caller: AuthenticatedCaller }).caller
      const access = { ownerId: caller.tokenId ?? null, operator: caller.role === 'admin' }
      const subscriptions = await stores.webhooks.list(access)
      sendRedactedJson(res, 200, {
        ok: true,
        enabled: true,
        generatedAt: new Date().toISOString(),
        subscriptions: subscriptions
          .map((subscription) => sanitizeSubscription(subscription))
          .filter((subscription): subscription is NonNullable<typeof subscription> => subscription !== null),
      })
    } catch (error) {
      const mapped = classifyDeliveryListError(error)
      sendRedactedJson(res, mapped.status, { ok: false, error: mapped.code })
    }
  })

  app.get('/api/events/deliveries', requireScope('traces:read'), async (req, res) => {
    try {
      const parsed = parseDeliveriesQuery(req.query as Record<string, unknown>)
      if (!parsed.ok) {
        sendRedactedJson(res, 400, { ok: false, error: 'invalid_request' })
        return
      }
      const generatedAt = new Date().toISOString()
      if (!webhooksEnabled()) {
        sendRedactedJson(res, 200, {
          ok: true,
          enabled: false,
          generatedAt,
          deliveries: [],
          summary: emptySummary(),
          cursor: null,
          hasMore: false,
          truncated: false,
          limit: parsed.query.limit,
          filters: {
            outcome: parsed.query.outcome ?? null,
            subscriptionId: parsed.query.subscriptionId ?? null,
          },
        })
        return
      }
      // R186 (L6): the delivery page, summary, cursor and hasMore are computed
      // on the caller's visible rows; event names resolve with the same scope.
      const caller = (req as Request & { caller: AuthenticatedCaller }).caller
      const access = { ownerId: caller.tokenId ?? null, operator: caller.role === 'admin' }
      const page = await stores.webhooks.listDeliveries({ access, ...parsed.query })
      const rawRows = page.deliveries as unknown as Array<Record<string, unknown>>
      const eventNameFor = await eventNameResolver(rawRows, access)
      sendRedactedJson(res, 200, {
        ok: true,
        enabled: true,
        generatedAt,
        deliveries: sanitizeDeliveries(rawRows, eventNameFor),
        summary: sanitizeSummary(page.summary),
        cursor: page.cursor,
        hasMore: page.hasMore,
        truncated: page.truncated,
        limit: parsed.query.limit,
        filters: {
          outcome: parsed.query.outcome ?? null,
          subscriptionId: parsed.query.subscriptionId ?? null,
        },
      })
    } catch (error) {
      const mapped = classifyDeliveryListError(error)
      sendRedactedJson(res, mapped.status, { ok: false, error: mapped.code })
    }
  })

  app.post('/api/events/replay', requireScope('admin'), requireOperatorRole, async (req, res) => {
    try {
      const parsed = parseReplayBody(req.body)
      if (!parsed.ok) {
        sendRedactedJson(res, 400, { ok: false, error: 'invalid_request' })
        return
      }
      if (!webhooksEnabled()) {
        sendRedactedJson(res, 503, { ok: false, error: 'webhooks_disabled' })
        return
      }
      const result = await stores.webhooks.replay({ access: { operator: true }, ...parsed.body })
      const rawRows = result.deliveries as unknown as Array<Record<string, unknown>>
      // Replay is admin-only, so event names resolve with the operator view.
      const eventNameFor = await eventNameResolver(rawRows, { ownerId: null, operator: true })
      const deliveries: SafeDelivery[] = sanitizeDeliveries(rawRows, eventNameFor)
      sendRedactedJson(res, 200, {
        ok: true,
        enabled: true,
        generatedAt: new Date().toISOString(),
        subscriptionId: parsed.body.subscriptionId,
        replayed: result.replayed,
        delivered: result.delivered,
        failed: result.failed,
        deliveries,
      })
    } catch (error) {
      const mapped = classifyReplayError(error)
      sendRedactedJson(res, mapped.status, { ok: false, error: mapped.code })
    }
  })

  // R13 audit log: the real tool calls from the trace store with time, tool,
  // group, profile, session and result filters, keyset cursor paging (50 by
  // default), and a CSV export that applies the same filters and redaction.
  app.get('/api/audit', requireScope('traces:read'), async (req, res) => {
    try {
      const parsed = parseAuditQuery(req.query as Record<string, unknown>)
      if (!parsed.ok) {
        sendRedactedJson(res, 400, { ok: false, error: parsed.error })
        return
      }
      const [events, extraSecrets] = await Promise.all([
        stores.traces.read({ limit: 5000, access: ownerAccessFor(req) }),
        stores.secrets.rawValues().catch(() => [] as string[]),
      ])
      const page = buildAudit(events, parsed.query, { extraSecrets, cursor: parsed.cursor })
      sendRedactedJson(res, 200, {
        ok: true,
        generatedAt: new Date().toISOString(),
        range: { preset: parsed.query.range, from: new Date(parsed.query.fromMs).toISOString(), to: new Date(parsed.query.toMs).toISOString() },
        limit: parsed.query.limit,
        filters: {
          tool: parsed.query.tool ?? null,
          group: parsed.query.group ?? null,
          profile: parsed.query.profile ?? null,
          session: parsed.query.session ?? null,
          result: parsed.query.result ?? null,
        },
        ...page,
      })
    } catch (error) {
      sendRedactedJson(res, 500, { ok: false, error: describeError(error) })
    }
  })

  app.get('/api/audit/export.csv', requireScope('traces:read'), async (req, res) => {
    try {
      const parsed = parseAuditQuery(req.query as Record<string, unknown>)
      if (!parsed.ok) {
        res.status(400).json({ ok: false, error: parsed.error })
        return
      }
      const [events, extraSecrets] = await Promise.all([
        stores.traces.read({ limit: 5000, access: ownerAccessFor(req) }),
        stores.secrets.rawValues().catch(() => [] as string[]),
      ])
      const page = buildAudit(events, { ...parsed.query, limit: 5000 }, { extraSecrets, cursor: null })
      const csv = redactText(auditCsv(page.items), extraSecrets)
      const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')
      res
        .status(200)
        .setHeader('Content-Type', 'text/csv; charset=utf-8')
        .setHeader('Content-Disposition', `attachment; filename="audit-${stamp}.csv"`)
        .setHeader('Cache-Control', 'no-store')
        .send(csv)
    } catch (error) {
      res.status(500).json({ ok: false, error: describeError(error) })
    }
  })

  app.get('/api/traces/:id', requireScope('traces:read'), async (req, res, next) => {
    const targetId = req.params.id?.trim()
    if (targetId === 'prompt-optimizer') {
      next()
      return
    }
    if (!targetId) {
      sendRedactedJson(res, 400, { error: 'Brak identyfikatora śladu.' })
      return
    }
    const events = await stores.traces.read({ limit: 2000, access: ownerAccessFor(req) })
    const event = events.find((e) => e.id === targetId) ?? null
    if (!event) {
      sendRedactedJson(res, 404, { error: `Nie znaleziono śladu ${targetId}.` })
      return
    }
    const sessionArtifacts = await stores.artifacts.list({ sessionId: event.sessionId, limit: 50, access: artifactAccessFor(req) })
    sendRedactedJson(res, 200, { event, sessionArtifacts })
  })

  app.get('/api/agents/health', requireScope('traces:read'), async (req, res) => {
    try {
      const agent = typeof req.query.agent === 'string' && req.query.agent.trim() ? req.query.agent.trim() : undefined
      const rawDays = Number.parseInt(String(req.query.days ?? '30'), 10)
      const days = Number.isFinite(rawDays) ? Math.min(Math.max(rawDays, 7), 90) : 30
      const report = await buildAgentHealthReport(stores, { agent, days, access: ownerAccessFor(req) })
      sendRedactedJson(res, 200, report)
    } catch (error) {
      sendRedactedJson(res, 500, { error: describeError(error) })
    }
  })

  app.get('/api/analytics/performance-heatmap', requireScope('traces:read'), async (req, res) => {
    try {
      const rawDays = Number.parseInt(String(req.query.days ?? '30'), 10)
      const days = Number.isFinite(rawDays) ? Math.min(Math.max(rawDays, 1), 90) : 30
      const skill = typeof req.query.skill === 'string' && req.query.skill.trim() ? req.query.skill.trim() : null
      const report = await buildPerformanceHeatmapReport(stores, { days, skill, access: ownerAccessFor(req) })
      sendRedactedJson(res, 200, report)
    } catch (error) {
      sendRedactedJson(res, 500, { error: describeError(error) })
    }
  })

  // --- Cryptographically Signed Auto-Snapshots (Ed25519 + SHA-256) ---
  app.get('/api/snapshots', requireScope('memory:read'), async (req, res) => {
    try {
      const limitRaw = Number.parseInt(String(req.query.limit ?? '50'), 10)
      const limit = Number.isFinite(limitRaw) ? Math.max(1, Math.min(limitRaw, 200)) : 50
      const [config, keyInfo, snapshots] = await Promise.all([
        stores.snapshots.getConfig(),
        stores.snapshots.getPublicKeyInfo(),
        stores.snapshots.list(limit),
      ])
      sendRedactedJson(res, 200, { config, keyInfo, snapshots })
    } catch (error) {
      sendRedactedJson(res, 500, { error: describeError(error) })
    }
  })

  app.put('/api/snapshots/config', requireScope('admin'), requireOperatorRole, async (req, res) => {
    const schema = z.object({
      enabled: z.boolean().optional(),
      triggers: z
        .array(z.enum(['dojo_run_succeeded', 'eval_suite_passed', 'skill_evolved', 'collab_resolved']))
        .max(10)
        .optional(),
      maxRetained: z.number().int().min(5).max(200).optional(),
      dedupeIdenticalState: z.boolean().optional(),
    })
    const parsed = schema.safeParse(req.body)
    if (!parsed.success) {
      sendRedactedJson(res, 400, { error: parsed.error.issues[0]?.message ?? 'Nieprawidłowa konfiguracja Auto-Snapshot.' })
      return
    }
    try {
      const config = await stores.snapshots.updateConfig({
        ...parsed.data,
        triggers: parsed.data.triggers
          ? parsed.data.triggers.filter((t) => ALL_AUTO_MILESTONES.includes(t))
          : undefined,
      })
      sendRedactedJson(res, 200, { config })
    } catch (error) {
      sendRedactedJson(res, 500, { error: describeError(error) })
    }
  })

  app.post('/api/snapshots', requireScope('admin'), requireOperatorRole, async (req, res) => {
    const schema = z.object({
      label: z.string().trim().min(2, 'Podaj nazwę punktu kontrolnego (min. 2 znaki).').max(200),
    })
    const parsed = schema.safeParse(req.body)
    if (!parsed.success) {
      sendRedactedJson(res, 400, { error: parsed.error.issues[0]?.message ?? 'Nieprawidłowa etykieta snapshotu.' })
      return
    }
    try {
      const caller = (req as Request & { caller: AuthenticatedCaller }).caller
      const created = await stores.snapshots.createCheckpoint(
        { memory: stores.memory, graph: stores.graph, skills: stores.skills },
        {
          label: parsed.data.label,
          milestone: 'manual_checkpoint',
          triggeredBy: caller.label,
          force: true,
        },
      )
      hub.publish('snapshot_created', {
        snapshotId: created.snapshot.id,
        milestone: 'manual_checkpoint',
        stateRootHash: created.snapshot.envelope.stateRootHash,
      })
      sendRedactedJson(res, 201, created)
    } catch (error) {
      sendRedactedJson(res, 500, { error: describeError(error) })
    }
  })

  app.get('/api/snapshots/:id', requireScope('memory:read'), async (req, res) => {
    try {
      const snapshot = await stores.snapshots.get(req.params.id!)
      if (!snapshot) {
        sendRedactedJson(res, 404, { error: `Nie znaleziono snapshotu "${req.params.id}".` })
        return
      }
      const [verification, diff] = await Promise.all([
        stores.snapshots.verifySnapshot(snapshot.id),
        stores.snapshots.diffWithWorkspace(snapshot.id, {
          memory: stores.memory,
          graph: stores.graph,
          skills: stores.skills,
        }),
      ])
      sendRedactedJson(res, 200, { snapshot, verification, diff })
    } catch (error) {
      sendRedactedJson(res, 500, { error: describeError(error) })
    }
  })

  app.post('/api/snapshots/:id/verify', requireScope('memory:read'), async (req, res) => {
    try {
      const verification = await stores.snapshots.verifySnapshot(req.params.id!)
      if (!verification) {
        sendRedactedJson(res, 404, { error: `Nie znaleziono snapshotu "${req.params.id}".` })
        return
      }
      const diff = await stores.snapshots.diffWithWorkspace(req.params.id!, {
        memory: stores.memory,
        graph: stores.graph,
        skills: stores.skills,
      })
      sendRedactedJson(res, 200, { verification, diff })
    } catch (error) {
      sendRedactedJson(res, 500, { error: describeError(error) })
    }
  })

  app.post('/api/snapshots/:id/restore', requireScope('admin'), requireOperatorRole, async (req, res) => {
    try {
      const caller = (req as Request & { caller: AuthenticatedCaller }).caller
      const result = await stores.snapshots.restoreSnapshot(
        req.params.id!,
        { memory: stores.memory, graph: stores.graph, skills: stores.skills },
        caller.label,
      )
      hub.publish('snapshot_created', {
        snapshotId: result.safetyBackupSnapshot.id,
        restoredSnapshotId: result.restoredSnapshot.id,
        milestone: 'pre_restore_safety',
      })
      sendRedactedJson(res, 200, result)
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.delete('/api/snapshots/:id', requireScope('admin'), requireOperatorRole, async (req, res) => {
    try {
      const deleted = await stores.snapshots.delete(req.params.id!)
      sendRedactedJson(res, deleted ? 200 : 404, { deleted })
    } catch (error) {
      sendRedactedJson(res, 500, { error: describeError(error) })
    }
  })

  app.get('/api/reflections', requireScope('traces:read'), requireOperatorRole, async (req, res) => {
    const sessionId = typeof req.query.sessionId === 'string' && req.query.sessionId ? req.query.sessionId : undefined
    const reports = await stores.reflections.list(sessionId)
    const lang = resolveServerLang(req.query.lang, req.header('accept-language'))
    sendRedactedJson(res, 200, localizeSeed({ reports }, lang))
  })

  app.post('/api/reflections/generate', requireScope('admin'), requireOperatorRole, async (req, res) => {
    const schema = z.object({
      sessionId: z.string().min(1).max(120),
      providerId: z.string().max(80).nullable().optional(),
      model: z.string().max(160).nullable().optional(),
      mode: z.enum(['auto', 'deterministic']).optional(),
    })
    const parsed = schema.safeParse(req.body)
    if (!parsed.success) {
      sendRedactedJson(res, 400, { error: 'Wskaż identyfikator sesji do analizy refleksyjnej.' })
      return
    }
    try {
      const report = await generateSessionReflectionWithGemini(stores, parsed.data.sessionId, {
        providerId: parsed.data.providerId,
        model: parsed.data.model,
        mode: parsed.data.mode,
        lang: resolveServerLang(req.query.lang, req.header('accept-language')),
      })
      hub.publish('reflection_created', { reportId: report.id, sessionId: report.sessionId })
      sendRedactedJson(res, 201, { report })
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.post('/api/reflections/:id/proposals/:proposalId/decide', requireScope('admin'), requireOperatorRole, async (req, res) => {
    const schema = z.object({ decision: z.enum(['apply', 'reject']) })
    const parsed = schema.safeParse(req.body)
    if (!parsed.success) {
      sendRedactedJson(res, 400, { error: 'Wymagana decyzja: apply lub reject.' })
      return
    }
    try {
      const caller = (req as Request & { caller: AuthenticatedCaller }).caller
      const result = await stores.reflections.decideProposal(
        req.params.id!, req.params.proposalId!, parsed.data.decision === 'apply' ? 'applied' : 'rejected',
        async (report, proposal, prepare) => {
          const prior = proposal.preparedWrite
          const author = prior?.author ?? caller.label
          const digest = (record: unknown) => createHash('sha256').update(JSON.stringify(record)).digest('hex')
          const writeId = digest([report.id, proposal.id])
          if (prior && proposal.kind === 'memory_rule' &&
              (await stores.memory.get(prior.targetId))?.lastReflectionWrite === writeId) {
            return { targetId: prior.targetId, versionId: prior.versionId, author }
          }
          if (proposal.kind === 'skill_patch') {
            const existingSkill = await stores.skills.read(proposal.targetName)
            const saved = await stores.skills.save({
              name: existingSkill?.name ?? proposal.targetName,
              description: proposal.proposedDescription ?? existingSkill?.description ?? proposal.title,
              instructions: proposal.proposedContent,
              overwrite: true,
              author,
              reason: `Zastosowano wnioski z refleksji ${report.id}: ${proposal.title}`,
              reflectionId: report.id,
              reflectionWriteId: writeId,
              recovery: prior,
              prepareWrite: write => prepare({ ...write, author }),
            })
            return { targetId: saved.record.slug, versionId: saved.version.versionId, author }
          }
          const mem = await stores.memory.set(
            proposal.targetName,
            proposal.proposedContent,
            proposal.tags ?? ['reflection', 'lesson-learned'],
            'overwrite',
            {
              author, sessionId: report.sessionId,
              reflection: {
                id: writeId,
                recovering: !!prior,
                prepare: (targetId, previous) => prepare({
                  targetId, versionId: 'memory', author, before: digest(previous), contentHash: writeId,
                }),
              },
            },
          )
          return { targetId: mem.key, versionId: 'memory', author }
        },
        async (report, proposal, receipt) => {
          const skill = proposal.kind === 'skill_patch'
          if (skill) {
            await stores.skillGate.registerCandidate(proposal.targetName, receipt.targetId)
          }
          await stores.graph.addEdge({
            fromKind: 'reflection',
            fromId: report.id,
            toKind: skill ? 'skill' : 'memory',
            toId: receipt.targetId,
            relation: skill ? 'improves_skill' : 'evidences_finding',
            note: skill ? `Utworzono wersję ${receipt.versionId}` : proposal.title,
            author: receipt.author,
          })
        },
      )
      if (result.kind === 'missing_report') {
        sendRedactedJson(res, 404, { error: 'Nie znaleziono raportu refleksji.' })
        return
      }
      if (result.kind === 'missing_proposal') {
        sendRedactedJson(res, 404, { error: 'Nie znaleziono propozycji w raporcie.' })
        return
      }
      if (result.kind === 'conflict') {
        const lang = resolveServerLang(req.query.lang, req.header('accept-language'))
        sendRedactedJson(res, 409, { code: 'PROPOSAL_ALREADY_DECIDED', error: st(lang, 'reflections.decisionConflict') })
        return
      }
      const { report, proposal } = result
      if (proposal.status === 'rejected') {
        sendRedactedJson(res, 200, { report })
        return
      }
      if (result.kind === 'committed') {
        await stores.snapshots
          .createCheckpoint(
            { memory: stores.memory, graph: stores.graph, skills: stores.skills },
            {
              label: `Ewolucja z refleksji: ${proposal.title}`,
              milestone: 'skill_evolved',
              triggeredBy: caller.label,
              sessionId: report.sessionId,
              skillSlug: proposal.kind === 'skill_patch' ? proposal.targetName : null,
            },
          )
          .then((snap) => {
            if (snap.created) {
              hub.publish('snapshot_created', {
                snapshotId: snap.snapshot.id,
                milestone: 'skill_evolved',
                stateRootHash: snap.snapshot.envelope.stateRootHash,
              })
            }
          })
          .catch(() => undefined)
      }
      sendRedactedJson(res, 200, { report, appliedVersionId: proposal.appliedVersionId })
    } catch (error) {
      if (error instanceof ReflectionTargetChanged) {
        const lang = resolveServerLang(req.query.lang, req.header('accept-language'))
        sendRedactedJson(res, 409, { code: 'REFLECTION_TARGET_CHANGED', error: st(lang, 'reflections.targetChanged') })
        return
      }
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  // --- Knowledge Graph & Memory ---
  app.get('/api/graph', requireScope('memory:read'), async (_req, res) => {
    const snapshot = await buildGraphSnapshot(stores)
    sendRedactedJson(res, 200, snapshot)
  })

  app.post('/api/graph/edges', requireScope('admin'), requireOperatorRole, async (req, res) => {
    const schema = z.object({
      fromKind: z.enum(['memory', 'skill', 'task', 'trace', 'session', 'handover', 'reflection', 'eval', 'run']),
      fromId: z.string().min(1).max(200),
      toKind: z.enum(['memory', 'skill', 'task', 'trace', 'session', 'handover', 'reflection', 'eval', 'run']),
      toId: z.string().min(1).max(200),
      relation: z.enum([
        'derived_from_trace',
        'validates_skill',
        'improves_skill',
        'relates_to',
        'blocks_task',
        'produced_by_run',
        'evidences_finding',
        'authored_in_session',
      ]),
      note: z.string().max(400).optional(),
    })
    const parsed = schema.safeParse(req.body)
    if (!parsed.success) {
      sendRedactedJson(res, 400, { error: 'Nieprawidłowa definicja krawędzi grafu.' })
      return
    }
    const caller = (req as Request & { caller: AuthenticatedCaller }).caller
    const edge = await stores.graph.addEdge({
      fromKind: parsed.data.fromKind as GraphEntityKind,
      fromId: parsed.data.fromId,
      toKind: parsed.data.toKind as GraphEntityKind,
      toId: parsed.data.toId,
      relation: parsed.data.relation as GraphRelation,
      note: parsed.data.note,
      author: caller.label,
    })
    sendRedactedJson(res, 201, { edge })
  })

  app.delete('/api/graph/edges/:id', requireScope('admin'), requireOperatorRole, async (req, res) => {
    const removed = await stores.graph.removeEdge(req.params.id!)
    sendRedactedJson(res, removed ? 200 : 404, { removed })
  })

  app.post('/api/graph/search', requireScope('memory:read'), async (req, res) => {
    const schema = z.object({
      query: z.string().min(1).max(300),
      kinds: z
        .array(z.enum(['memory', 'skill', 'task', 'trace', 'session', 'handover', 'reflection', 'eval', 'run']))
        .max(9)
        .optional(),
      limit: z.number().int().min(1).max(100).optional(),
    })
    const parsed = schema.safeParse(req.body)
    if (!parsed.success) {
      sendRedactedJson(res, 400, { error: 'Podaj frazę zapytania.' })
      return
    }
    const [fullText, lexicalMem, semantic] = await Promise.all([
      searchMemoryGraph(stores, {
        query: parsed.data.query,
        kinds: parsed.data.kinds as GraphEntityKind[] | undefined,
        limit: parsed.data.limit ?? 40,
      }),
      stores.memory.search({ query: parsed.data.query, limit: 12, offset: 0 }),
      querySemanticEmbeddings(stores, parsed.data.query, 8).catch(() => ({ usedEmbeddings: false, hits: [] })),
    ])
    sendRedactedJson(res, 200, {
      ...fullText,
      lexicalHits: lexicalMem.hits,
      semanticUsed: semantic.usedEmbeddings,
      semanticHits: semantic.hits,
    })
  })

  // --- ECC point 4: opt-in project instincts ---
  const instinctProjectSchema = z
    .string()
    .trim()
    .min(1)
    .max(64)
    .regex(INSTINCT_PROJECT_PATTERN, 'Invalid project id.')
  const instinctOptIn = () => stores.config.instinctsEnabled === true && stores.instincts.enabled
  const instinctOwner = (req: Request): string => {
    const caller = (req as Request & { caller?: AuthenticatedCaller }).caller
    return caller?.tokenId ?? `tok_${bearerHash(req)}`
  }
  app.get('/api/instincts', requireScope('memory:read'), async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    const rawProject = typeof req.query.projectId === 'string' ? req.query.projectId.trim() : ''
    if (rawProject && !INSTINCT_PROJECT_PATTERN.test(rawProject)) {
      sendRedactedJson(res, 400, { error: 'Invalid project id.' })
      return
    }
    const owner = instinctOwner(req)
    const master = instinctOptIn()
    if (!rawProject) {
      sendRedactedJson(res, 200, {
        ok: true,
        enabled: master,
        hooksEnabled: stores.config.instinctHooksEnabled === true,
        instincts: stores.instincts.listAll(owner),
        limits: { maxPerProject: 20, maxGlobal: 100 },
      })
      return
    }
    const review = stores.instincts.review(owner, rawProject)
    sendRedactedJson(res, 200, {
      ok: true,
      enabled: master,
      projectEnabled: master && review.projectEnabled,
      hooksEnabled: stores.config.instinctHooksEnabled === true,
      instincts: review.instincts,
      limits: review.limits,
    })
  })
  app.post('/api/instincts', requireScope('memory:write'), async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    const schema = z.object({
      projectId: instinctProjectSchema,
      id: z.string().regex(INSTINCT_ID_PATTERN).optional(),
      trigger: z.string().trim().min(1).max(INSTINCT_TRIGGER_MAX),
      action: z.string().trim().min(1).max(INSTINCT_ACTION_MAX),
      source: z.enum(INSTINCT_SOURCES).optional(),
      evidence: z
        .object({
          successes: z.number().int().min(0).max(1_000_000),
          failures: z.number().int().min(0).max(1_000_000),
        })
        .optional(),
    })
    const parsed = schema.safeParse(req.body)
    if (!parsed.success) {
      sendRedactedJson(res, 400, { error: parsed.error.issues[0]?.message ?? 'Invalid instinct.' })
      return
    }
    if (!instinctOptIn()) {
      sendRedactedJson(res, 403, { error: 'Instincts are disabled. Set AGENT_ENV_INSTINCTS_ENABLED=1 first.' })
      return
    }
    try {
      const owner = instinctOwner(req)
      if (!stores.instincts.isProjectEnabled(owner, parsed.data.projectId)) {
        sendRedactedJson(res, 403, { error: 'Project opt-in is off. Enable the project with explicit user consent first.' })
        return
      }
      const extraSecrets = await stores.secrets.rawValues().catch(() => [] as string[])
      const result = await stores.instincts.save(owner, parsed.data, extraSecrets)
      sendRedactedJson(res, 201, { ok: true, ...result })
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })
  app.post('/api/instincts/toggle', requireScope('admin'), requireOperatorRole, async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    const schema = z.object({ projectId: instinctProjectSchema, enabled: z.boolean() })
    const parsed = schema.safeParse(req.body)
    if (!parsed.success) {
      sendRedactedJson(res, 400, { error: parsed.error.issues[0]?.message ?? 'Invalid project opt-in.' })
      return
    }
    if (!instinctOptIn()) {
      sendRedactedJson(res, 403, { error: 'Instincts are disabled. Set AGENT_ENV_INSTINCTS_ENABLED=1 first.' })
      return
    }
    try {
      const result = await stores.instincts.setProjectEnabled(instinctOwner(req), parsed.data.projectId, parsed.data.enabled)
      sendRedactedJson(res, 200, { ok: true, ...result, hooksEnabled: stores.config.instinctHooksEnabled === true })
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })
  app.post('/api/instincts/review', requireScope('memory:read'), async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    const schema = z.object({
      projectId: instinctProjectSchema,
      id: z.string().regex(INSTINCT_ID_PATTERN).optional(),
    })
    const parsed = schema.safeParse(req.body)
    if (!parsed.success) {
      sendRedactedJson(res, 400, { error: parsed.error.issues[0]?.message ?? 'Invalid review request.' })
      return
    }
    try {
      const owner = instinctOwner(req)
      const master = instinctOptIn()
      const review = stores.instincts.review(owner, parsed.data.projectId, parsed.data.id)
      sendRedactedJson(res, 200, {
        ok: true,
        ...review,
        enabled: master,
        projectEnabled: master && review.projectEnabled,
        hooksEnabled: stores.config.instinctHooksEnabled === true,
      })
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })
  app.delete('/api/instincts/:id', requireScope('memory:write'), async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    const projectId = typeof req.query.projectId === 'string' ? req.query.projectId.trim() : ''
    if (!INSTINCT_PROJECT_PATTERN.test(projectId) || !INSTINCT_ID_PATTERN.test(req.params.id ?? '')) {
      sendRedactedJson(res, 400, { error: 'Invalid project or instinct id.' })
      return
    }
    try {
      const removed = await stores.instincts.delete(instinctOwner(req), projectId, req.params.id!)
      if (!removed) {
        sendRedactedJson(res, 404, { ok: false, removed: false, id: req.params.id })
        return
      }
      sendRedactedJson(res, 200, { ok: true, removed: true, id: req.params.id })
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  // --- Team Memory Governance (E3) ---
  const teamMemoryGovernanceStore = new TeamMemoryGovernanceStore(stores.config.home)

  app.get('/api/memory/governance', requireScope('memory:read'), async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    const rawStatus = typeof req.query.status === 'string' ? req.query.status.trim() : ''
    const validStatus: TeamMemoryProposalStatus | undefined =
      rawStatus === 'pending' || rawStatus === 'approved' || rawStatus === 'rejected' || rawStatus === 'auto_approved'
        ? rawStatus
        : undefined
    const caller = (req as Request & { caller?: AuthenticatedCaller }).caller
    const isAdmin = caller?.scopes?.includes('admin') ?? false
    const canWrite = caller?.scopes?.includes('memory:write') ?? false
    const effectiveRole: TeamMemoryRole = isAdmin ? 'admin' : canWrite ? 'contributor' : 'viewer'
    const snap = await teamMemoryGovernanceStore.snapshot(validStatus, effectiveRole)
    sendRedactedJson(res, 200, { ok: true, role: effectiveRole, ...snap })
  })

  app.put('/api/memory/governance/rules', requireScope('admin'), requireOperatorRole, async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    const roleEnum = z.enum(['viewer', 'contributor', 'maintainer', 'admin'])
    const schema = z.object({
      rules: z
        .array(
          z.object({
            prefix: z.string().min(1).max(120),
            visibility: z.enum(['public', 'team', 'restricted']),
            readableRoles: z.array(roleEnum).min(1),
            writableRoles: z.array(roleEnum),
            requireReviewForRoles: z.array(roleEnum),
            reviewerRoles: z.array(roleEnum).min(1),
            allowSelfApproval: z.boolean().default(false),
          }),
        )
        .min(1)
        .max(50),
    })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, { ok: false, error: 'invalid-memory-governance-rules' })
      return
    }
    const rules = await teamMemoryGovernanceStore.setRules(parsed.data.rules)
    sendRedactedJson(res, 200, { ok: true, rules })
  })

  app.get('/api/memory/governance/visible', requireScope('memory:read'), async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    const caller = (req as Request & { caller?: AuthenticatedCaller }).caller
    const isAdmin = caller?.scopes?.includes('admin') ?? false
    const canWrite = caller?.scopes?.includes('memory:write') ?? false
    const requestedRole = typeof req.query.role === 'string' ? req.query.role.trim() : ''
    const effectiveRole: TeamMemoryRole =
      isAdmin && isValidTeamMemoryRole(requestedRole)
        ? requestedRole
        : isAdmin
          ? 'admin'
          : canWrite
            ? 'contributor'
            : 'viewer'
    const [rules, records] = await Promise.all([
      teamMemoryGovernanceStore.getRules(),
      stores.memory.list(),
    ])
    const items = filterVisibleMemoryRecords(records, effectiveRole, rules)
    sendRedactedJson(res, 200, { ok: true, role: effectiveRole, total: items.length, items })
  })

  app.post('/api/memory/governance/proposals', requireScope('memory:write'), async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    const schema = z.object({
      key: z.string().min(1).max(200),
      value: z.string().min(1).max(100_000),
      tags: z.array(z.string().min(1).max(40)).max(20).optional(),
      reason: z.string().max(1000).optional(),
      authorRole: z.enum(['viewer', 'contributor', 'maintainer', 'admin']).optional(),
      applyIfDirect: z.boolean().optional().default(true),
    })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, { ok: false, error: 'invalid-memory-proposal-request' })
      return
    }
    const caller = (req as Request & { caller?: AuthenticatedCaller }).caller
    const isAdmin = caller?.scopes?.includes('admin') ?? false
    const authorRole: TeamMemoryRole = isAdmin
      ? (parsed.data.authorRole ?? 'admin')
      : parsed.data.authorRole === 'viewer'
        ? 'viewer'
        : 'contributor'
    const result = await teamMemoryGovernanceStore.proposeChange({
      key: parsed.data.key,
      value: parsed.data.value,
      tags: parsed.data.tags,
      author: caller?.label ?? 'agent',
      authorRole,
      reason: parsed.data.reason,
      memoryStore: stores.memory,
      applyIfDirect: parsed.data.applyIfDirect,
    })
    sendRedactedJson(res, result.statusCode, result)
  })

  app.post('/api/memory/governance/proposals/:id/review', requireScope('admin'), requireOperatorRole, async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    const schema = z.object({
      decision: z.enum(['approve', 'reject']),
      comment: z.string().max(1000).optional(),
    })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, { ok: false, error: 'invalid-memory-review-request' })
      return
    }
    const caller = (req as Request & { caller?: AuthenticatedCaller }).caller
    const result = await teamMemoryGovernanceStore.reviewProposal({
      proposalId: req.params.id!,
      reviewer: caller?.label ?? 'operator',
      reviewerRole: 'admin',
      decision: parsed.data.decision,
      comment: parsed.data.comment,
      memoryStore: stores.memory,
    })
    sendRedactedJson(res, result.statusCode, result)
  })

  // --- Memory CRUD ---
  app.get('/api/memory', requireScope('memory:read'), async (req, res) => {
    const q = typeof req.query.q === 'string' ? req.query.q.trim() : ''
    const lang = resolveServerLang(req.query.lang, req.header('accept-language'))
    const caller = (req as Request & { caller?: AuthenticatedCaller }).caller
    const isAdmin = caller?.scopes?.includes('admin') ?? false
    const canWrite = caller?.scopes?.includes('memory:write') ?? false
    const effectiveRole: TeamMemoryRole = isAdmin ? 'admin' : canWrite ? 'contributor' : 'viewer'
    const rules = await teamMemoryGovernanceStore.getRules()
    if (q) {
      const search = await stores.memory.search({ query: q, limit: 50, offset: 0 })
      const full = await Promise.all(search.hits.map((h) => stores.memory.get(h.key)))
      const visible = filterVisibleMemoryRecords(full.filter((record): record is NonNullable<typeof record> => Boolean(record)), effectiveRole, rules)
      sendRedactedJson(res, 200, localizeSeed({ items: visible }, lang))
      return
    }
    const items = filterVisibleMemoryRecords(await stores.memory.list(), effectiveRole, rules)
    sendRedactedJson(res, 200, localizeSeed({ items }, lang))
  })

  app.post('/api/memory', requireScope('admin'), requireOperatorRole, async (req, res) => {
    const schema = z.object({
      key: z.string().min(1).max(200),
      value: z.string().min(1).max(100_000),
      tags: z.array(z.string().min(1).max(40)).max(20).optional(),
      mode: z.enum(['overwrite', 'append']).default('overwrite'),
    })
    const parsed = schema.safeParse(req.body)
    if (!parsed.success) {
      sendRedactedJson(res, 400, { error: parsed.error.issues[0]?.message ?? 'Nieprawidłowa notatka pamięci.' })
      return
    }
    const caller = (req as Request & { caller: AuthenticatedCaller }).caller
    const record = await stores.memory.set(parsed.data.key, parsed.data.value, parsed.data.tags, parsed.data.mode, {
      author: caller.label,
    })
    if (isGeminiConfigured()) {
      void indexEntityEmbedding(stores, {
        kind: 'memory',
        id: record.key,
        title: record.key,
        excerpt: record.value.slice(0, 200),
        text: `${record.key}\n${record.tags.join(', ')}\n${record.value}`,
      }).catch(() => undefined)
    }
    const tabHeader = typeof req.headers['x-mcp-tab-id'] === 'string' ? req.headers['x-mcp-tab-id'] : 'tab_primary_console'
    const syncOutcome = await stores.coordinationHub
      .recordAgentStateSyncEvent(
        {
          policies: stores.policies,
          skills: stores.skills,
          memory: stores.memory,
        },
        {
          domain: 'shared_memory',
          action: 'memory_key_upserted',
          entityKey: record.key,
          summary: `Zaktualizowano klucz współdzielonej pamięci MCP "${record.key}" (tryb: ${parsed.data.mode}) — natychmiastowa propagacja do wszystkich otwartych kart i sesji agentów.`,
          originTabId: tabHeader,
          originActor: caller.label,
          payload: {
            key: record.key,
            tags: record.tags,
            mode: parsed.data.mode,
          },
        },
      )
      .catch(() => null)
    if (syncOutcome) {
      hub.publish('agent_state_sync', {
        event: syncOutcome.event,
        monotonicRevision: syncOutcome.statusReport.monotonicRevision,
        stateVectorSha256: syncOutcome.statusReport.stateVectorSha256,
      })
    }
    sendRedactedJson(res, 201, { record, stateSyncEvent: syncOutcome?.event ?? null })
  })

  app.delete('/api/memory', requireScope('admin'), requireOperatorRole, async (req, res) => {
    const key = typeof req.query.key === 'string' ? req.query.key : ''
    if (!key) {
      sendRedactedJson(res, 400, { error: 'Brak klucza notatki.' })
      return
    }
    const deleted = await stores.memory.delete(key)
    if (deleted) {
      const tabHeader = typeof req.headers['x-mcp-tab-id'] === 'string' ? req.headers['x-mcp-tab-id'] : 'tab_primary_console'
      const caller = (req as Request & { caller?: AuthenticatedCaller }).caller
      const syncOutcome = await stores.coordinationHub
        .recordAgentStateSyncEvent(
          {
            policies: stores.policies,
            skills: stores.skills,
            memory: stores.memory,
          },
          {
            domain: 'shared_memory',
            action: 'memory_key_deleted',
            entityKey: key,
            summary: `Usunięto klucz współdzielonej pamięci MCP "${key}" i rozgłoszono zmianę do aktywnych sesji.`,
            originTabId: tabHeader,
            originActor: caller?.label ?? 'operator',
            payload: { key, deleted: true },
          },
        )
        .catch(() => null)
      if (syncOutcome) {
        hub.publish('agent_state_sync', {
          event: syncOutcome.event,
          monotonicRevision: syncOutcome.statusReport.monotonicRevision,
          stateVectorSha256: syncOutcome.statusReport.stateVectorSha256,
        })
      }
    }
    sendRedactedJson(res, deleted ? 200 : 404, { deleted })
  })

  // --- Tasks & Handovers ---
  app.get('/api/tasks', requireScope('traces:read'), async (req, res) => {
    const query = z.object({
      jobFilter: z.enum(['all', 'active', 'expired', 'working', 'input_required', 'failed', 'completed', 'cancelled']).default('all'),
      jobQuery: z.string().trim().max(120).default(''),
      jobOffset: z.coerce.number().int().min(0).max(Number.MAX_SAFE_INTEGER).default(0),
      jobLimit: z.coerce.number().int().min(1).max(100).default(50),
    }).safeParse(req.query)
    if (!query.success) {
      res.status(400).json({ error: query.error.issues[0]?.message })
      return
    }
    const { jobFilter, jobOffset, jobLimit, jobQuery } = query.data
    const caller = (req as Request & { caller: AuthenticatedCaller }).caller
    const [items, counts, handovers] = await Promise.all([
      stores.tasks.list({ limit: 200 }),
      stores.tasks.counts(),
      stores.handovers.list(50),
    ])
    // Roadmap P5: the durable task records the Tasks extension writes, on the
    // same response as the workspace board so the queue panel reads one URL.
    // R173: a non-admin token sees only its own tasks; the operator sees all.
    const ownerTokenId = caller.role === 'admin' ? null : caller.tokenId ?? ''
    const queue = await stores.taskJobs.page(Date.now(), jobOffset, jobLimit, jobFilter, jobQuery, ownerTokenId)
    const lang = resolveServerLang(req.query.lang, req.header('accept-language'))
    sendRedactedJson(
      res,
      200,
      localizeSeed(
        {
          items,
          counts,
          handovers,
          taskJobs: queue.items,
          taskDiagnostics: queue.diagnostics,
          taskSummary: queue.counts,
          taskPage: queue.page,
        },
        lang,
      ),
    )
  })

  app.post('/api/tasks', requireScope('admin'), requireOperatorRole, async (req, res) => {
    const schema = z.object({
      title: z.string().trim().min(1).max(240),
      note: z.string().max(2000).optional(),
      status: z.enum(TASK_STATUSES).default('todo'),
    })
    const parsed = schema.safeParse(req.body)
    if (!parsed.success) {
      sendRedactedJson(res, 400, { error: 'Nieprawidłowe zadanie.' })
      return
    }
    const caller = (req as Request & { caller: AuthenticatedCaller }).caller
    const task = await stores.tasks.add({
      title: parsed.data.title,
      note: parsed.data.note,
      status: parsed.data.status as TaskStatus,
      agent: caller.label,
    })
    sendRedactedJson(res, 201, { task })
  })

  app.patch('/api/tasks/:id', requireScope('admin'), requireOperatorRole, async (req, res) => {
    const schema = z.object({
      status: z.enum(TASK_STATUSES).optional(),
      expectedUpdatedAt: z.string().datetime().optional(),
      title: z.string().trim().min(1).max(240).optional(),
      note: z.string().max(2000).optional(),
    })
    const parsed = schema.safeParse(req.body)
    if (!parsed.success) {
      sendRedactedJson(res, 400, { error: 'Nieprawidłowa aktualizacja zadania.' })
      return
    }
    const caller = (req as Request & { caller: AuthenticatedCaller }).caller
    let updated
    try {
      updated = await stores.tasks.update(req.params.id!, { ...parsed.data, agent: caller.label })
    } catch (error) {
      if (!(error instanceof TaskConflictError)) throw error
      sendRedactedJson(res, 409, { code: 'TASK_CONFLICT', error: error.message })
      return
    }
    if (!updated) {
      sendRedactedJson(res, 404, { error: 'Nie znaleziono zadania.' })
      return
    }
    sendRedactedJson(res, 200, { task: updated.task, before: updated.before })
  })

  app.delete('/api/tasks/:id', requireScope('admin'), requireOperatorRole, async (req, res) => {
    const revision = z.string().datetime().optional().safeParse(req.query.expectedUpdatedAt)
    if (!revision.success) {
      sendRedactedJson(res, 400, { error: 'Nieprawidłowa aktualizacja zadania.' })
      return
    }
    try {
      const removed = await stores.tasks.remove(req.params.id!, revision.data)
      sendRedactedJson(res, removed ? 200 : 404, { removed })
    } catch (error) {
      if (!(error instanceof TaskConflictError)) throw error
      sendRedactedJson(res, 409, { code: 'TASK_CONFLICT', error: error.message })
    }
  })

  // --- Verifiable Goals & Execution Plans ---
  const goalVerifyDeps = {
    config: stores.config,
    memory: stores.memory,
    skills: stores.skills,
    tasks: stores.tasks,
    evals: stores.evals,
  }

  app.get('/api/goals', requireScope('traces:read'), requireOperatorRole, async (req, res) => {
    try {
      const statusRaw = typeof req.query.status === 'string' ? req.query.status : undefined
      const status =
        statusRaw && (GOAL_STATUSES as readonly string[]).includes(statusRaw)
          ? (statusRaw as (typeof GOAL_STATUSES)[number])
          : undefined
      const [items, counts] = await Promise.all([stores.goals.list({ status, limit: 100 }), stores.goals.counts()])
      const lang = resolveServerLang(req.query.lang, req.header('accept-language'))
      sendRedactedJson(res, 200, localizeSeed({ items, counts }, lang))
    } catch (error) {
      sendRedactedJson(res, 500, { error: describeError(error) })
    }
  })

  app.post('/api/goals', requireScope('admin'), requireOperatorRole, async (req, res) => {
    const schema = z.object({
      title: z.string().min(2).max(160),
      objective: z.string().min(4).max(4000),
      priority: z.enum(GOAL_PRIORITIES).default('medium'),
      tags: z.array(z.string().min(1).max(40)).max(20).optional().default([]),
      criteria: z
        .array(
          z.object({
            title: z.string().min(1).max(240),
            kind: z.enum(GOAL_CRITERION_KINDS).default('manual'),
            target: z.string().max(300).nullable().optional(),
            expectedText: z.string().max(300).nullable().optional(),
          }),
        )
        .max(30)
        .optional()
        .default([]),
      linkedTaskIds: z.array(z.string().min(1).max(80)).max(50).optional().default([]),
      linkedMemoryKeys: z.array(z.string().min(1).max(200)).max(50).optional().default([]),
      linkedSkillSlugs: z.array(z.string().min(1).max(120)).max(30).optional().default([]),
      createTasksFromCriteria: z.boolean().optional().default(false),
    })
    const parsed = schema.safeParse(req.body)
    if (!parsed.success) {
      sendRedactedJson(res, 400, { error: 'Nieprawidłowa definicja celu lub kryteriów.' })
      return
    }
    try {
      const caller = (req as Request & { caller: AuthenticatedCaller }).caller
      const linkedTaskIds = [...parsed.data.linkedTaskIds]
      if (parsed.data.createTasksFromCriteria && parsed.data.criteria.length > 0) {
        for (const crit of parsed.data.criteria.slice(0, 15)) {
          const task = await stores.tasks.add({
            title: `[Cel: ${parsed.data.title.slice(0, 40)}] ${crit.title}`,
            note: crit.target ? `Kryterium ${crit.kind}: ${crit.target}` : `Kryterium ${crit.kind}`,
            agent: caller.label,
          })
          linkedTaskIds.push(task.id)
        }
      }
      const goal = await stores.goals.create({
        title: parsed.data.title,
        objective: parsed.data.objective,
        priority: parsed.data.priority,
        tags: parsed.data.tags,
        criteria: parsed.data.criteria,
        linkedTaskIds,
        linkedMemoryKeys: parsed.data.linkedMemoryKeys,
        linkedSkillSlugs: parsed.data.linkedSkillSlugs,
        ownerAgent: caller.label,
      })
      hub.publish('goals_updated', { action: 'created', goalId: goal.id })
      sendRedactedJson(res, 201, { goal })
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.get('/api/goals/:id', requireScope('traces:read'), requireOperatorRole, async (req, res) => {
    const goal = await stores.goals.get(req.params.id!)
    if (!goal) {
      sendRedactedJson(res, 404, { error: 'Nie znaleziono celu.' })
      return
    }
    sendRedactedJson(res, 200, { goal })
  })

  app.patch('/api/goals/:id', requireScope('admin'), requireOperatorRole, async (req, res) => {
    const schema = z.object({
      title: z.string().min(2).max(160).optional(),
      objective: z.string().min(4).max(4000).optional(),
      status: z.enum(GOAL_STATUSES).optional(),
      priority: z.enum(GOAL_PRIORITIES).optional(),
      tags: z.array(z.string().min(1).max(40)).max(20).optional(),
      nextAction: z.string().max(500).nullable().optional(),
      addCriteria: z
        .array(
          z.object({
            title: z.string().min(1).max(240),
            kind: z.enum(GOAL_CRITERION_KINDS).default('manual'),
            target: z.string().max(300).nullable().optional(),
            expectedText: z.string().max(300).nullable().optional(),
          }),
        )
        .max(20)
        .optional(),
      updateCriterion: z
        .object({
          criterionId: z.string().min(1).max(80),
          status: z.enum(['pending', 'passed', 'failed']).optional(),
          evidence: z.string().max(600).nullable().optional(),
          title: z.string().min(1).max(240).optional(),
        })
        .optional(),
      linkTaskIds: z.array(z.string().min(1).max(80)).max(30).optional(),
      linkMemoryKeys: z.array(z.string().min(1).max(200)).max(30).optional(),
      linkSkillSlugs: z.array(z.string().min(1).max(120)).max(20).optional(),
    })
    const parsed = schema.safeParse(req.body)
    if (!parsed.success) {
      sendRedactedJson(res, 400, { error: 'Nieprawidłowa aktualizacja celu.' })
      return
    }
    try {
      const updated = await stores.goals.update(req.params.id!, parsed.data)
      if (!updated) {
        sendRedactedJson(res, 404, { error: 'Nie znaleziono celu.' })
        return
      }
      hub.publish('goals_updated', { action: 'updated', goalId: updated.id, progressPct: updated.progressPct })
      sendRedactedJson(res, 200, { goal: updated })
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.post('/api/goals/:id/verify', requireScope('admin'), requireOperatorRole, async (req, res) => {
    try {
      const caller = (req as Request & { caller: AuthenticatedCaller }).caller
      const result = await stores.goals.verify(req.params.id!, goalVerifyDeps, caller.label)
      hub.publish('goals_updated', {
        action: result.newlyAchieved ? 'achieved' : 'verified',
        goalId: result.goal.id,
        progressPct: result.progressPct,
      })
      sendRedactedJson(res, 200, result)
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.post('/api/goals/:id/checkpoints', requireScope('admin'), requireOperatorRole, async (req, res) => {
    const schema = z.object({
      kind: z.enum(['progress', 'decision', 'blocker']).default('progress'),
      summary: z.string().min(2).max(2000),
      nextStep: z.string().max(500).nullable().optional(),
      status: z.enum(GOAL_STATUSES).optional(),
    })
    const parsed = schema.safeParse(req.body)
    if (!parsed.success) {
      sendRedactedJson(res, 400, { error: 'Podaj treść wpisu postępu (min. 2 znaki).' })
      return
    }
    try {
      const caller = (req as Request & { caller: AuthenticatedCaller }).caller
      const goal = await stores.goals.logCheckpoint(req.params.id!, {
        kind: parsed.data.kind,
        summary: parsed.data.summary,
        nextStep: parsed.data.nextStep ?? null,
        status: parsed.data.status,
        agent: caller.label,
      })
      if (!goal) {
        sendRedactedJson(res, 404, { error: 'Nie znaleziono celu.' })
        return
      }
      hub.publish('goals_updated', { action: 'checkpoint', goalId: goal.id })
      sendRedactedJson(res, 201, { goal })
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.get('/api/goals/:id/brief', requireScope('traces:read'), requireOperatorRole, async (req, res) => {
    try {
      const verifyFirst = req.query.verify !== '0' && req.query.verify !== 'false'
      const brief = await stores.goals.buildResumeBrief(req.params.id!, goalVerifyDeps, {
        verifyFirst,
        actor: 'rest-brief',
      })
      sendRedactedJson(res, 200, brief)
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.delete('/api/goals/:id', requireScope('admin'), requireOperatorRole, async (req, res) => {
    const removed = await stores.goals.remove(req.params.id!)
    if (removed) hub.publish('goals_updated', { action: 'deleted', goalId: req.params.id })
    sendRedactedJson(res, removed ? 200 : 404, { removed })
  })

  // --- Workspace Explorer & Sources ---
  app.get('/api/workspace/diagnostics', requireScope('memory:read'), async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    const expected = req.query.revision
    if (expected !== undefined && (typeof expected !== 'string' || !/^[a-f0-9]{40}$/i.test(expected))) {
      sendRedactedJson(res, 400, { error: 'invalid-revision' })
      return
    }
    const projectId = typeof req.query.projectId === 'string' ? req.query.projectId.trim() : ''
    let targetDir = stores.config.workspaceDir
    let logFn = () => stores.git.log(1)
    if (projectId) {
      const resolved = await resolveAllowedProjectPath(stores.config, projectId)
      if (!resolved) {
        sendRedactedJson(res, 404, { error: 'project_not_allowed' })
        return
      }
      targetDir = resolved
      const git = new GitService({ ...stores.config, workspaceDir: resolved })
      logFn = () => git.log(1)
    }
    const result = await workspaceProbe(targetDir, logFn, expected)
    sendRedactedJson(res, 200, result)
  })

  app.get('/api/workspace/projects', requireScope('memory:read'), async (_req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    const result = await listAllowedProjects(stores.config)
    sendRedactedJson(res, 200, result)
  })

  app.get('/api/workspace/binding', requireScope('memory:read'), async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    const expected = req.query.revision
    if (expected !== undefined && (typeof expected !== 'string' || !/^[a-f0-9]{40}$/i.test(expected))) {
      sendRedactedJson(res, 400, { error: 'invalid-revision' })
      return
    }
    const projectId = typeof req.query.projectId === 'string' && req.query.projectId.trim()
      ? req.query.projectId.trim()
      : undefined
    const client = typeof req.query.client === 'string' && req.query.client.trim()
      ? req.query.client.trim().slice(0, 80)
      : undefined
    const requiredScopes = typeof req.query.requiredScopes === 'string' && req.query.requiredScopes.trim()
      ? req.query.requiredScopes.split(',').map((s) => s.trim()).filter(Boolean).slice(0, 12)
      : undefined
    const caller = (req as Request & { caller?: AuthenticatedCaller }).caller
    const result = await diagnoseProjectBinding({
      config: stores.config,
      caller: {
        tokenId: caller?.tokenId ?? `role:${caller?.role ?? 'unknown'}`,
        label: caller?.label ?? 'unknown',
        role: caller?.role ?? 'agent',
        scopes: caller?.scopes ?? [],
        mcpProfile: caller?.mcpProfile ?? null,
      },
      projectId,
      expectedRevision: expected,
      client,
      requiredScopes,
    })
    sendRedactedJson(res, 200, result)
  })

  app.post('/api/workspace/binding/verify', requireScope('memory:read'), async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    const schema = z.object({
      projectId: z.string().min(1).max(64),
      expectedRevision: z.string().regex(/^[a-f0-9]{40}$/i).optional(),
      bindingToken: z.string().min(16).max(128).optional(),
    })
    const parsed = schema.safeParse(req.body)
    if (!parsed.success) {
      sendRedactedJson(res, 400, { ok: false, error: 'invalid-binding-request' })
      return
    }
    const caller = (req as Request & { caller?: AuthenticatedCaller }).caller
    const result = await verifyWriteBinding({
      config: stores.config,
      caller: {
        tokenId: caller?.tokenId ?? `role:${caller?.role ?? 'unknown'}`,
        label: caller?.label ?? 'unknown',
        role: caller?.role ?? 'agent',
        scopes: caller?.scopes ?? [],
        mcpProfile: caller?.mcpProfile ?? null,
      },
      projectId: parsed.data.projectId,
      expectedRevision: parsed.data.expectedRevision,
      bindingToken: parsed.data.bindingToken,
    })
    const status = result.ok ? 200 : result.reason === 'missing_write_scope' ? 403 : 409
    sendRedactedJson(res, status, result)
  })

  app.get('/api/workspace/files', requireScope('memory:read'), async (_req, res) => {
    const entries = await walk(stores.config.workspaceDir, { limit: 250, depth: 3 })
    const filtered = entries.filter(
      (e) =>
        !e.path.startsWith('node_modules') &&
        !e.path.startsWith('.git') &&
        !e.path.startsWith('.agent-env/secrets') &&
        !e.path.startsWith('dist'),
    )
    sendRedactedJson(res, 200, { root: stores.config.workspaceDir, entries: filtered })
  })

  app.get('/api/workspace/file', requireScope('memory:read'), async (req, res) => {
    const relPath = typeof req.query.path === 'string' ? req.query.path.trim() : ''
    if (!relPath) {
      sendRedactedJson(res, 400, { error: 'Podaj ścieżkę względną pliku.' })
      return
    }
    if (relPath.includes('secrets.json') || relPath.startsWith('.env')) {
      sendRedactedJson(res, 403, { error: 'Odczyt plików z sekretami przez eksplorator jest zablokowany.' })
      return
    }
    try {
      const fullPath = await resolveInsideReal(stores.config.workspaceDir, relPath)
      const canonicalName = basename(fullPath)
      if (canonicalName.includes('secrets.json') || canonicalName.startsWith('.env')) {
        sendRedactedJson(res, 403, { error: 'Odczyt plików z sekretami przez eksplorator jest zablokowany.' })
        return
      }
      const content = await readTextFile(fullPath)
      if (content === null) {
        sendRedactedJson(res, 404, { error: 'Plik nie istnieje lub nie jest plikiem tekstowym.' })
        return
      }
      const truncated = content.length > 40_000
      sendRedactedJson(res, 200, {
        path: relPath,
        content: truncated ? content.slice(0, 40_000) : content,
        truncated,
        totalChars: content.length,
      })
    } catch (error) {
      if (error instanceof PathError) {
        sendRedactedJson(res, 403, { error: error.message })
        return
      }
      sendRedactedJson(res, 500, { error: describeError(error) })
    }
  })

  app.get('/api/sources', requireScope('memory:read'), async (_req, res) => {
    await skillSync.hydrate()
    const [sources, catalogInfo] = await Promise.all([
      stores.sources.list(),
      stores.sources.catalogInfo(),
    ])
    sendRedactedJson(res, 200, {
      sources: sources.map((s) => ({
        ...s,
        cachedCount: catalogInfo.get(s.id)?.count ?? null,
        cachedAt: catalogInfo.get(s.id)?.fetchedAt ?? null,
        schedule: catalogSchedule(s, stores.config.skillSyncEnabled),
      })),
      skillSync: skillSync.status(),
    })
  })

  app.post('/api/sources/:id/browse', requireScope('memory:read'), async (req, res) => {
    try {
      const source = await stores.sources.get(req.params.id!)
      if (!source) {
        sendRedactedJson(res, 404, { error: 'Nie znaleziono źródła katalogu.' })
        return
      }
      const query = typeof req.body?.query === 'string' ? req.body.query.trim().toLowerCase() : ''
      const refresh = Boolean(req.body?.refresh)
      const result = await loadCatalog({
        source,
        store: stores.sources,
        config: stores.config,
        ...(query ? { query } : {}),
        refresh,
      })
      const entries = result.catalog.entries
      const skills = query && source.kind !== 'skills-sh'
        ? entries.filter((s) => s.name.toLowerCase().includes(query) || s.description.toLowerCase().includes(query))
        : entries
      sendRedactedJson(res, 200, {
        source: (await stores.sources.get(source.id)) ?? source,
        fromCache: result.fromCache,
        refreshFailed: result.refreshFailed,
        ...(!query || (source.kind !== 'mcp' && source.kind !== 'skills-sh')
          ? { cachedCount: entries.length } : {}),
        fetchedAt: result.catalog.fetchedAt,
        skills: skills.slice(0, 80),
      })
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.post('/api/sources/:id/import', requireScope('admin'), requireOperatorRole, async (req, res) => {
    const schema = z.object({
      name: z.string().min(1).max(120),
      path: z.string().max(512).optional(),
      query: z.string().max(200).optional(),
      overwrite: z.boolean().default(false),
    })
    const parsed = schema.safeParse(req.body)
    if (!parsed.success) {
      sendRedactedJson(res, 400, { error: 'Podaj nazwę skilla do zaimportowania.' })
      return
    }
    try {
      const caller = (req as Request & { caller: AuthenticatedCaller }).caller
      const source = await stores.sources.get(req.params.id!)
      if (!source) {
        sendRedactedJson(res, 404, { error: 'Nie znaleziono źródła.' })
        return
      }
      const { imported } = await importFromSource({
        source,
        sources: stores.sources,
        skills: stores.skills,
        config: stores.config,
        name: parsed.data.name,
        path: parsed.data.path,
        query: source.kind === 'skills-sh' ? parsed.data.query : undefined,
        agent: caller.label,
        overwrite: parsed.data.overwrite,
        onInstalled: (name, slug) => stores.skillGate.registerCandidate(name, slug),
      })
      sendRedactedJson(res, 201, { imported })
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  // --- Access Tokens & Encrypted Secrets ---
  app.get('/api/access', requireScope('memory:read'), async (req, res) => {
    const [tokens, secrets, apps] = await Promise.all([
      stores.tokens.list(),
      stores.secrets.list(),
      stores.apps.list(),
    ])
    const publicBaseUrl = requestBaseUrl(req)
    sendRedactedJson(res, 200, {
      tokens,
      secrets,
      scopes: SCOPES,
      apps,
      mcpProfiles: MCP_CLIENT_PROFILES.map((p) => ({
        id: p.id,
        name: p.name,
        groups: p.groups,
      })),
      mcpHttpBaseUrl: `${publicBaseUrl.replace(/\/+$/, '')}/mcp`,
    })
  })

  app.post('/api/tokens', requireScope('admin'), requireOperatorRole, async (req, res) => {
    const schema = z.object({
      label: z.string().min(1).max(80),
      role: z.enum(['admin', 'agent']).default('agent'),
      scopes: z.array(z.enum(SCOPES)).optional(),
      mcpProfile: z.enum(MCP_PROFILE_IDS).nullable().optional(),
      mcpAllowedGroups: z.array(z.string().min(1).max(40)).max(32).nullable().optional(),
      defaultSessionId: z.string().max(64).nullable().optional(),
      expiresInDays: z.number().int().min(1).max(3650).nullable().optional(),
      budget: z.unknown().optional(),
    })
    const parsed = schema.safeParse(req.body)
    if (!parsed.success) {
      sendRedactedJson(res, 400, { error: parsed.error.issues[0]?.message ?? 'Nieprawidłowe parametry tokenu.' })
      return
    }
    try {
      const created = await stores.tokens.create({
        ...parsed.data,
        defaultSessionId: parsed.data.defaultSessionId?.trim() || null,
        ...(parsed.data.budget !== undefined ? { budget: parsed.data.budget } : {}),
      })
      // Plaintext token returned ONCE directly without redaction of the newly minted token string
      res.status(201).setHeader('Cache-Control', 'no-store').json({
        record: created.record,
        token: created.token,
      })
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.delete('/api/tokens/:id', requireScope('admin'), requireOperatorRole, async (req, res) => {
    const revoked = await stores.tokens.revoke(req.params.id!)
    if (!revoked) {
      sendRedactedJson(res, 404, { error: 'Nie znaleziono tokenu.' })
      return
    }
    await oauthService.revokeByAccessTokenId(req.params.id!).catch(() => null)
    sendRedactedJson(res, 200, { token: revoked })
  })

  app.post('/api/secrets', requireScope('admin'), requireOperatorRole, async (req, res) => {
    const schema = z.object({
      name: z.string().min(1).max(80),
      value: z.string().min(1).max(16_000),
      description: z.string().max(300).optional(),
      overwrite: z.boolean().default(true),
    })
    const parsed = schema.safeParse(req.body)
    if (!parsed.success) {
      sendRedactedJson(res, 400, { error: parsed.error.issues[0]?.message ?? 'Nieprawidłowy sekret.' })
      return
    }
    try {
      const caller = (req as Request & { caller: AuthenticatedCaller }).caller
      const result = await stores.secrets.set({
        name: parsed.data.name,
        value: parsed.data.value,
        description: parsed.data.description,
        overwrite: parsed.data.overwrite,
        agent: caller.label,
      })
      sendRedactedJson(res, result.status === 'created' ? 201 : 200, {
        status: result.status,
        meta: result.secret,
      })
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.delete('/api/secrets/:name', requireScope('admin'), requireOperatorRole, async (req, res) => {
    const removed = await stores.secrets.remove(req.params.name!)
    sendRedactedJson(res, removed ? 200 : 404, { removed })
  })

  // --- Agent Control Center: registry, activity, commands and swarms ---
  const agentOutcomeStore = new OutcomeStore(stores.config.outcomesFile)
  const agentSources: AgentActivitySources = {
    traces: stores.traces,
    runs: stores.runs,
    outcomes: agentOutcomeStore,
    costLedger: () => stores.costAttribution.activityHistory(),
  }
  const agentTokenScopes: Scope[] = [
    'memory:read',
    'memory:write',
    'traces:read',
    'traces:write',
    'skills:read',
    'agents:read',
    'agents:command',
    'mcp:call',
  ]

  async function mintAgentToken(
    agent: Awaited<ReturnType<typeof stores.agentControl.createAgent>>,
    expiresInDays: number | null,
  ) {
    const created = await stores.tokens.create({
      label: `agent:${agent.name}`,
      role: 'agent',
      scopes: agentTokenScopes,
      mcpProfile: agent.mcpProfile as McpProfileId | null,
      mcpAllowedGroups: Array.from(new Set([...agent.allowedGroups, 'agent_self'])).sort(),
      defaultSessionId: agent.sessionId,
      agentId: agent.id,
      expiresInDays,
    })
    const updated = await stores.agentControl.attachToken(
      agent.id,
      { tokenId: created.record.id, prefix: created.record.prefix },
      'operator',
      `Token ${created.record.prefix} issued for agent "${agent.name}".`,
    )
    return { token: created.token, record: created.record, agent: updated }
  }

  /**
   * The same consent gate the MCP guard uses. A missing consent answers 428 with
   * the action id and the exact digest, so the console can show a grant button.
   */
  async function requireAgentConsent(
    req: Request,
    res: Response,
    tool: string,
    args: Record<string, unknown>,
  ): Promise<boolean> {
    const match = classifyIrreversibleCall(tool, args)
    if (!match || !match.action.requiresConsent) return true
    const decision = await stores.consents.check({
      action: match.action.id,
      paramsHash: match.paramsHash,
      fourEyes: match.action.fourEyes,
    })
    if (decision.ok) return true
    const caller = (req as Request & { caller?: AuthenticatedCaller }).caller
    const requestedBy = caller?.label ?? 'operator'
    const reason = decision.reason ?? 'no_consent'
    const rawApproval =
      req.headers[APPROVAL_ID_HEADER] ??
      (req.body && typeof req.body === 'object' ? (req.body as { approvalId?: unknown }).approvalId : undefined)
    const approvalId =
      typeof rawApproval === 'string' && /^oob_[A-Za-z0-9_-]{4,120}$/.test(rawApproval.trim()) ? rawApproval.trim() : null
    const oobEnabled = approvalsOutOfBandEnabled(stores.config)
    const requestable = reason === 'no_consent' || reason === 'expired' || reason === 'params_mismatch'
    const rejection = (status: number, denial: AuthorizationDenial, message: string) => {
      sendRedactedJson(res, status, {
        ok: false,
        error: message,
        code: denial.code,
        reason: denial.reason,
        action: match.action.id,
        description: match.action.description,
        paramsHash: match.paramsHash,
        requestId: denial.requestId,
        approvalId: denial.approvalId,
        requestedBy,
        hint: denial.remediation.hint,
        denial,
      })
      return false
    }
    if (oobEnabled && requestable) {
      const store = new OobApprovalStore(oobApprovalsFileFor(stores.config.consentsFile), {
        onEvent: async (event) => {
          await stores.events.record(event).catch(() => undefined)
        },
      })
      const tokenId = caller?.tokenId ?? null
      const profileId = 'http-agent'
      if (approvalId) {
        const checked = await store.verifyAndConsume({
          id: approvalId,
          action: match.action.id,
          tool,
          args,
          profileId,
          tokenId,
        })
        if (checked.ok) return true
        const requestId = checked.record?.id ?? approvalId
        const status =
          checked.record?.status === 'rejected'
            ? 'rejected'
            : checked.record?.status === 'expired'
              ? 'expired'
              : checked.record?.status === 'consumed'
                ? 'consumed'
                : checked.record?.status === 'pending'
                  ? 'pending'
                  : 'none'
        if (checked.reason === 'approval_pending') {
          const denial = consentDenial({
            reason: 'approval_pending',
            actionId: match.action.id,
            paramsDigest: match.paramsHash,
            requestId,
            status: 'pending',
            requestable: true,
            retryable: true,
            approvable: true,
            remediation: {
              hint: `Approve request ${requestId} with the CLI or POST /api/consents/oob/${requestId}/decide, then retry with header ${APPROVAL_ID_HEADER}: ${requestId}.`,
              command: `npx agent-env-mcp-server --consent approve --id ${requestId} --by operator`,
              url: `/api/consents/oob/${requestId}/decide`,
            },
          })
          return rejection(428, denial, `APPROVAL_PENDING:${requestId} — Operation "${tool}" awaits out-of-band operator approval.`)
        }
        const deniedReason =
          checked.reason === 'consent_rejected'
            ? 'consent_rejected'
            : checked.reason === 'expired'
              ? 'expired'
              : checked.reason === 'approval_used'
                ? 'approval_used'
                : checked.reason === 'approval_not_found'
                  ? 'approval_not_found'
                  : 'params_mismatch'
        const code =
          checked.reason === 'consent_rejected'
            ? 'CONSENT_REJECTED'
            : checked.reason === 'expired'
              ? 'CONSENT_EXPIRED'
              : checked.reason === 'approval_used'
                ? 'CONSENT_ALREADY_USED'
                : checked.reason === 'approval_not_found'
                  ? 'APPROVAL_NOT_FOUND'
                  : 'CONSENT_PARAMS_MISMATCH'
        const denial = consentDenial({
          reason: deniedReason,
          actionId: match.action.id,
          paramsDigest: match.paramsHash,
          requestId: checked.reason === 'approval_not_found' ? null : requestId,
          status,
          requestable: true,
          retryable: false,
          approvable: false,
          remediation: {
            hint: 'Start a new request without an approval id when the operation is still wanted.',
            command: null,
            url: null,
          },
        })
        denial.code = code
        denial.approvalId = checked.reason === 'approval_not_found' ? null : requestId
        return rejection(403, denial, `${code} — Operation "${tool}" cannot run with this approval request.`)
      }
      const record = await store.request({
        action: match.action.id,
        tool,
        args,
        profileId,
        tokenId,
        sessionId: `http:${caller?.label ?? 'operator'}`,
        agent: caller?.label ?? 'operator',
        requestedBy,
        ttlMs: stores.config.approvalsOutOfBandTtlMs,
      })
      const denial = consentDenial({
        reason: 'approval_pending',
        actionId: match.action.id,
        paramsDigest: match.paramsHash,
        requestId: record.id,
        status: 'pending',
        requestable: true,
        retryable: true,
        approvable: true,
        remediation: {
          hint: `Approve request ${record.id} with the CLI or POST /api/consents/oob/${record.id}/decide, then retry with header ${APPROVAL_ID_HEADER}: ${record.id}.`,
          command: `npx agent-env-mcp-server --consent approve --id ${record.id} --by operator`,
          url: `/api/consents/oob/${record.id}/decide`,
        },
      })
      return rejection(428, denial, `APPROVAL_PENDING:${record.id} — Operation "${tool}" awaits out-of-band operator approval.`)
    }
    const denial = consentDenial({
      reason,
      actionId: match.action.id,
      paramsDigest: match.paramsHash,
      requestable,
      remediation: {
        hint: 'Grant consent in the approvals gate, then send the request again.',
        command: `npx agent-env-mcp-server --consent grant --action ${match.action.id} --by operator`,
        url: null,
      },
    })
    return rejection(428, denial, `IRREVERSIBLE_CONSENT_REQUIRED:${match.action.id}`)
  }

  function agentEvent(action: string, payload: Record<string, unknown>): void {
    hub.publish('agents_updated', { action, ...payload })
  }

  app.get('/api/agents', requireScope('agents:read'), async (req, res) => {
    try {
      if (req.query.view === 'run-quotas') {
        const agents = await stores.agentControl.listAgents()
        sendRedactedJson(res, 200, {
          agents: agents.filter(agent => agent.status === 'enabled').map(({ id, name }) => ({ id, name })),
        })
        return
      }
      const [agents, { counts, recent: commands }, swarms] = await Promise.all([
        stores.agentControl.listAgents(),
        stores.agentControl.commandOverview(200),
        stores.agentControl.listSwarms(),
      ])
      const fleet = await collectFleetReport(agents, agentSources, counts)
      sendRedactedJson(res, 200, {
        agents: agents.map((agent, index) => ({ agent, stats: fleet.agents[index] })),
        totals: fleet.totals,
        stateCounts: fleet.stateCounts,
        commands,
        swarms,
        groups: TOOL_GROUPS.map((entry) => entry.group),
        profiles: MCP_CLIENT_PROFILES.map((profile) => ({ id: profile.id, name: profile.name, groups: profile.groups })),
        empty: agents.length === 0,
      })
    } catch (error) {
      sendRedactedJson(res, 500, { error: describeError(error) })
    }
  })

  app.post('/api/agents', requireScope('agents:write'), requireOperatorRole, async (req, res) => {
    const schema = z.object({
      name: z.string().min(2).max(80),
      role: z.string().min(2).max(120),
      description: z.string().max(1000).optional().default(''),
      model: z.string().min(1).max(120).optional().default('auto'),
      mcpProfile: z.enum(MCP_PROFILE_IDS).nullable().optional().default(null),
      allowedGroups: z.array(z.string().min(1).max(40)).max(64).optional().default([]),
      maxCostUsd: z.number().min(0).max(1_000_000).nullable().optional().default(null),
      maxTasksPerDay: z.number().int().min(1).max(100_000).nullable().optional().default(null),
      tokenExpiresInDays: z.number().int().min(1).max(3650).nullable().optional().default(null),
    })
    const parsed = schema.safeParse(req.body)
    if (!parsed.success) {
      sendRedactedJson(res, 400, { error: parsed.error.issues[0]?.message ?? 'Invalid agent parameters.' })
      return
    }
    try {
      const caller = (req as Request & { caller: AuthenticatedCaller }).caller
      const agent = await stores.agentControl.createAgent(
        {
          name: parsed.data.name,
          role: parsed.data.role,
          description: parsed.data.description,
          model: parsed.data.model,
          mcpProfile: parsed.data.mcpProfile,
          allowedGroups: parsed.data.allowedGroups,
          maxCostUsd: parsed.data.maxCostUsd,
          maxTasksPerDay: parsed.data.maxTasksPerDay,
        },
        caller.label,
      )
      const issued = await mintAgentToken(agent, parsed.data.tokenExpiresInDays)
      agentEvent('created', { agentId: agent.id })
      res.status(201).setHeader('Cache-Control', 'no-store').json({
        agent: issued.agent,
        limitStatus: agentLimitState(issued.agent, { todayCostUsd: 0, todayTasks: 0 }),
        token: issued.token,
        tokenRecord: issued.record,
        notice: 'Copy this token now; it cannot be retrieved again.',
      })
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.get('/api/agents/stats', requireScope('agents:read'), async (_req, res) => {
    try {
      const agents = await stores.agentControl.listAgents()
      const { counts } = await stores.agentControl.commandOverview(0)
      const fleet = await collectFleetReport(agents, agentSources, counts)
      sendRedactedJson(res, 200, {
        totals: fleet.totals,
        stateCounts: fleet.stateCounts,
        stats: fleet.agents,
        empty: agents.length === 0,
        next: agents.length === 0 ? 'Register the first agent to see live numbers.' : null,
      })
    } catch (error) {
      sendRedactedJson(res, 500, { error: describeError(error) })
    }
  })

  app.get('/api/agents/:id', requireScope('agents:read'), async (req, res) => {
    try {
      const agent = await stores.agentControl.getAgent(req.params.id!)
      if (!agent) {
        sendRedactedJson(res, 404, { error: 'Agent not found.' })
        return
      }
      const [{ counts, recent: commands }, swarms] = await Promise.all([
        stores.agentControl.commandOverview(100, agent.id),
        stores.agentControl.listSwarms(),
      ])
      const stats = await collectAgentActivity(agent, agentSources, { openCommands: counts.get(agent.id) })
      sendRedactedJson(res, 200, {
        agent,
        stats,
        commands,
        swarms: swarms.filter((swarm) => swarm.memberIds.includes(agent.id) || swarm.leadAgentId === agent.id),
      })
    } catch (error) {
      sendRedactedJson(res, 500, { error: describeError(error) })
    }
  })

  app.patch('/api/agents/:id', requireScope('agents:write'), requireOperatorRole, async (req, res) => {
    const schema = z.object({
      name: z.string().min(2).max(80).optional(),
      role: z.string().min(2).max(120).optional(),
      description: z.string().max(1000).optional(),
      model: z.string().min(1).max(120).optional(),
      mcpProfile: z.enum(MCP_PROFILE_IDS).nullable().optional(),
      allowedGroups: z.array(z.string().min(1).max(40)).max(64).optional(),
      maxCostUsd: z.number().min(0).max(1_000_000).nullable().optional(),
      maxTasksPerDay: z.number().int().min(1).max(100_000).nullable().optional(),
    })
    const parsed = schema.safeParse(req.body)
    if (!parsed.success) {
      sendRedactedJson(res, 400, { error: parsed.error.issues[0]?.message ?? 'Invalid agent parameters.' })
      return
    }
    try {
      const caller = (req as Request & { caller: AuthenticatedCaller }).caller
      const agent = await stores.agentControl.updateAgent(req.params.id!, parsed.data, caller.label)
      agentEvent('updated', { agentId: agent.id })
      const stats = await collectAgentActivity(agent, agentSources, { limit: 1 })
      sendRedactedJson(res, 200, { agent, limitStatus: stats.limitStatus })
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.post('/api/agents/:id/disable', requireScope('agents:write'), requireOperatorRole, async (req, res) => {
    const args = { agentId: req.params.id!, reason: typeof req.body?.reason === 'string' ? req.body.reason : '' }
    if (!(await requireAgentConsent(req, res, 'agent_disable', args))) return
    try {
      const caller = (req as Request & { caller: AuthenticatedCaller }).caller
      const agent = await stores.agentControl.setEnabled(req.params.id!, false, caller.label, args.reason)
      agentEvent('disabled', { agentId: agent.id })
      sendRedactedJson(res, 200, { agent })
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.post('/api/agents/:id/enable', requireScope('agents:write'), requireOperatorRole, async (req, res) => {
    try {
      const caller = (req as Request & { caller: AuthenticatedCaller }).caller
      const agent = await stores.agentControl.setEnabled(req.params.id!, true, caller.label)
      agentEvent('enabled', { agentId: agent.id })
      sendRedactedJson(res, 200, { agent })
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.post('/api/agents/:id/token/rotate', requireScope('agents:write'), requireOperatorRole, async (req, res) => {
    if (!(await requireAgentConsent(req, res, 'agent_token_rotate', { agentId: req.params.id! }))) return
    try {
      const agent = await stores.agentControl.getAgent(req.params.id!)
      if (!agent) {
        sendRedactedJson(res, 404, { error: 'Agent not found.' })
        return
      }
      if (agent.tokenId) {
        await stores.tokens.revoke(agent.tokenId).catch(() => null)
        await oauthService.revokeByAccessTokenId(agent.tokenId).catch(() => null)
      }
      const expiresInDays =
        typeof req.body?.expiresInDays === 'number' && req.body.expiresInDays > 0 ? req.body.expiresInDays : null
      const issued = await mintAgentToken(agent, expiresInDays)
      agentEvent('token_rotated', { agentId: agent.id })
      res.status(201).setHeader('Cache-Control', 'no-store').json({
        agent: issued.agent,
        token: issued.token,
        tokenRecord: issued.record,
        notice: 'Copy this token now; the previous token is revoked.',
      })
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.post('/api/agents/:id/token/revoke', requireScope('agents:write'), requireOperatorRole, async (req, res) => {
    if (!(await requireAgentConsent(req, res, 'agent_revoke_token', { agentId: req.params.id! }))) return
    try {
      const agent = await stores.agentControl.getAgent(req.params.id!)
      if (!agent) {
        sendRedactedJson(res, 404, { error: 'Agent not found.' })
        return
      }
      if (agent.tokenId) {
        await stores.tokens.revoke(agent.tokenId).catch(() => null)
        await oauthService.revokeByAccessTokenId(agent.tokenId).catch(() => null)
      }
      const caller = (req as Request & { caller: AuthenticatedCaller }).caller
      const updated = await stores.agentControl.clearToken(
        agent.id,
        caller.label,
        `Token ${agent.tokenPrefix ?? ''} revoked for agent "${agent.name}".`,
      )
      agentEvent('token_revoked', { agentId: agent.id })
      sendRedactedJson(res, 200, { agent: updated })
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.get('/api/agents/:id/commands', requireScope('agents:read'), async (req, res) => {
    try {
      const commands = await stores.agentControl.listCommands({ agentId: req.params.id!, limit: 100 })
      sendRedactedJson(res, 200, { commands })
    } catch (error) {
      sendRedactedJson(res, 500, { error: describeError(error) })
    }
  })

  app.post('/api/agents/:id/commands', requireScope('agents:command'), requireOperatorRole, async (req, res) => {
    const schema = z.object({
      text: z.string().min(3).max(4000),
      priority: z.enum(['low', 'normal', 'high']).optional().default('normal'),
      requiresApproval: z.boolean().optional().default(false),
      approveAction: z.enum(['publish', 'git_push', 'deploy_run', 'home_delete', 'sandbox_exec']).optional(),
    })
    const parsed = schema.safeParse(req.body)
    if (!parsed.success) {
      sendRedactedJson(res, 400, { error: parsed.error.issues[0]?.message ?? 'Invalid command.' })
      return
    }
    if (
      !(await requireAgentConsent(req, res, 'agent_command_send', {
        agentId: req.params.id!,
        requiresApproval: parsed.data.requiresApproval,
        approveAction: parsed.data.approveAction,
      }))
    ) {
      return
    }
    try {
      const caller = (req as Request & { caller: AuthenticatedCaller }).caller
      const command = await stores.agentControl.createCommand({
        agentId: req.params.id!,
        text: parsed.data.text,
        priority: parsed.data.priority,
        createdBy: caller.label,
        requiresApproval: parsed.data.requiresApproval || Boolean(parsed.data.approveAction),
      })
      agentEvent('command_sent', { agentId: command.agentId, commandId: command.id })
      sendRedactedJson(res, 201, { command })
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.post('/api/agent-commands/:id/ack', requireScope('agents:command'), async (req, res) => {
    try {
      const caller = (req as Request & { caller: AuthenticatedCaller }).caller
      const command = await stores.agentControl.acknowledgeCommand(req.params.id!, caller.label)
      agentEvent('command_ack', { agentId: command.agentId, commandId: command.id })
      sendRedactedJson(res, 200, { command })
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.post('/api/agent-commands/:id/result', requireScope('agents:command'), async (req, res) => {
    const schema = z.object({
      outcome: z.enum(['done', 'failed']),
      resultSummary: z.string().max(2000).optional().default(''),
      error: z.string().max(1000).optional().default(''),
    })
    const parsed = schema.safeParse(req.body)
    if (!parsed.success) {
      sendRedactedJson(res, 400, { error: parsed.error.issues[0]?.message ?? 'Invalid result.' })
      return
    }
    try {
      const command = await stores.agentControl.finishCommand(req.params.id!, parsed.data)
      agentEvent('command_result', { agentId: command.agentId, commandId: command.id, status: command.status })
      sendRedactedJson(res, 200, { command })
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.get('/api/swarms', requireScope('agents:read'), async (_req, res) => {
    try {
      const swarms = await stores.agentControl.listSwarms()
      sendRedactedJson(res, 200, { count: swarms.length, swarms })
    } catch (error) {
      sendRedactedJson(res, 500, { error: describeError(error) })
    }
  })

  app.post('/api/swarms', requireScope('agents:write'), requireOperatorRole, async (req, res) => {
    const schema = z.object({
      name: z.string().min(2).max(80),
      task: z.string().min(3).max(4000),
      leadAgentId: z.string().min(1).max(80),
      memberIds: z.array(z.string().min(1).max(80)).min(1).max(16),
      mode: z.enum(SWARM_MODES).optional().default('parallel'),
    })
    const parsed = schema.safeParse(req.body)
    if (!parsed.success) {
      sendRedactedJson(res, 400, { error: parsed.error.issues[0]?.message ?? 'Invalid swarm.' })
      return
    }
    try {
      const caller = (req as Request & { caller: AuthenticatedCaller }).caller
      const swarm = await stores.agentControl.createSwarm(parsed.data, caller.label)
      agentEvent('swarm_created', { swarmId: swarm.id })
      sendRedactedJson(res, 201, { swarm })
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.get('/api/swarms/:id', requireScope('agents:read'), async (req, res) => {
    try {
      const board = await stores.agentControl.getSwarmBoard(req.params.id!)
      if (!board) {
        sendRedactedJson(res, 404, { error: 'Swarm not found.' })
        return
      }
      sendRedactedJson(res, 200, board)
    } catch (error) {
      sendRedactedJson(res, 500, { error: describeError(error) })
    }
  })

  app.post('/api/swarms/:id/run', requireScope('agents:write'), requireOperatorRole, async (req, res) => {
    try {
      const existing = await stores.agentControl.getSwarm(req.params.id!)
      if (!existing) {
        sendRedactedJson(res, 404, { error: 'Swarm not found.' })
        return
      }
      const task = typeof req.body?.task === 'string' && req.body.task.trim().length >= 3 ? req.body.task.trim() : existing.task
      const lead = await stores.agentControl.getAgent(existing.leadAgentId)
      const swarm = await stores.agentControl.startSwarm(existing.id, (member, mode) => {
        if (mode === 'lead_decides' && lead && member.id === lead.id) {
          const others = existing.memberIds.filter((id) => id !== lead.id)
          return {
            text: `${task}\n\nYou lead this swarm. Decide which member does what, then send each one a command with agent_command_send. Members: ${others.join(', ')}.`,
            priority: 'high' as const,
          }
        }
        if (mode === 'sequential') return sequentialCommand(task, member.id === existing.leadAgentId)
        return {
          text: `${task}\n\nYou are one member of a parallel swarm led by ${lead?.name ?? existing.leadAgentId}. Work on your part and return the result with agent_command_result.`,
        }
      })
      agentEvent('swarm_started', { swarmId: swarm.id })
      sendRedactedJson(res, 200, { swarm })
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  // --- Cloudflare Pages Integration ---
  app.get('/api/cloudflare/status', requireScope('memory:read'), async (req, res) => {
    try {
      const verify = req.query.verify === '1' || req.query.verify === 'true'
      const status = await stores.pages.getStatus(verify)
      sendRedactedJson(res, 200, { status })
    } catch (error) {
      sendRedactedJson(res, 500, { error: describeError(error) })
    }
  })

  app.get('/api/cloudflare/projects', requireScope('memory:read'), async (req, res) => {
    try {
      const verify = req.query.verify === '1' || req.query.verify === 'true'
      const status = await stores.pages.getStatus(verify)
      const localDeployments = await stores.pagesStore.list(undefined, 120)
      if (!status.configured) {
        sendRedactedJson(res, 200, {
          status,
          projects: [],
          localDeployments,
          remoteError: null,
        })
        return
      }
      try {
        const projects = await stores.pages.listProjects()
        sendRedactedJson(res, 200, {
          status: { ...status, verified: true, projectsCount: projects.length, verificationError: null },
          projects,
          localDeployments,
          remoteError: null,
        })
      } catch (err) {
        const remoteError = describeError(err)
        sendRedactedJson(res, 200, {
          status: { ...status, verified: false, verificationError: remoteError },
          projects: [],
          localDeployments,
          remoteError,
        })
      }
    } catch (error) {
      sendRedactedJson(res, 500, { error: describeError(error) })
    }
  })

  app.post('/api/cloudflare/projects', requireScope('admin'), requireOperatorRole, async (req, res) => {
    const schema = z.object({
      projectName: z.string().min(1).max(58),
      productionBranch: z.string().min(1).max(100).default('main'),
    })
    const parsed = schema.safeParse(req.body)
    if (!parsed.success) {
      sendRedactedJson(res, 400, { error: parsed.error.issues[0]?.message ?? 'Nieprawidłowa nazwa projektu.' })
      return
    }
    try {
      const project = await stores.pages.createProject(parsed.data.projectName, parsed.data.productionBranch)
      hub.publish('cloudflare_updated', { action: 'project_created', projectName: project.name })
      sendRedactedJson(res, 201, { project })
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.get('/api/cloudflare/projects/:name/deployments', requireScope('memory:read'), async (req, res) => {
    try {
      const data = await stores.pages.listDeployments(req.params.name!)
      sendRedactedJson(res, 200, data)
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.post('/api/cloudflare/deploy', requireScope('admin'), requireOperatorRole, async (req, res) => {
    const schema = z.object({
      projectName: z.string().min(1).max(58),
      sourcePath: z.string().max(400).default('.'),
      sourceScope: z.enum(['workspace', 'sandbox']).default('workspace'),
      outputDir: z.string().max(400).optional(),
      build: z.boolean().default(false),
      buildScript: z.string().max(64).default('build'),
      branch: z.string().max(100).optional(),
    })
    const parsed = schema.safeParse(req.body)
    if (!parsed.success) {
      sendRedactedJson(res, 400, { error: parsed.error.issues[0]?.message ?? 'Nieprawidłowe parametry wdrożenia.' })
      return
    }
    try {
      const caller = (req as Request & { caller: AuthenticatedCaller }).caller
      const result = await stores.pages.deploy({
        projectName: parsed.data.projectName,
        sourcePath: parsed.data.sourcePath,
        sourceScope: parsed.data.sourceScope,
        ...(parsed.data.outputDir ? { outputDir: parsed.data.outputDir } : {}),
        build: parsed.data.build,
        buildScript: parsed.data.buildScript,
        ...(parsed.data.branch ? { branch: parsed.data.branch } : {}),
        author: caller.label,
      })
      const sessionId = `op_${newSessionId()}`
      stores.traces.record({
        sessionId,
        agent: caller.label,
        tokenId: caller.tokenId ?? null,
        kind: 'custom',
        tool: 'pages_deploy',
        status: 'ok',
        args: `${result.projectName} (${result.environment}) -> ${result.url ?? 'no-url'}`,
      })
      await stores.graph
        .addEdge({
          fromKind: 'task',
          fromId: `cloudflare-pages:${result.projectName}`,
          toKind: 'trace',
          toId: sessionId,
          relation: 'authored_in_session',
          note: `Wdrożenie Cloudflare Pages (${result.environment}): ${result.url ?? result.productionUrl ?? result.projectName}`,
          author: caller.label,
        })
        .catch(() => undefined)
      hub.publish('cloudflare_updated', {
        action: 'deployed',
        projectName: result.projectName,
        url: result.url,
      })
      sendRedactedJson(res, 201, { result })
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.get('/api/cloudflare/projects/:name/deployments/:deploymentId/logs', requireScope('memory:read'), async (req, res) => {
    try {
      const logs = await stores.pages.getDeploymentLogs(req.params.name!, req.params.deploymentId!)
      sendRedactedJson(res, 200, { logs })
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.delete('/api/cloudflare/projects/:name/deployments/:deploymentId', requireScope('admin'), requireOperatorRole, async (req, res) => {
    try {
      const outcome = await stores.pages.deleteDeployment(req.params.name!, req.params.deploymentId!)
      hub.publish('cloudflare_updated', {
        action: 'deployment_deleted',
        projectName: outcome.projectName,
        deploymentId: outcome.deploymentId,
      })
      sendRedactedJson(res, 200, outcome)
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.delete('/api/cloudflare/projects/:name', requireScope('admin'), requireOperatorRole, async (req, res) => {
    try {
      const outcome = await stores.pages.deleteProject(req.params.name!)
      hub.publish('cloudflare_updated', {
        action: 'project_deleted',
        projectName: outcome.projectName,
      })
      sendRedactedJson(res, 200, outcome)
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  // --- Git Repository Controls ---
  app.get('/api/git/status', requireScope('memory:read'), async (_req, res) => {
    try {
      const demoGit = await getDemoGit()
      const [status, branches, log] = await Promise.all([
        demoGit.status(),
        demoGit.listBranches(),
        demoGit.log(25),
      ])
      sendRedactedJson(res, 200, { status, branches: branches.branches, currentBranch: branches.current, commits: log.commits })
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.get('/api/git/diff', requireScope('memory:read'), async (req, res) => {
    try {
      const pathArg = typeof req.query.path === 'string' && req.query.path.trim() ? req.query.path.trim() : undefined
      const staged = req.query.staged === 'true' || req.query.staged === '1'
      const result = await (await getDemoGit()).diff({ path: pathArg, staged })
      sendRedactedJson(res, 200, result)
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.post('/api/git/init', requireScope('admin'), requireOperatorRole, async (req, res) => {
    const schema = z.object({ defaultBranch: z.string().min(1).max(80).default('main') })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, { error: 'Nieprawidłowa nazwa gałęzi domyślnej.' })
      return
    }
    try {
      const outcome = await (await getDemoGit()).initRepo(parsed.data.defaultBranch)
      hub.publish('git_updated', { action: 'init', branch: outcome.branch })
      sendRedactedJson(res, 200, outcome)
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.post('/api/git/branch', requireScope('admin'), requireOperatorRole, async (req, res) => {
    const schema = z.object({
      action: z.enum(['create', 'checkout', 'delete']),
      name: z.string().min(1).max(80),
      from: z.string().max(80).optional(),
      force: z.boolean().default(false),
    })
    const parsed = schema.safeParse(req.body)
    if (!parsed.success) {
      sendRedactedJson(res, 400, { error: parsed.error.issues[0]?.message ?? 'Nieprawidłowe parametry gałęzi.' })
      return
    }
    try {
      const outcome = await (await getDemoGit()).branchMutation(parsed.data)
      hub.publish('git_updated', { action: outcome.action, branch: outcome.branch })
      sendRedactedJson(res, 200, outcome)
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.post('/api/git/commit', requireScope('admin'), requireOperatorRole, async (req, res) => {
    const schema = z.object({
      message: z.string().min(1).max(500),
      files: z.array(z.string().min(1).max(400)).max(100).optional(),
      stageAll: z.boolean().default(true),
    })
    const parsed = schema.safeParse(req.body)
    if (!parsed.success) {
      sendRedactedJson(res, 400, { error: parsed.error.issues[0]?.message ?? 'Podaj treść commita.' })
      return
    }
    try {
      const caller = (req as Request & { caller: AuthenticatedCaller }).caller
      const outcome = await (await getDemoGit()).commit({
        ...parsed.data,
        authorName: caller.label,
      })
      hub.publish('git_updated', { action: 'commit', hash: outcome.shortHash, branch: outcome.branch })
      sendRedactedJson(res, 201, outcome)
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  // --- Local SQLite Databases ---
  app.get('/api/sqlite/databases', requireScope('memory:read'), async (_req, res) => {
    try {
      const databases = await stores.sqlite.listDatabases()
      sendRedactedJson(res, 200, { databases })
    } catch (error) {
      sendRedactedJson(res, 500, { error: describeError(error) })
    }
  })

  app.post('/api/sqlite/databases', requireScope('admin'), requireOperatorRole, async (req, res) => {
    const schema = z.object({ name: z.string().min(1).max(60) })
    const parsed = schema.safeParse(req.body)
    if (!parsed.success) {
      sendRedactedJson(res, 400, { error: 'Podaj poprawną nazwę bazy danych.' })
      return
    }
    try {
      const database = await stores.sqlite.createDatabase(parsed.data.name)
      hub.publish('database_updated', { action: 'created', database: database.name })
      sendRedactedJson(res, 201, { database })
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.delete('/api/sqlite/databases/:name', requireScope('admin'), requireOperatorRole, async (req, res) => {
    try {
      const outcome = await stores.sqlite.deleteDatabase(req.params.name!)
      hub.publish('database_updated', { action: 'deleted', database: outcome.name })
      sendRedactedJson(res, 200, outcome)
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.get('/api/sqlite/databases/:name/schema', requireScope('memory:read'), async (req, res) => {
    try {
      const schemaView = await stores.sqlite.getSchema(req.params.name!)
      sendRedactedJson(res, 200, { schema: schemaView })
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.post('/api/sqlite/databases/:name/query', requireScope('memory:read'), async (req, res) => {
    const schema = z.object({
      sql: z.string().min(1).max(20_000),
      params: z.array(z.union([z.string(), z.number(), z.boolean(), z.null()])).max(100).optional(),
      limit: z.number().int().min(1).max(1000).default(200),
    })
    const parsed = schema.safeParse(req.body)
    if (!parsed.success) {
      sendRedactedJson(res, 400, { error: parsed.error.issues[0]?.message ?? 'Nieprawidłowe zapytanie SQL.' })
      return
    }
    try {
      const result = await stores.sqlite.query(req.params.name!, parsed.data.sql, parsed.data.params, parsed.data.limit)
      sendRedactedJson(res, 200, { result })
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.post('/api/sqlite/databases/:name/execute', requireScope('admin'), requireOperatorRole, async (req, res) => {
    const schema = z.object({
      sql: z.string().min(1).max(20_000),
      params: z.array(z.union([z.string(), z.number(), z.boolean(), z.null()])).max(100).optional(),
    })
    const parsed = schema.safeParse(req.body)
    if (!parsed.success) {
      sendRedactedJson(res, 400, { error: parsed.error.issues[0]?.message ?? 'Nieprawidłowe polecenie SQL.' })
      return
    }
    try {
      const result = await stores.sqlite.execute(req.params.name!, parsed.data.sql, parsed.data.params)
      hub.publish('database_updated', { action: 'executed', database: result.database, changes: result.changes })
      sendRedactedJson(res, 200, { result })
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  // --- All-in-One Power Pack: Web Search, Live Docs, Official MCP Registry Discovery ---
  app.get('/api/web/search', requireScope('traces:read'), async (req, res) => {
    const query = typeof req.query.q === 'string' ? req.query.q.trim() : ''
    const rawProvider = typeof req.query.provider === 'string' ? req.query.provider.trim().toLowerCase() : 'auto'
    const allowedProviders = new Set(['auto', 'searxng', 'brave', 'tavily', 'exa', 'ddg'])
    const provider = (allowedProviders.has(rawProvider) ? rawProvider : 'auto') as WebSearchProvider
    const limit = Number.parseInt(String(req.query.limit ?? '5'), 10) || 5
    const language = typeof req.query.language === 'string' ? req.query.language.trim() : undefined
    const result = await runWebSearch(
      { query, provider, limit, language },
      {
        timeoutMs: stores.config.fetchTimeoutMs,
        userAgent: `${stores.config.name}/${stores.config.version} web_search`,
        secrets: stores.secrets,
        allowLocal: stores.config.ssrfAllowLocal,
      },
    )
    sendRedactedJson(res, result.ok ? 200 : 400, neutralizeDiscoveryValue(result, 'web/search'))
  })

  app.get('/api/docs/lookup', requireScope('traces:read'), async (req, res) => {
    const library = typeof req.query.library === 'string' ? req.query.library.trim() : ''
    const rawEco = typeof req.query.ecosystem === 'string' ? req.query.ecosystem.trim().toLowerCase() : 'auto'
    const allowedEco = new Set(['auto', 'npm', 'pypi', 'crates', 'url'])
    const ecosystem = (allowedEco.has(rawEco) ? rawEco : 'auto') as 'auto' | 'npm' | 'pypi' | 'crates' | 'url'
    const query = typeof req.query.query === 'string' ? req.query.query.trim() : undefined
    const maxChars = Number.parseInt(String(req.query.maxChars ?? '12000'), 10) || 12_000
    const result = await lookupLibraryDocs(
      { library, ecosystem, query, maxChars },
      {
        timeoutMs: stores.config.fetchTimeoutMs,
        userAgent: `${stores.config.name}/${stores.config.version} docs_lookup`,
        allowLocal: stores.config.ssrfAllowLocal,
      },
    )
    sendRedactedJson(res, result.ok ? 200 : 404, neutralizeDiscoveryValue(result, 'docs/lookup'))
  })

  app.get('/api/mcp-bridge/discover', requireScope('traces:read'), requireAdminScope, async (req, res) => {
    const query = typeof req.query.q === 'string' ? req.query.q.trim() : ''
    const limit = Number.parseInt(String(req.query.limit ?? '8'), 10) || 8
    const cursor = typeof req.query.cursor === 'string' ? req.query.cursor.trim() : undefined
    const result = await discoverMcpRegistryServers(
      { query, limit, cursor },
      {
        registryBaseUrl: stores.config.mcpRegistry,
        timeoutMs: stores.config.fetchTimeoutMs,
        userAgent: `${stores.config.name}/${stores.config.version} mcp_bridge_discover`,
        allowLocal: stores.config.ssrfAllowLocal,
      },
    )
    sendRedactedJson(res, result.ok ? 200 : 400, neutralizeDiscoveryValue(result, 'mcp-bridge/discover'))
  })

  app.get('/api/code/diagnostics', requireScope('traces:read'), async (req, res) => {
    const pathParam = typeof req.query.path === 'string' ? req.query.path.trim() : '.'
    const rawTool = typeof req.query.tool === 'string' ? req.query.tool.trim().toLowerCase() : 'auto'
    const allowedTools = new Set(['auto', 'tsc', 'ruff', 'pyright', 'go', 'cargo'])
    const tool = (allowedTools.has(rawTool) ? rawTool : 'auto') as DiagnosticsTool
    try {
      const result = await runCodeDiagnostics(stores.config, { path: pathParam, tool })
      sendRedactedJson(res, 200, neutralizeDiscoveryValue(result, 'code/diagnostics'))
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.get('/api/code/sbom', requireScope('traces:read'), async (req, res) => {
    const pathParam = typeof req.query.path === 'string' ? req.query.path.trim() : '.'
    try {
      const result = await generateProjectSbom(stores.config, { path: pathParam })
      sendRedactedJson(res, 200, neutralizeDiscoveryValue(result, 'code/sbom'))
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.get('/api/code/licenses', requireScope('traces:read'), async (req, res) => {
    const pathParam = typeof req.query.path === 'string' ? req.query.path.trim() : '.'
    try {
      const result = await auditWorkspaceLicenses(stores.config, { path: pathParam })
      sendRedactedJson(res, 200, neutralizeDiscoveryValue(result, 'code/licenses'))
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.get('/api/code/dep-audit', requireScope('traces:read'), async (req, res) => {
    const pathParam = typeof req.query.path === 'string' ? req.query.path.trim() : '.'
    const rawLimit = Number.parseInt(String(req.query.limit ?? '20'), 10)
    const limit = Number.isFinite(rawLimit) ? rawLimit : 20
    try {
      const result = await auditWorkspaceDependencies(
        stores.config,
        { path: pathParam, limit },
        {
          timeoutMs: stores.config.fetchTimeoutMs,
          userAgent: `${stores.config.name}/${stores.config.version} dep_audit`,
          allowLocal: stores.config.ssrfAllowLocal,
        },
      )
      sendRedactedJson(res, 200, neutralizeDiscoveryValue(result, 'code/dep-audit'))
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.get('/api/code/env-audit', requireScope('traces:read'), async (req, res) => {
    const pathParam = typeof req.query.path === 'string' ? req.query.path.trim() : '.'
    try {
      const result = await auditWorkspaceEnvKeys(stores.config, { path: pathParam })
      sendRedactedJson(res, 200, neutralizeDiscoveryValue(result, 'code/env-audit'))
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.get('/api/code/metrics', requireScope('traces:read'), async (req, res) => {
    const pathParam = typeof req.query.path === 'string' ? req.query.path.trim() : '.'
    try {
      const result = await computeProjectMetrics(stores.config, { path: pathParam })
      sendRedactedJson(res, 200, neutralizeDiscoveryValue(result, 'code/metrics'))
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.get('/api/code/config-validate', requireScope('traces:read'), async (req, res) => {
    const pathParam = typeof req.query.path === 'string' ? req.query.path.trim() : '.'
    try {
      const result = await validateWorkspaceConfigs(stores.config, { path: pathParam })
      sendRedactedJson(res, 200, neutralizeDiscoveryValue(result, 'code/config-validate'))
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.get('/api/code/doctor', requireScope('traces:read'), async (req, res) => {
    const pathParam = typeof req.query.path === 'string' ? req.query.path.trim() : '.'
    try {
      const result = await runWorkspaceDoctor(stores.config, { path: pathParam })
      sendRedactedJson(res, 200, neutralizeDiscoveryValue(result, 'code/doctor'))
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.get('/api/code/links', requireScope('traces:read'), async (req, res) => {
    const pathParam = typeof req.query.path === 'string' ? req.query.path.trim() : '.'
    try {
      const result = await validateWorkspaceLinks(stores.config, { path: pathParam })
      sendRedactedJson(res, 200, neutralizeDiscoveryValue(result, 'code/links'))
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.get('/api/code/deps-graph', requireScope('traces:read'), async (req, res) => {
    const pathParam = typeof req.query.path === 'string' ? req.query.path.trim() : '.'
    try {
      const result = await buildWorkspaceImportGraph(stores.config, { path: pathParam })
      sendRedactedJson(res, 200, neutralizeDiscoveryValue(result, 'code/deps-graph'))
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.get('/api/utils/ops', requireScope('traces:read'), (_req, res) => {
    sendRedactedJson(res, 200, { ok: true, ops: DEV_TOOLKIT_OPS })
  })

  app.post('/api/utils/run', requireScope('traces:read'), requireOperatorRole, async (req, res) => {
    const body = req.body && typeof req.body === 'object' && !Array.isArray(req.body)
      ? (req.body as Record<string, unknown>)
      : {}
    const result = await runDevUtilityAsync(body)
    sendRedactedJson(res, result.ok ? 200 : 400, result)
  })

  app.get('/api/git/forge', requireScope('traces:read'), async (req, res) => {
    const spec = typeof req.query.spec === 'string' ? req.query.spec.trim() : ''
    const result = await queryForgeApi(spec, {
      timeoutMs: stores.config.fetchTimeoutMs,
      userAgent: `${stores.config.name}/${stores.config.version} forge_api`,
      secrets: stores.secrets,
      allowLocal: stores.config.ssrfAllowLocal,
    })
    sendRedactedJson(res, result.ok ? 200 : 400, neutralizeDiscoveryValue(result, 'git/forge'))
  })

  app.get('/api/git/insights', requireScope('traces:read'), async (req, res) => {
    const rawCommits = typeof req.query.commits === 'string' ? req.query.commits.trim() : '100'
    if (!/^\d+$/.test(rawCommits) || Number.parseInt(rawCommits, 10) < 1 || Number.parseInt(rawCommits, 10) > 1000) {
      sendRedactedJson(res, 400, { ok: false, code: 'INVALID_COMMITS', error: 'INVALID_COMMITS' })
      return
    }
    const maxCommits = Number.parseInt(rawCommits, 10)
    const result = await stores.git.insights({ maxCommits })
    sendRedactedJson(res, 200, neutralizeDiscoveryValue(result, 'git/insights'))
  })

  app.get('/api/git/release-notes', requireScope('traces:read'), async (req, res) => {
    const since = typeof req.query.since === 'string' ? req.query.since.trim() : undefined
    const rawCommits = typeof req.query.commits === 'string' ? req.query.commits.trim() : '100'
    if (!/^\d+$/.test(rawCommits) || Number.parseInt(rawCommits, 10) < 1 || Number.parseInt(rawCommits, 10) > 1000) {
      sendRedactedJson(res, 400, { ok: false, code: 'INVALID_COMMITS', error: 'INVALID_COMMITS' })
      return
    }
    const maxCommits = Number.parseInt(rawCommits, 10)
    try {
      const result = await stores.git.releaseNotes({ since, maxCommits })
      sendRedactedJson(res, 200, neutralizeDiscoveryValue(result, 'git/release-notes'))
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.get('/api/web/intel', requireScope('traces:read'), async (req, res) => {
    const target = typeof req.query.target === 'string' ? req.query.target.trim() : ''
    const result = await fetchWebIntel(target, {
      timeoutMs: stores.config.fetchTimeoutMs,
      userAgent: `${stores.config.name}/${stores.config.version} web_intel`,
      allowLocal: stores.config.ssrfAllowLocal,
    })
    sendRedactedJson(res, result.ok ? 200 : 400, neutralizeDiscoveryValue(result, 'web/intel'))
  })

  app.get('/api/net/inspect', requireScope('traces:read'), async (req, res) => {
    const target = typeof req.query.target === 'string' ? req.query.target.trim() : ''
    const result = await inspectNetworkTarget(target, {
      timeoutMs: Math.min(stores.config.fetchTimeoutMs, 6_000),
      allowLocal: stores.config.ssrfAllowLocal,
    })
    sendRedactedJson(res, result.ok ? 200 : 400, neutralizeDiscoveryValue(result, 'net/inspect'))
  })

  app.get('/api/apps/containers', requireScope('traces:read'), async (_req, res) => {
    const [engine, composeFiles] = await Promise.all([
      engineInfo(stores.config.dockerBin, Math.min(stores.config.dockerTimeoutMs, 8_000)),
      discoverComposeFiles(stores.config.workspaceDir),
    ])
    const hostResult = engine.available
      ? await listHostContainers(stores.config.dockerBin, Math.min(stores.config.dockerTimeoutMs, 6_000))
      : { available: false, containers: [] }
    sendRedactedJson(res, 200, { engine, containers: hostResult.containers, composeFiles })
  })

  // --- External MCP Bridge ---
  app.get('/api/mcp-bridge/servers', requireScope('traces:read'), requireAdminScope, async (_req, res) => {
    const servers = await stores.bridge.list()
    sendRedactedJson(res, 200, {
      servers: neutralizeDiscoveryValue(bridgeServersForOperator(servers), 'mcp-bridge/servers'),
    })
  })

  app.post('/api/mcp-bridge/servers', requireScope('admin'), requireOperatorRole, async (req, res) => {
    const schema = z.object({
      name: z.string().min(1).max(80),
      transport: z.enum(['streamable-http', 'sse', 'stdio']).default('streamable-http'),
      url: z.string().max(1000).optional().nullable(),
      command: z.string().max(200).optional().nullable(),
      args: z.array(z.string().max(300)).max(40).optional(),
      secretName: z.string().max(100).optional().nullable(),
      authHeaderName: z.string().max(60).optional(),
      authPrefix: z.string().max(40).optional(),
      envVarName: z.string().max(64).optional().nullable(),
      syncNow: z.boolean().default(true),
      exposeNativeTools: z.boolean().default(false),
    })
    const parsed = schema.safeParse(req.body)
    if (!parsed.success) {
      sendRedactedJson(res, 400, { error: parsed.error.issues[0]?.message ?? 'Nieprawidłowa konfiguracja serwera MCP.' })
      return
    }
    try {
      const created = await stores.bridge.add(parsed.data)
      let finalServer = created
      let syncWarning: string | null = null
      if (parsed.data.syncNow) {
        try {
          finalServer = await stores.bridge.sync(created.id)
        } catch (err) {
          syncWarning = describeError(err)
          finalServer = (await stores.bridge.get(created.id)) ?? created
        }
      }
      hub.publish('mcp_bridge_updated', { action: 'added', serverId: finalServer.id })
      if (finalServer.exposeNativeTools) notifyToolsListChanged()
      sendRedactedJson(res, 201, {
        server: neutralizeDiscoveryValue(bridgeServersForOperator([finalServer])[0], 'mcp-bridge/server'),
        syncWarning,
      })
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.patch('/api/mcp-bridge/servers/:id', requireScope('admin'), requireOperatorRole, async (req, res) => {
    const schema = z
      .object({
        enabled: z.boolean().optional(),
        exposeNativeTools: z.boolean().optional(),
      })
      .refine((v) => v.enabled !== undefined || v.exposeNativeTools !== undefined, {
        message: 'Podaj przynajmniej jedno pole: "enabled" lub "exposeNativeTools".',
      })
    const parsed = schema.safeParse(req.body)
    if (!parsed.success) {
      sendRedactedJson(res, 400, { error: parsed.error.issues[0]?.message ?? 'Nieprawidłowa aktualizacja mostka MCP.' })
      return
    }
    try {
      const serverRecord = await stores.bridge.updateOptions(req.params.id!, parsed.data)
      hub.publish('mcp_bridge_updated', { action: 'updated', serverId: serverRecord.id })
      notifyToolsListChanged()
      sendRedactedJson(res, 200, {
        server: neutralizeDiscoveryValue(bridgeServersForOperator([serverRecord])[0], 'mcp-bridge/server'),
      })
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.post('/api/mcp-bridge/servers/:id/sync', requireScope('admin'), requireOperatorRole, async (req, res) => {
    try {
      const serverRecord = await stores.bridge.sync(req.params.id!)
      hub.publish('mcp_bridge_updated', {
        action: serverRecord.pinStatus === 'drift_detected' ? 'drift_detected' : 'synced',
        serverId: serverRecord.id,
        tools: serverRecord.tools.length,
        pinStatus: serverRecord.pinStatus,
        driftCount: serverRecord.driftEvents.length,
      })
      notifyToolsListChanged()
      sendRedactedJson(res, 200, {
        server: neutralizeDiscoveryValue(bridgeServersForOperator([serverRecord])[0], 'mcp-bridge/server'),
      })
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.post('/api/mcp-bridge/servers/:id/repin', requireScope('admin'), requireOperatorRole, async (req, res) => {
    try {
      const serverRecord = await stores.bridge.repin(req.params.id!)
      hub.publish('mcp_bridge_updated', {
        action: 'repinned',
        serverId: serverRecord.id,
        pinStatus: serverRecord.pinStatus,
        pinnedFingerprint: serverRecord.pinnedFingerprint,
      })
      notifyToolsListChanged()
      sendRedactedJson(res, 200, {
        server: neutralizeDiscoveryValue(bridgeServersForOperator([serverRecord])[0], 'mcp-bridge/server'),
      })
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  const bridgePolicyStore = stores.bridgePolicyStore
  const outputGuardrailStore = stores.outputGuardrailStore

  app.get('/api/mcp-bridge/health', requireScope('traces:read'), requireAdminScope, async (_req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    const servers = await stores.bridge.list()
    const report = await bridgePolicyStore.buildHealthReport(servers)
    sendRedactedJson(res, 200, { ok: true, ...report })
  })

  app.get('/api/mcp-bridge/servers/:id/policy', requireScope('traces:read'), requireAdminScope, async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    const srv = await stores.bridge.get(req.params.id!)
    if (!srv) {
      sendRedactedJson(res, 404, { ok: false, error: 'bridge-server-not-found' })
      return
    }
    const [policy, circuit] = await Promise.all([
      bridgePolicyStore.getPolicy(srv.id),
      bridgePolicyStore.getCircuitSnapshot(srv.id),
    ])
    sendRedactedJson(res, 200, { ok: true, policy, circuit })
  })

  app.put('/api/mcp-bridge/servers/:id/policy', requireScope('admin'), requireOperatorRole, async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    const srv = await stores.bridge.get(req.params.id!)
    if (!srv) {
      sendRedactedJson(res, 404, { ok: false, error: 'bridge-server-not-found' })
      return
    }
    const schema = z.object({
      allowedTools: z.array(z.string().min(1).max(160)).max(200).nullable().optional(),
      deniedTools: z.array(z.string().min(1).max(160)).max(200).optional(),
      allowedEgressFields: z.array(z.string().min(1).max(160)).max(200).nullable().optional(),
      egressMode: z.enum(['reject', 'strip']).optional(),
      timeoutMs: z.number().int().min(1000).max(120_000).optional(),
      maxCallsPerWindow: z.number().int().min(0).max(100_000).nullable().optional(),
      windowMs: z.number().int().min(1000).max(86_400_000).optional(),
      circuitBreaker: z
        .object({
          failureThreshold: z.number().int().min(1).max(20).optional(),
          cooldownMs: z.number().int().min(1000).max(600_000).optional(),
        })
        .optional(),
    })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, { ok: false, error: 'invalid-bridge-policy' })
      return
    }
    const policy = await bridgePolicyStore.setPolicy(srv.id, parsed.data)
    sendRedactedJson(res, 200, { ok: true, policy })
  })

  app.post('/api/mcp-bridge/servers/:id/policy/evaluate', requireScope('admin'), requireOperatorRole, async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    const srv = await stores.bridge.get(req.params.id!)
    if (!srv) {
      sendRedactedJson(res, 404, { ok: false, error: 'bridge-server-not-found' })
      return
    }
    const schema = z.object({
      toolName: z.string().min(1).max(160),
      arguments: z.record(z.string(), z.unknown()).default({}),
    })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, { ok: false, error: 'invalid-bridge-policy-eval-request' })
      return
    }
    const evaluation = await bridgePolicyStore.evaluateCall(
      srv.id,
      parsed.data.toolName,
      parsed.data.arguments,
      { dryRun: true },
    )
    sendRedactedJson(res, 200, { ok: true, evaluation })
  })

  app.post('/api/mcp-bridge/servers/:id/circuit/reset', requireScope('admin'), requireOperatorRole, async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    const srv = await stores.bridge.get(req.params.id!)
    if (!srv) {
      sendRedactedJson(res, 404, { ok: false, error: 'bridge-server-not-found' })
      return
    }
    const circuit = bridgePolicyStore.resetCircuit(srv.id)
    sendRedactedJson(res, 200, { ok: true, circuit })
  })

  app.post('/api/mcp-bridge/servers/:id/call', requireScope('admin'), requireOperatorRole, async (req, res) => {
    const schema = z.object({
      toolName: z.string().min(1).max(160),
      arguments: z.record(z.string(), z.unknown()).default({}),
      sessionId: z.string().max(120).optional(),
    })
    const parsed = schema.safeParse(req.body)
    if (!parsed.success) {
      sendRedactedJson(res, 400, { error: 'Podaj nazwę narzędzia i obiekt argumentów.' })
      return
    }
    const caller = (req as Request & { caller: AuthenticatedCaller }).caller
    const sessionId = parsed.data.sessionId?.trim() || `bridge_${newSessionId()}`
    const started = Date.now()
    const decision = await bridgePolicyStore.evaluateCall(
      req.params.id!,
      parsed.data.toolName,
      parsed.data.arguments,
    )
    if (!decision.allowed) {
      stores.traces.record({
        sessionId,
        agent: caller.label,
        tokenId: caller.tokenId ?? null,
        kind: 'tool',
        tool: `bridge:${req.params.id}:${parsed.data.toolName}`,
        status: 'error',
        durationMs: Date.now() - started,
        args: JSON.stringify(parsed.data.arguments).slice(0, 500),
        error: (decision.reason ?? decision.code).slice(0, 400),
      })
      await stores.traces.waitForPending()
      sendRedactedJson(res, decision.statusCode, {
        ok: false,
        error: decision.reason,
        code: decision.code,
        degraded: decision.degraded,
        blockedFields: decision.blockedFields,
        circuitState: decision.circuitState,
      })
      return
    }
    try {
      // The policy timeout must bound the real call, not only appear in the policy document.
      const bridgePolicy = await bridgePolicyStore.getPolicy(req.params.id!)
      let timeoutHandle: ReturnType<typeof setTimeout> | undefined
      const outcome = await Promise.race([
        stores.bridge.callTool(req.params.id!, parsed.data.toolName, decision.sanitizedArgs),
        new Promise<never>((_, reject) => {
          timeoutHandle = setTimeout(
            () => reject(new Error(`Bridge call timed out after ${bridgePolicy.timeoutMs} ms.`)),
            bridgePolicy.timeoutMs,
          )
        }),
      ]).finally(() => {
        if (timeoutHandle) clearTimeout(timeoutHandle)
      })
      const durationMs = Date.now() - started
      const extraSecrets = await stores.secrets.rawValues().catch(() => [])
      const post = await stores.contextGuard.processAfterToolCall({
        sessionId,
        agent: caller.label,
        tool: `bridge:${outcome.serverName}:${outcome.toolName}`,
        args: decision.sanitizedArgs,
        readOnlyHint: false,
        result: {
          isError: outcome.isError,
          content: [{ type: 'text', text: outcome.text }],
        },
        extraSecrets,
      })
      const rawFinalText =
        (post.result.content ?? [])
          .filter((c) => c.type === 'text' && typeof c.text === 'string')
          .map((c) => c.text!)
          .join('\n') || outcome.text
      const guard = await outputGuardrailStore.inspectAndRecord({
        text: rawFinalText,
        sourceName: `bridge:${outcome.serverName}:${outcome.toolName}`,
        extraSecrets,
      })
      if (guard.blocked) {
        await bridgePolicyStore.recordOutcome(req.params.id!, false, 'output_guardrail_blocked')
        stores.traces.record({
          sessionId,
          agent: caller.label,
          tokenId: caller.tokenId ?? null,
          kind: 'tool',
          tool: `bridge:${outcome.serverName}:${outcome.toolName}`,
          status: 'error',
          durationMs,
          args: JSON.stringify(decision.sanitizedArgs).slice(0, 500),
          error: guard.reason.slice(0, 400),
        })
        await stores.traces.waitForPending()
        sendRedactedJson(res, 422, {
          ok: false,
          code: 'output_guardrail_blocked',
          error: guard.reason,
          findings: guard.findings,
          highCount: guard.highCount,
          mediumCount: guard.mediumCount,
        })
        return
      }
      const finalText = guard.text
      await bridgePolicyStore.recordOutcome(
        req.params.id!,
        !outcome.isError,
        outcome.isError ? finalText.slice(0, 200) : null,
      )
      const traceEvent = stores.traces.record({
        sessionId,
        agent: caller.label,
        tokenId: caller.tokenId ?? null,
        kind: 'tool',
        tool: `bridge:${outcome.serverName}:${outcome.toolName}`,
        status: outcome.isError ? 'error' : 'ok',
        durationMs,
        args: JSON.stringify(decision.sanitizedArgs).slice(0, 500),
        outputChars: finalText.length,
        tokens: Math.ceil(finalText.length / 4),
        ...(outcome.isError ? { error: finalText.slice(0, 400) } : {}),
      })
      await stores.traces.waitForPending()
      sendRedactedJson(res, 200, {
        outcome: {
          ...outcome,
          text: finalText,
          spilled: post.spilled,
          artifactId: post.artifactId,
          sessionId,
          traceId: traceEvent.id,
          durationMs,
          strippedEgressFields: decision.blockedFields,
          guardrail: {
            action: guard.action,
            modified: guard.modified,
            findingsCount: guard.findings.length,
            highCount: guard.highCount,
            mediumCount: guard.mediumCount,
            dlpRedactions: guard.dlpRedactions,
          },
        },
      })
    } catch (error) {
      const durationMs = Date.now() - started
      const errMsg = describeError(error)
      await bridgePolicyStore.recordOutcome(req.params.id!, false, errMsg.slice(0, 200))
      stores.traces.record({
        sessionId,
        agent: caller.label,
        tokenId: caller.tokenId ?? null,
        kind: 'tool',
        tool: `bridge:${req.params.id}:${parsed.data.toolName}`,
        status: 'error',
        durationMs,
        args: JSON.stringify(decision.sanitizedArgs).slice(0, 500),
        error: errMsg.slice(0, 400),
      })
      await stores.traces.waitForPending()
      sendRedactedJson(res, /timed out after \d+ ms/.test(errMsg) ? 504 : 400, { error: errMsg })
    }
  })

  app.delete('/api/mcp-bridge/servers/:id', requireScope('admin'), requireOperatorRole, async (req, res) => {
    try {
      const outcome = await stores.bridge.remove(req.params.id!)
      hub.publish('mcp_bridge_updated', { action: 'removed', serverId: outcome.id })
      notifyToolsListChanged()
      sendRedactedJson(res, 200, outcome)
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  // --- Federation upstream admin (R358 / T112, path A step 1) ---
  // Admin probes do not expose tools via tools/list. All routes use
  // the same admin scope, Host/Origin guard (CSRF) and redaction as the rest
  // of the console. GET returns auth metadata only, never a secret value.
  const sendUpstreamError = (res: Response, error: unknown): void => {
    if (error instanceof UpstreamError) {
      sendRedactedJson(res, error.status, { code: error.code, error: error.message })
      return
    }
    sendRedactedJson(res, 500, { code: 'UPSTREAM_STORE_ERROR', error: 'The upstream store operation failed.' })
  }

  // R368: an audit write failure is never silent. Write the event to the
  // fallback log in AGENT_ENV_HOME and keep `auditDegraded` visible in every
  // admin response and in GET /upstream.
  const auditFallbackFile = join(stores.config.home, 'audit-fallback.jsonl')
  let auditDegraded = false
  const recordUpstreamAudit = async (
    req: Request, action: string, record: { id: string; pin?: string; pendingDigest?: string }, digest?: string | null,
  ): Promise<boolean> => {
    const caller = (req as Request & { caller?: AuthenticatedCaller }).caller
    const actor = caller?.label || (caller?.role ?? 'admin')
    const at = new Date().toISOString()
    const recordedDigest = digest !== undefined ? digest : (record.pin ?? record.pendingDigest ?? null)
    const event = {
      ts: at, sessionId: 'federation-audit', agent: actor, kind: 'tool' as const,
      tool: `federation_upstream_${action}`, status: 'ok' as const,
      meta: { audit: true, group: 'federation', action, actor, at, recordId: record.id, digest: recordedDigest },
    }
    try {
      stores.traces.record(event)
      await stores.traces.waitForPendingStrict()
    } catch {
      auditDegraded = true
      try {
        await ensureDir(stores.config.home)
        await appendFile(auditFallbackFile, `${redactText(JSON.stringify({ ...event, fallback: true }))}\n`, 'utf8')
      } catch {
        console.error('[federation] audit fallback log write failed')
      }
    }
    return auditDegraded
  }

  app.post('/upstream', requireScope('admin'), requireOperatorRole, async (req, res) => {
    try {
      const result = await stores.upstreams.upsert(req.body)
      const upstream = publicUpstreamRecord(result.record)
      const auditDegraded = await recordUpstreamAudit(req, result.action, result.record)
      sendRedactedJson(res, result.created ? 201 : 200, {
        upstream,
        created: result.created,
        action: result.action,
        auditDegraded,
      })
    } catch (error) {
      sendUpstreamError(res, error)
    }
  })

  app.post('/upstream/:id/probe', requireScope('admin'), requireOperatorRole, async (req, res) => {
    try {
      const body = req.body ?? {}
      if (typeof body !== 'object' || Array.isArray(body) ||
          Object.keys(body).some(key => key !== 'approveDigest') ||
          (body.approveDigest !== undefined && typeof body.approveDigest !== 'string')) {
        throw new UpstreamError('UPSTREAM_INVALID_BODY', 'Invalid probe options.')
      }
      const upstream = await stores.upstreams.probe(req.params.id!, body.approveDigest)
      const action = body.approveDigest === undefined ? 'probe' : 'approveDigest'
      const auditDegraded = await recordUpstreamAudit(req, action, upstream)
      sendRedactedJson(res, 200, { upstream, auditDegraded })
    } catch (error) {
      sendUpstreamError(res, error)
    }
  })

  app.post('/upstream/:id/suspect', requireScope('admin'), requireOperatorRole, async (req, res) => {
    try {
      const upstream = await stores.upstreams.markSuspect(req.params.id!)
      const auditDegraded = await recordUpstreamAudit(req, 'suspect', upstream)
      sendRedactedJson(res, 200, { upstream, auditDegraded })
    } catch (error) {
      sendUpstreamError(res, error)
    }
  })

  app.post('/upstream/:id/quarantine', requireScope('admin'), requireOperatorRole, async (req, res) => {
    try {
      const upstream = await stores.upstreams.markSuspect(req.params.id!)
      const auditDegraded = await recordUpstreamAudit(req, 'quarantine', upstream)
      sendRedactedJson(res, 200, { upstream, auditDegraded })
    } catch (error) {
      sendUpstreamError(res, error)
    }
  })

  app.post('/upstream/:id/approve', requireScope('admin'), requireOperatorRole, async (req, res) => {
    try {
      const upstream = await stores.upstreams.approveSuspect(req.params.id!)
      const auditDegraded = await recordUpstreamAudit(req, 'approve', upstream)
      sendRedactedJson(res, 200, { upstream, auditDegraded })
    } catch (error) {
      sendUpstreamError(res, error)
    }
  })

  app.post('/upstream/:id/pin', requireScope('admin'), requireOperatorRole, async (req, res) => {
    try {
      const upstream = await stores.upstreams.pin(req.params.id!)
      const auditDegraded = await recordUpstreamAudit(req, 'pin', upstream, upstream.pin ?? null)
      sendRedactedJson(res, 200, { upstream, auditDegraded })
    } catch (error) {
      sendUpstreamError(res, error)
    }
  })

  app.get('/upstream', requireScope('admin'), async (_req, res) => {
    try {
      const upstreams = await stores.upstreams.publicCatalog()
      let contextCost = null
      try {
        contextCost = await measureFederationContextCost({ records: upstreams })
      } catch {
        contextCost = null
      }
      sendRedactedJson(res, 200, {
        upstreams,
        totals: readyUsage(upstreams),
        count: upstreams.length,
        limit: UPSTREAM_LIMIT,
        auditDegraded,
        contextCost,
      })
    } catch (error) {
      sendUpstreamError(res, error)
    }
  })

  app.delete('/upstream/:id', requireScope('admin'), requireOperatorRole, async (req, res) => {
    try {
      const previous = await stores.upstreams.get(req.params.id!)
      const outcome = await stores.upstreams.remove(req.params.id!)
      const degraded = previous ? await recordUpstreamAudit(req, 'delete', previous) : auditDegraded
      sendRedactedJson(res, 200, { ...outcome, auditDegraded: degraded })
    } catch (error) {
      sendUpstreamError(res, error)
    }
  })

  // --- Automation Execution Helper (used by Cron Scheduler, Manual Run, and Incoming Webhooks) ---
  async function executeAutomationTarget(target: {
    sourceType: 'cron' | 'webhook'
    sourceId: string
    sourceName: string
    actionType: 'agent_run' | 'mcp_tool'
    prompt?: string | null
    toolName?: string | null
    toolArgs?: Record<string, unknown>
    allowedToolGroups?: string[]
  }): Promise<{ status: 'ok' | 'error'; summary: string; runId: string | null; durationMs: number }> {
    const started = Date.now()
    if (target.actionType === 'agent_run') {
      try {
        const { run } = await runner.startRun({
          title: `[${target.sourceType}] ${target.sourceName}`,
          prompt: target.prompt || 'Wykonaj zaplanowane zadanie.',
          allowedToolGroups: target.allowedToolGroups?.length ? target.allowedToolGroups : ['environment', 'memory', 'tasks', 'git', 'sqlite'],
          maxSteps: 8,
          maxDurationMs: 60_000,
          maxTokenBudget: 24_000,
        })
        return {
          status: 'ok',
          runId: run.id,
          summary: `Uruchomiono przebieg agenta ${run.id} (${run.status}).`,
          durationMs: Date.now() - started,
        }
      } catch (error) {
        return {
          status: 'error',
          runId: null,
          summary: describeError(error),
          durationMs: Date.now() - started,
        }
      }
    }

    let client: Client | null = null
    let closeServer: (() => Promise<void>) | null = null
    try {
      const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair()
      const sessionId = newSessionId()
      const { server } = buildMcpServerInstance(stores, {
        sessionId,
        agent: `automation:${target.sourceType}:${target.sourceName}`,
        enforcePolicyGates: false,
      })
      await server.connect(serverTransport)
      closeServer = () => server.close()
      client = await createMcpClient({ name: 'automation-runner', version: stores.config.version })
      await client.connect(clientTransport)
      const result = await client.callTool({
        name: target.toolName!,
        arguments: target.toolArgs ?? {},
      })
      const text = Array.isArray(result.content)
        ? result.content.map((c) => (typeof c === 'object' && c && 'text' in c ? String(c.text) : '')).join('\n')
        : ''
      return {
        status: result.isError ? 'error' : 'ok',
        runId: null,
        summary: redactText(text || 'Zakończono wywołanie narzędzia.').slice(0, 600),
        durationMs: Date.now() - started,
      }
    } catch (error) {
      return {
        status: 'error',
        runId: null,
        summary: describeError(error),
        durationMs: Date.now() - started,
      }
    } finally {
      await client?.close().catch(() => undefined)
      await closeServer?.().catch(() => undefined)
    }
  }

  async function runCronJobNow(job: CronJobRecord) {
    await stores.automations.markCronStarted(job.id)
    const outcome = await executeAutomationTarget({
      sourceType: 'cron',
      sourceId: job.id,
      sourceName: job.name,
      actionType: job.actionType,
      prompt: job.prompt,
      toolName: job.toolName,
      toolArgs: job.toolArgs,
      allowedToolGroups: job.allowedToolGroups,
    })
    const execRecord = await stores.automations.recordCronFinished(job.id, outcome)
    hub.publish('automation_triggered', {
      sourceType: 'cron',
      sourceId: job.id,
      status: outcome.status,
      runId: outcome.runId,
    })
    return { outcome, execution: execRecord }
  }

  let schedulerBusy = false
  const schedulerTimer = options?.disableScheduler
    ? null
    : setInterval(() => {
        if (schedulerBusy) return
        schedulerBusy = true
        void (async () => {
          try {
            const dueJobs = await stores.automations.listDueCronJobs()
            for (const job of dueJobs) {
              await runCronJobNow(job)
            }
          } catch {
            // Keep scheduler resilient
          } finally {
            schedulerBusy = false
          }
        })()
      }, 15_000)
  schedulerTimer?.unref()

  // The nightly golden run: a due schedule runs the task files for real and
  // writes both the golden run and the outcome ledger entry the C3 gate reads.
  let goldenEvalBusy = false
  const goldenEvalTimer = options?.disableScheduler
    ? null
    : setInterval(() => {
        if (goldenEvalBusy) return
        goldenEvalBusy = true
        void (async () => {
          try {
            await runDueGoldenEvaluations({ config: stores.config, skills: stores.skills })
          } catch {
            // Keep the nightly loop resilient; the schedule keeps its nextAt.
          } finally {
            goldenEvalBusy = false
          }
        })()
      }, 30_000)
  goldenEvalTimer?.unref()

  let complianceAuditorBusy = false
  const complianceAuditorTimer = options?.disableScheduler
    ? null
    : setInterval(() => {
        if (complianceAuditorBusy) return
        complianceAuditorBusy = true
        void (async () => {
          try {
            const currentReport = await stores.complianceBrainstorming.getComplianceReport()
            if (!currentReport.config.enabled) return
            const scanned = await stores.complianceBrainstorming.runComplianceScan(
              {
                policies: stores.policies,
                orchestrator: stores.orchestrator,
                runs: stores.runs,
                skills: stores.skills,
                tasks: stores.tasks,
              },
              'background_daemon',
            )
            hub.publish('compliance_auditor_updated', {
              action: 'background_daemon_scan',
              complianceScorePct: scanned.complianceScorePct,
              totalOpenCount: scanned.totalOpenCount,
              highlightedRuleIds: scanned.highlightedRuleIds,
            })
          } catch {
            // Keep background compliance daemon resilient
          } finally {
            complianceAuditorBusy = false
          }
        })()
      }, 30_000)
  complianceAuditorTimer?.unref()

  let agentBehaviorAuditBusy = false
  const agentBehaviorAuditTimer = options?.disableScheduler
    ? null
    : setInterval(() => {
        if (agentBehaviorAuditBusy) return
        agentBehaviorAuditBusy = true
        void (async () => {
          try {
            const currentReport = await stores.coordinationHub.getAgentBehaviorAuditReport({
              policies: stores.policies,
              runs: stores.runs,
            })
            if (!currentReport.config.enabled) return
            const scanned = await stores.coordinationHub.runAgentBehaviorAuditScan(
              {
                policies: stores.policies,
                runs: stores.runs,
              },
              'periodic_daemon',
            )
            hub.publish('coordination_hub_updated', {
              action: 'periodic_daemon_scan',
              overallComplianceScorePct: scanned.summary.overallComplianceScorePct,
              openFindingsCount: scanned.summary.openFindingsCount,
              receiptSha256: scanned.recentScansHistory[0]?.receiptSha256 ?? null,
            })
          } catch {
            // Keep periodic agent behavior audit daemon resilient
          } finally {
            agentBehaviorAuditBusy = false
          }
        })()
      }, 45_000)
  agentBehaviorAuditTimer?.unref()

  // R223 (G4): periodic SLO alert evaluation so a change is delivered even
  // when nobody opens the metrics screen. Repeating an unchanged evaluation
  // emits nothing.
  if (!options?.disableScheduler) void measureStorage()
  let sloAlertTimerBusy = false
  const sloAlertTimer = options?.disableScheduler
    ? null
    : setInterval(() => {
        void measureStorage()
        if (sloAlertTimerBusy) return
        sloAlertTimerBusy = true
        void (async () => {
          try {
            await collectProductReportWithAlerts('en')
          } catch {
            // Keep the alert loop resilient.
          } finally {
            sloAlertTimerBusy = false
          }
        })()
      }, 300_000)
  sloAlertTimer?.unref()

  // --- Automations REST API ---
  app.get('/api/automations', requireScope('traces:read'), requireAdminScope, async (_req, res) => {
    const all = await stores.automations.listAll()
    sendRedactedJson(res, 200, {
      ...all,
      webhooks: all.webhooks.map(({ secretHash: _omit, ...pub }) => pub),
    })
  })

  app.post('/api/automations/cron', requireScope('admin'), requireOperatorRole, async (req, res) => {
    const schema = z.object({
      name: z.string().min(1).max(100),
      intervalMinutes: z.number().int().min(1).max(10_080).default(60),
      cronExpr: z.string().max(60).optional().nullable(),
      actionType: z.enum(['agent_run', 'mcp_tool']).default('mcp_tool'),
      prompt: z.string().max(4000).optional().nullable(),
      toolName: z.string().max(120).optional().nullable(),
      toolArgs: z.record(z.string(), z.unknown()).default({}),
      allowedToolGroups: z.array(z.string()).optional(),
      enabled: z.boolean().default(true),
    })
    const parsed = schema.safeParse(req.body)
    if (!parsed.success) {
      sendRedactedJson(res, 400, { error: parsed.error.issues[0]?.message ?? 'Nieprawidłowe dane zadania cron.' })
      return
    }
    try {
      const caller = (req as Request & { caller: AuthenticatedCaller }).caller
      const job = await stores.automations.createCronJob({ ...parsed.data, author: caller.label })
      hub.publish('automation_triggered', { action: 'cron_created', sourceId: job.id })
      sendRedactedJson(res, 201, { job })
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.patch('/api/automations/cron/:id', requireScope('admin'), requireOperatorRole, async (req, res) => {
    const schema = z.object({ enabled: z.boolean() })
    const parsed = schema.safeParse(req.body)
    if (!parsed.success) {
      sendRedactedJson(res, 400, { error: 'Podaj wartość boolean "enabled".' })
      return
    }
    try {
      const job = await stores.automations.toggleCronJob(req.params.id!, parsed.data.enabled)
      hub.publish('automation_triggered', { action: 'cron_toggled', sourceId: job.id })
      sendRedactedJson(res, 200, { job })
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.post('/api/automations/cron/:id/run', requireScope('admin'), requireOperatorRole, async (req, res) => {
    const job = await stores.automations.getCronJob(req.params.id!)
    if (!job) {
      sendRedactedJson(res, 404, { error: 'Nie znaleziono zadania cron.' })
      return
    }
    const result = await runCronJobNow(job)
    sendRedactedJson(res, 200, result)
  })

  app.delete('/api/automations/cron/:id', requireScope('admin'), requireOperatorRole, async (req, res) => {
    try {
      const outcome = await stores.automations.deleteCronJob(req.params.id!)
      hub.publish('automation_triggered', { action: 'cron_deleted', sourceId: outcome.id })
      sendRedactedJson(res, 200, outcome)
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.post('/api/automations/webhooks', requireScope('admin'), requireOperatorRole, async (req, res) => {
    const schema = z.object({
      name: z.string().min(1).max(100),
      slug: z.string().min(2).max(49),
      actionType: z.enum(['agent_run', 'mcp_tool']).default('mcp_tool'),
      promptTemplate: z.string().max(4000).optional().nullable(),
      toolName: z.string().max(120).optional().nullable(),
      toolArgs: z.record(z.string(), z.unknown()).default({}),
      allowedToolGroups: z.array(z.string()).optional(),
    })
    const parsed = schema.safeParse(req.body)
    if (!parsed.success) {
      sendRedactedJson(res, 400, { error: parsed.error.issues[0]?.message ?? 'Nieprawidłowe dane webhooka.' })
      return
    }
    try {
      const caller = (req as Request & { caller: AuthenticatedCaller }).caller
      const created = await stores.automations.createWebhook({ ...parsed.data, author: caller.label })
      hub.publish('automation_triggered', { action: 'webhook_created', sourceId: created.webhook.id })
      const { secretHash: _omit, ...publicWebhook } = created.webhook
      res.status(201).setHeader('Cache-Control', 'no-store').json({
        webhook: publicWebhook,
        endpointPath: `/api/hooks/${created.webhook.slug}`,
        oneTimeSecret: created.secret,
      })
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.delete('/api/automations/webhooks/:id', requireScope('admin'), requireOperatorRole, async (req, res) => {
    try {
      const outcome = await stores.automations.deleteWebhook(req.params.id!)
      hub.publish('automation_triggered', { action: 'webhook_deleted', sourceId: outcome.id })
      sendRedactedJson(res, 200, outcome)
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  const toolHookStore = new ToolHookStore(stores.config.home)

  app.post('/api/hooks/evaluate', requireScope('memory:read'), async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    const schema = z.object({
      phase: z.enum(['pre_tool_call', 'post_tool_call']),
      tool: z.string().min(1).max(120),
      group: z.string().max(60).optional(),
      args: z.unknown().optional(),
      resultStatus: z.enum(['ok', 'error']).optional(),
    })
    const parsed = schema.safeParse(req.body)
    if (!parsed.success) {
      sendRedactedJson(res, 400, { ok: false, error: 'invalid-hook-eval-request' })
      return
    }
    const evaluation = await toolHookStore.evaluate(parsed.data)
    sendRedactedJson(res, 200, { ok: true, ...evaluation })
  })

  // --- Public Incoming Webhook Ingress (Token verified in constant time) ---
  app.post('/api/hooks/:slug', async (req, res) => {
    const webhook: WebhookRecord | null = await stores.automations.getWebhookBySlug(req.params.slug ?? '')
    if (!webhook || !webhook.enabled) {
      sendRedactedJson(res, 404, { error: 'Webhook nie istnieje lub jest wyłączony.' })
      return
    }
    const headerToken = typeof req.headers['x-webhook-token'] === 'string' ? req.headers['x-webhook-token'] : undefined
    const authHeader = typeof req.headers.authorization === 'string' ? req.headers.authorization : ''
    const bearerToken = authHeader.toLowerCase().startsWith('bearer ') ? authHeader.slice(7).trim() : undefined
    const providedToken = headerToken || bearerToken

    if (!stores.automations.verifyWebhookAuth(webhook, providedToken)) {
      sendRedactedJson(res, 401, { error: 'Nieprawidłowy lub brakujący token uwierzytelniający webhooka.' })
      return
    }

    const payloadJson = JSON.stringify(req.body ?? {}).slice(0, 6000)
    const renderedPrompt = (webhook.promptTemplate ?? 'Przetwórz przychodzący webhook: {{payload}}').replace(
      /\{\{\s*payload\s*\}\}/g,
      payloadJson,
    )
    const mergedToolArgs =
      webhook.actionType === 'mcp_tool'
        ? { ...webhook.toolArgs, ...(req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? (req.body as Record<string, unknown>) : {}) }
        : webhook.toolArgs

    const outcome = await executeAutomationTarget({
      sourceType: 'webhook',
      sourceId: webhook.id,
      sourceName: webhook.name,
      actionType: webhook.actionType,
      prompt: renderedPrompt,
      toolName: webhook.toolName,
      toolArgs: mergedToolArgs,
      allowedToolGroups: webhook.allowedToolGroups,
    })
    const execution = await stores.automations.recordWebhookExecution(webhook.id, outcome)
    hub.publish('automation_triggered', {
      sourceType: 'webhook',
      sourceId: webhook.id,
      slug: webhook.slug,
      status: outcome.status,
      runId: outcome.runId,
    })
    sendRedactedJson(res, outcome.status === 'ok' ? 200 : 500, { ok: outcome.status === 'ok', outcome, execution })
  })

  // --- Interactive Browser Sessions REST API ---
  app.get('/api/browser/sessions', requireScope('traces:read'), requireAdminScope, async (_req, res) => {
    const info = await browserInfo(stores.config.browserBin, stores.config.browserTimeoutMs)
    sendRedactedJson(res, 200, {
      browserAvailable: info.available,
      browserCommand: info.command,
      browserVersion: info.version,
      browserHint: info.available ? null : info.hint,
      sessions: stores.browserSessions.listSessions(),
    })
  })

  app.post('/api/browser/sessions', requireScope('admin'), requireOperatorRole, async (req, res) => {
    const schema = z.object({
      url: z.string().min(1).max(2000),
      width: z.number().int().min(320).max(1920).default(1280),
      height: z.number().int().min(240).max(1200).default(800),
      waitMs: z.number().int().min(150).max(15_000).default(1200),
    })
    const parsed = schema.safeParse(req.body)
    if (!parsed.success) {
      sendRedactedJson(res, 400, { error: parsed.error.issues[0]?.message ?? 'Podaj poprawny URL strony.' })
      return
    }
    try {
      const snapshot = await stores.browserSessions.startSession(parsed.data)
      sendRedactedJson(res, 201, { snapshot })
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.post('/api/browser/sessions/:id/action', requireScope('admin'), requireOperatorRole, async (req, res) => {
    const schema = z.object({
      action: z.enum(['navigate', 'click', 'type', 'inspect']),
      url: z.string().max(2000).optional(),
      selector: z.string().max(400).optional(),
      text: z.string().max(4000).optional(),
      clear: z.boolean().optional(),
      submit: z.boolean().optional(),
    })
    const parsed = schema.safeParse(req.body)
    if (!parsed.success) {
      sendRedactedJson(res, 400, { error: 'Nieprawidłowa akcja sesji przeglądarki.' })
      return
    }
    try {
      const sessionId = req.params.id!
      let snapshot
      if (parsed.data.action === 'navigate') {
        if (!parsed.data.url) throw new Error('Wymagany parametr "url".')
        snapshot = await stores.browserSessions.navigate(sessionId, { url: parsed.data.url })
      } else if (parsed.data.action === 'click') {
        if (!parsed.data.selector) throw new Error('Wymagany parametr "selector".')
        snapshot = await stores.browserSessions.click(sessionId, { selector: parsed.data.selector })
      } else if (parsed.data.action === 'type') {
        if (!parsed.data.selector) throw new Error('Wymagany parametr "selector".')
        snapshot = await stores.browserSessions.type(sessionId, {
          selector: parsed.data.selector,
          text: parsed.data.text ?? '',
          clear: parsed.data.clear,
          submit: parsed.data.submit,
        })
      } else {
        snapshot = await stores.browserSessions.inspect(sessionId, { selector: parsed.data.selector })
      }
      sendRedactedJson(res, 200, { snapshot })
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.delete('/api/browser/sessions/:id', requireScope('admin'), requireOperatorRole, async (req, res) => {
    const outcome = await stores.browserSessions.closeSession(req.params.id!)
    sendRedactedJson(res, 200, outcome)
  })

  // --- Multi-Provider AI Inference REST API ---
  app.get('/api/inference/providers', requireScope('traces:read'), requireAdminScope, async (_req, res) => {
    res.locals.dashboardTiming = observeDashboardRead(res, '/api/inference/providers', { started: res.locals.requestStarted })
    sendRedactedJson(res, 200, await stores.inference.listForAdmin())
  })

  app.post('/api/inference/providers', requireScope('admin'), requireOperatorRole, async (req, res) => {
    const schema = z.object({
      presetId: z.string().max(40).nullable().optional(),
      name: z.string().min(1).max(80),
      apiFormat: z.enum(['openai-compatible', 'anthropic']).default('openai-compatible'),
      baseUrl: z.string().min(8).max(400),
      defaultModel: z.string().min(1).max(160),
      models: z.array(z.string().min(1).max(160)).max(80).optional(),
      secretName: z.string().max(80).nullable().optional(),
      apiKey: z.string().max(8000).optional(),
      envVarName: z.string().max(64).nullable().optional(),
      extraHeaders: z.record(z.string(), z.string()).optional(),
      enabled: z.boolean().default(true),
      setAsDefault: z.boolean().default(false),
    })
    const parsed = schema.safeParse(req.body)
    if (!parsed.success) {
      sendRedactedJson(res, 400, { error: parsed.error.issues[0]?.message ?? 'Nieprawidłowa konfiguracja dostawcy AI.' })
      return
    }
    try {
      const caller = (req as Request & { caller: AuthenticatedCaller }).caller
      let resolvedSecretName = parsed.data.secretName?.trim() || null
      if (parsed.data.apiKey?.trim()) {
        const autoName =
          resolvedSecretName ||
          `${parsed.data.presetId || parsed.data.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 28)}-api-key`
        await stores.secrets.set({
          name: autoName,
          value: parsed.data.apiKey.trim(),
          description: `Klucz API dla dostawcy AI: ${parsed.data.name}`,
          overwrite: true,
          agent: caller.label,
        })
        resolvedSecretName = autoName
      }
      const provider = await stores.inference.add({
        presetId: parsed.data.presetId,
        name: parsed.data.name,
        apiFormat: parsed.data.apiFormat,
        baseUrl: parsed.data.baseUrl,
        defaultModel: parsed.data.defaultModel,
        models: parsed.data.models,
        secretName: resolvedSecretName,
        envVarName: parsed.data.envVarName,
        extraHeaders: parsed.data.extraHeaders,
        enabled: parsed.data.enabled,
        setAsDefault: parsed.data.setAsDefault,
      })
      hub.publish('inference_updated', { action: 'added', providerId: provider.id })
      sendRedactedJson(res, 201, { provider })
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.patch('/api/inference/providers/:id', requireScope('admin'), requireOperatorRole, async (req, res) => {
    const schema = z.object({
      name: z.string().min(1).max(80).optional(),
      baseUrl: z.string().min(8).max(400).optional(),
      defaultModel: z.string().min(1).max(160).optional(),
      models: z.array(z.string().min(1).max(160)).max(80).optional(),
      secretName: z.string().max(80).nullable().optional(),
      apiKey: z.string().max(8000).optional(),
      envVarName: z.string().max(64).nullable().optional(),
      extraHeaders: z.record(z.string(), z.string()).optional(),
      enabled: z.boolean().optional(),
    })
    const parsed = schema.safeParse(req.body)
    if (!parsed.success) {
      sendRedactedJson(res, 400, { error: parsed.error.issues[0]?.message ?? 'Nieprawidłowe parametry aktualizacji dostawcy AI.' })
      return
    }
    try {
      const existing = await stores.inference.get(req.params.id!)
      if (!existing) {
        sendRedactedJson(res, 404, { error: 'Nie znaleziono dostawcy AI.' })
        return
      }
      const caller = (req as Request & { caller: AuthenticatedCaller }).caller
      let nextSecretName = parsed.data.secretName
      if (!existing.builtin && parsed.data.apiKey?.trim()) {
        const targetSecretName =
          parsed.data.secretName?.trim() ||
          existing.secretName ||
          `${existing.presetId || existing.id}-api-key`
        await stores.secrets.set({
          name: targetSecretName,
          value: parsed.data.apiKey.trim(),
          description: `Klucz API dla dostawcy AI: ${parsed.data.name || existing.name}`,
          overwrite: true,
          agent: caller.label,
        })
        nextSecretName = targetSecretName
      }
      const provider = await stores.inference.update(req.params.id!, {
        name: parsed.data.name,
        baseUrl: parsed.data.baseUrl,
        defaultModel: parsed.data.defaultModel,
        models: parsed.data.models,
        ...(nextSecretName !== undefined ? { secretName: nextSecretName } : {}),
        credentialsChanged: !existing.builtin && Boolean(parsed.data.apiKey?.trim()),
        envVarName: parsed.data.envVarName,
        extraHeaders: parsed.data.extraHeaders,
        enabled: parsed.data.enabled,
      })
      hub.publish('inference_updated', { action: 'updated', providerId: provider.id })
      sendRedactedJson(res, 200, { provider })
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.post('/api/inference/providers/:id/default', requireScope('admin'), requireOperatorRole, async (req, res) => {
    try {
      const provider = await stores.inference.setDefault(req.params.id!)
      hub.publish('inference_updated', { action: 'default_changed', providerId: provider.id })
      sendRedactedJson(res, 200, { provider })
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.get('/api/inference/providers/:id/models', requireScope('traces:read'), async (req, res) => {
    try {
      const result = await fetchProviderModels(
        stores.inference,
        req.params.id!,
        Math.min(stores.config.inferenceTimeoutMs, 20_000),
      )
      sendRedactedJson(res, 200, result)
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.post('/api/inference/providers/:id/test', requireScope('admin'), requireOperatorRole, async (req, res) => {
    try {
      const prov = await stores.inference.get(req.params.id!)
      const result = await testInferenceProvider(
        stores.inference,
        req.params.id!,
        Math.min(stores.config.inferenceTimeoutMs, 30_000),
      )
      await latencyMonitor
        .recordSample({
          providerId: result.providerId,
          providerName: result.providerName,
          apiFormat: prov?.apiFormat ?? 'openai-compatible',
          model: result.model,
          durationMs: result.latencyMs,
          totalTokens: result.usageTokens,
          promptTokens: result.promptTokens,
          completionTokens: result.completionTokens,
          status: result.ok ? 'ok' : 'error',
          source: 'provider_test',
          errorExcerpt: result.error,
        })
        .catch(() => undefined)
      hub.publish('inference_updated', { action: 'tested', providerId: result.providerId, ok: result.ok })
      sendRedactedJson(res, 200, { result })
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.post('/api/inference/complete', requireScope('admin'), requireOperatorRole, async (req, res) => {
    const schema = z.object({
      providerId: z.string().max(80).nullable().optional(),
      model: z.string().max(160).nullable().optional(),
      system: z.string().max(4000).optional(),
      prompt: z.string().min(1).max(24_000),
    })
    const parsed = schema.safeParse(req.body)
    if (!parsed.success) {
      sendRedactedJson(res, 400, { error: parsed.error.issues[0]?.message ?? 'Podaj treść promptu.' })
      return
    }
    try {
      const resolved = await stores.inference.resolveActiveProvider(parsed.data.providerId)
      const chosenModel = parsed.data.model?.trim() || resolved.provider.defaultModel
      const started = Date.now()
      const turn = await runInferenceChatTurn({
        provider: resolved.provider,
        apiKey: resolved.apiKey,
        model: chosenModel,
        systemInstruction: parsed.data.system?.trim() || 'Jesteś zwięzłym asystentem inżynieryjnym.',
        messages: [{ role: 'user', text: parsed.data.prompt }],
        allowLoopback: stores.inference.allowLoopback,
        timeoutMs: stores.config.inferenceTimeoutMs,
      })
      const durationMs = Date.now() - started
      await latencyMonitor
        .recordSample({
          providerId: resolved.provider.id,
          providerName: resolved.provider.name,
          apiFormat: resolved.provider.apiFormat,
          model: chosenModel,
          durationMs,
          totalTokens: turn.usageTokens,
          promptTokens: turn.promptTokens,
          completionTokens: turn.completionTokens,
          status: 'ok',
          source: 'live_completion',
        })
        .catch(() => undefined)
      hub.publish('inference_updated', { action: 'completed', providerId: resolved.provider.id, model: chosenModel })
      sendRedactedJson(res, 200, {
        providerId: resolved.provider.id,
        providerName: resolved.provider.name,
        model: chosenModel,
        durationMs,
        usageTokens: turn.usageTokens,
        text: turn.text,
      })
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.get('/api/inference/latency-monitor', requireScope('traces:read'), async (req, res) => {
    try {
      const limitRaw = Number.parseInt(String(req.query.limit ?? '25'), 10)
      const limit = Number.isFinite(limitRaw) ? limitRaw : 25
      const report = await latencyMonitor.getMonitorReport(limit)
      sendRedactedJson(res, 200, report)
    } catch (error) {
      sendRedactedJson(res, 500, { error: describeError(error) })
    }
  })

  app.post('/api/inference/latency-monitor/probe', requireScope('admin'), requireOperatorRole, async (req, res) => {
    const schema = z.object({
      providerId: z.string().max(80).nullable().optional(),
      model: z.string().max(160).nullable().optional(),
    })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, { error: 'Nieprawidłowe parametry sondy latencji.' })
      return
    }
    try {
      const samples = await latencyMonitor.runEndpointProbe(parsed.data)
      const report = await latencyMonitor.getMonitorReport(25)
      hub.publish('inference_updated', { action: 'latency_probed', count: samples.length })
      sendRedactedJson(res, 200, { samples, report })
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.delete('/api/inference/providers/:id', requireScope('admin'), requireOperatorRole, async (req, res) => {
    try {
      const outcome = await stores.inference.remove(req.params.id!)
      hub.publish('inference_updated', { action: 'removed', providerId: outcome.id })
      sendRedactedJson(res, 200, outcome)
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  // --- Local Hybrid RAG Knowledge Base ---
  app.get('/api/rag', requireScope('memory:read'), async (_req, res) => {
    try {
      const state = await stores.rag.listCollections()
      sendRedactedJson(res, 200, state)
    } catch (error) {
      sendRedactedJson(res, 500, { error: describeError(error) })
    }
  })

  app.post('/api/rag/ingest', requireScope('admin'), requireOperatorRole, async (req, res) => {
    const schema = z.object({
      title: z.string().min(1).max(180),
      content: z.string().min(1).max(500_000),
      collection: z.string().max(48).optional(),
      sourcePath: z.string().max(300).nullable().optional(),
      tags: z.array(z.string().max(40)).max(12).optional(),
    })
    const parsed = schema.safeParse(req.body)
    if (!parsed.success) {
      sendRedactedJson(res, 400, { error: parsed.error.issues[0]?.message ?? 'Nieprawidłowe dane dokumentu RAG.' })
      return
    }
    try {
      const result = await stores.rag.ingestText(parsed.data)
      hub.publish('rag_updated', { action: 'ingested', docId: result.document.id, collection: result.document.collection })
      sendRedactedJson(res, result.replaced ? 200 : 201, result)
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.post('/api/rag/index-workspace', requireScope('admin'), requireOperatorRole, async (req, res) => {
    const schema = z.object({
      path: z.string().max(300).default('.'),
      collection: z.string().max(48).default('workspace'),
      maxFiles: z.number().int().min(1).max(200).default(80),
      extensions: z.array(z.string().max(16)).max(20).optional(),
    })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, { error: parsed.error.issues[0]?.message ?? 'Nieprawidłowe parametry indeksowania.' })
      return
    }
    try {
      const result = await stores.rag.indexWorkspace(parsed.data)
      hub.publish('rag_updated', { action: 'workspace_indexed', collection: result.collection, indexedFiles: result.indexedFiles })
      sendRedactedJson(res, 200, result)
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.post('/api/rag/search', requireScope('memory:read'), async (req, res) => {
    const schema = z.object({
      query: z.string().min(1).max(1000),
      collection: z.string().max(48).optional(),
      limit: z.number().int().min(1).max(30).default(10),
    })
    const parsed = schema.safeParse(req.body)
    if (!parsed.success) {
      sendRedactedJson(res, 400, { error: 'Podaj frazę wyszukiwania.' })
      return
    }
    try {
      const result = await stores.rag.search(parsed.data)
      sendRedactedJson(res, 200, result)
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.delete('/api/rag/documents/:id', requireScope('admin'), requireOperatorRole, async (req, res) => {
    const deleted = await stores.rag.deleteDocument(req.params.id!)
    if (deleted) hub.publish('rag_updated', { action: 'doc_deleted', docId: req.params.id! })
    sendRedactedJson(res, deleted ? 200 : 404, { deleted })
  })

  app.delete('/api/rag/collections/:name', requireScope('admin'), requireOperatorRole, async (req, res) => {
    try {
      const removedCount = await stores.rag.deleteCollection(req.params.name!)
      if (removedCount > 0) hub.publish('rag_updated', { action: 'collection_deleted', collection: req.params.name! })
      sendRedactedJson(res, 200, { removedCount })
    } catch (error) {
      if (!(error instanceof InvalidRagCollectionError)) throw error
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  // --- Multi-Step Workflows & Pipelines ---
  app.get('/api/workflows', requireScope('traces:read'), async (_req, res) => {
    const [workflows, runs] = await Promise.all([
      stores.workflows.list(),
      stores.workflows.listRuns(undefined, 40),
    ])
    sendRedactedJson(res, 200, { workflows, runs })
  })

  app.post('/api/workflows', requireScope('admin'), requireOperatorRole, async (req, res) => {
    const stepSchema = z.object({
      id: z.string().min(1).max(48),
      title: z.string().min(1).max(120),
      kind: z.enum(['mcp_tool', 'ai_prompt', 'agent_run']).default('mcp_tool'),
      toolName: z.string().max(120).nullable().optional(),
      toolArgs: z.record(z.string(), z.unknown()).optional(),
      prompt: z.string().max(16_000).nullable().optional(),
      systemPrompt: z.string().max(4000).nullable().optional(),
      providerId: z.string().max(80).nullable().optional(),
      model: z.string().max(160).nullable().optional(),
      allowedToolGroups: z.array(z.string().max(40)).max(25).optional(),
      skillSlug: z.string().max(80).nullable().optional(),
      maxSteps: z.number().int().min(1).max(30).optional(),
      waitForCompletion: z.boolean().optional(),
      continueOnError: z.boolean().optional(),
    })
    const schema = z.object({
      id: z.string().max(80).optional(),
      name: z.string().min(1).max(120),
      description: z.string().max(500).optional(),
      tags: z.array(z.string().max(40)).max(10).optional(),
      steps: z.array(stepSchema).min(1).max(15),
    })
    const parsed = schema.safeParse(req.body)
    if (!parsed.success) {
      sendRedactedJson(res, 400, { error: parsed.error.issues[0]?.message ?? 'Nieprawidłowa definicja workflow.' })
      return
    }
    try {
      const caller = (req as Request & { caller: AuthenticatedCaller }).caller
      const workflow = await stores.workflows.save({ ...parsed.data, author: caller.label })
      hub.publish('workflows_updated', { action: 'saved', workflowId: workflow.id })
      sendRedactedJson(res, 201, { workflow })
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.post('/api/workflows/:id/run', requireScope('admin'), requireOperatorRole, async (req, res) => {
    const wf = await stores.workflows.get(req.params.id!)
    if (!wf) {
      sendRedactedJson(res, 404, { error: 'Nie znaleziono workflow.' })
      return
    }
    const schema = z.object({
      inputs: z.record(z.string(), z.string()).optional(),
    })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, { error: 'Nieprawidłowe parametry wejściowe workflow.' })
      return
    }
    try {
      const caller = (req as Request & { caller: AuthenticatedCaller }).caller
      const invokeTool = async (
        toolName: string,
        toolArgs: Record<string, unknown>,
        meta: { sessionId: string; agent: string },
      ) => {
        const { server } = buildMcpServerInstance(stores, {
          sessionId: meta.sessionId,
          agent: meta.agent,
          enforcePolicyGates: false,
        })
        const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair()
        const client = await createMcpClient({ name: 'mcp-aio-workflow-runner', version: '0.6.0' })
        await server.connect(serverTransport)
        await client.connect(clientTransport)
        try {
          const callRes = await client.callTool({ name: toolName, arguments: toolArgs })
          const content = Array.isArray(callRes.content) ? callRes.content : []
          const text = content
            .filter((c): c is { type: 'text'; text: string } => c.type === 'text' && typeof c.text === 'string')
            .map((c) => c.text)
            .join('\n')
          return { isError: Boolean(callRes.isError), output: text }
        } finally {
          await client.close().catch(() => undefined)
          await server.close().catch(() => undefined)
        }
      }

      const run = await executeWorkflowDefinition({
        workflow: wf,
        inputs: parsed.data.inputs,
        triggeredBy: caller.label,
        workflows: stores.workflows,
        inference: stores.inference,
        timeoutMs: stores.config.inferenceTimeoutMs,
        invokeTool,
        onStepProgress: (snapshot) => {
          hub.publish('workflows_updated', {
            action: 'step_progress',
            workflowId: snapshot.workflowId,
            runId: snapshot.runId,
            stepIndex: snapshot.stepIndex,
            stepId: snapshot.stepId,
            status: snapshot.status,
          })
        },
        startAgentRun: startWorkflowAgentRun,
      })
      hub.publish('workflows_updated', { action: 'ran', workflowId: wf.id, runId: run.id, status: run.status })
      sendRedactedJson(res, 200, { run })
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.delete('/api/workflows/:id', requireScope('admin'), requireOperatorRole, async (req, res) => {
    const deleted = await stores.workflows.delete(req.params.id!)
    if (deleted) hub.publish('workflows_updated', { action: 'deleted', workflowId: req.params.id! })
    sendRedactedJson(res, deleted ? 200 : 404, { deleted })
  })

  // --- Prompt Template Studio & MCP Native Resources ---
  app.get('/api/prompts', requireScope('memory:read'), async (_req, res) => {
    try {
      const [prompts, memories, skills] = await Promise.all([
        stores.prompts.list(),
        stores.memory.list(),
        stores.skills.list(),
      ])
      const resources = [
        { uri: 'agentenv://manual', title: 'Environment manual', mimeType: 'text/markdown', group: 'core' },
        { uri: 'agentenv://rag/collections', title: 'Local RAG knowledge collections', mimeType: 'application/json', group: 'rag' },
        { uri: 'agentenv://workflows', title: 'Saved MCP/AI workflows', mimeType: 'application/json', group: 'workflows' },
        { uri: 'agentenv://providers', title: 'Configured AI inference providers', mimeType: 'application/json', group: 'inference' },
        ...prompts.map((p) => ({
          uri: `agentenv://prompts/${encodeURIComponent(p.slug)}`,
          title: `Prompt: ${p.title}`,
          mimeType: 'application/json',
          group: 'prompts',
        })),
        ...skills.slice(0, 20).map((s) => ({
          uri: `agentenv://skills/${encodeURIComponent(s.slug)}`,
          title: `Skill: ${s.name}`,
          mimeType: 'text/markdown',
          group: 'skills',
        })),
        ...memories.slice(0, 20).map((m) => ({
          uri: `agentenv://memory/${encodeURIComponent(m.key)}`,
          title: `Memory: ${m.key}`,
          mimeType: 'application/json',
          group: 'memory',
        })),
      ]
      sendRedactedJson(res, 200, { prompts, resources })
    } catch (error) {
      sendRedactedJson(res, 500, { error: describeError(error) })
    }
  })

  app.post('/api/prompts', requireScope('admin'), requireOperatorRole, async (req, res) => {
    const schema = z.object({
      slug: z.string().min(2).max(64),
      title: z.string().min(1).max(120),
      description: z.string().max(400).optional(),
      category: z.string().max(40).optional(),
      template: z.string().min(1).max(24_000),
      arguments: z
        .array(
          z.object({
            name: z.string().min(1).max(64),
            description: z.string().max(240).default(''),
            required: z.boolean().default(true),
            defaultValue: z.string().max(400).optional(),
          }),
        )
        .max(20)
        .optional(),
    })
    const parsed = schema.safeParse(req.body)
    if (!parsed.success) {
      sendRedactedJson(res, 400, { error: parsed.error.issues[0]?.message ?? 'Nieprawidłowy szablon promptu.' })
      return
    }
    try {
      const caller = (req as Request & { caller: AuthenticatedCaller }).caller
      const prompt = await stores.prompts.save({ ...parsed.data, author: caller.label })
      hub.publish('prompts_updated', { action: 'saved', slug: prompt.slug })
      sendRedactedJson(res, 201, { prompt })
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.post('/api/prompts/:slug/render', requireScope('memory:read'), async (req, res) => {
    const item = await stores.prompts.get(req.params.slug!)
    if (!item) {
      sendRedactedJson(res, 404, { error: 'Nie znaleziono szablonu promptu.' })
      return
    }
    const rawVars = req.body && typeof req.body === 'object' && req.body.arguments && typeof req.body.arguments === 'object'
      ? (req.body.arguments as Record<string, unknown>)
      : {}
    const cleanVars: Record<string, string> = {}
    for (const [k, v] of Object.entries(rawVars)) {
      cleanVars[k] = String(v ?? '')
    }
    const result = renderPromptTemplate(item, cleanVars)
    sendRedactedJson(res, 200, { slug: item.slug, title: item.title, ...result })
  })

  app.delete('/api/prompts/:slug', requireScope('admin'), requireOperatorRole, async (req, res) => {
    try {
      const deleted = await stores.prompts.delete(req.params.slug!)
      if (deleted) hub.publish('prompts_updated', { action: 'deleted', slug: req.params.slug! })
      sendRedactedJson(res, deleted ? 200 : 404, { deleted })
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  // --- Managed Background Processes ---
  app.get('/api/processes', requireScope('traces:read'), async (_req, res) => {
    sendRedactedJson(res, 200, { processes: stores.processes.list() })
  })

  app.post('/api/processes/start', requireScope('admin'), requireOperatorRole, async (req, res) => {
    const schema = z.object({
      name: z.string().max(80).optional(),
      command: z.string().min(1).max(4000),
      workdir: z.enum(['sandbox', 'workspace']).default('sandbox'),
      cwd: z.string().max(300).default('.'),
      env: z.record(z.string().max(80), z.string().max(2000)).optional(),
    })
    const parsed = schema.safeParse(req.body)
    if (!parsed.success) {
      sendRedactedJson(res, 400, { error: parsed.error.issues[0]?.message ?? 'Podaj poprawne polecenie procesu.' })
      return
    }
    try {
      const proc = await stores.processes.start(parsed.data)
      hub.publish('processes_updated', { action: 'started', processId: proc.id })
      sendRedactedJson(res, 201, { process: proc })
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.get('/api/processes/:id/logs', requireScope('traces:read'), async (req, res) => {
    try {
      const tailRaw = Number.parseInt(String(req.query.tail ?? '120'), 10)
      const tail = Number.isFinite(tailRaw) ? tailRaw : 120
      const result = stores.processes.logs(req.params.id!, tail)
      sendRedactedJson(res, 200, result)
    } catch (error) {
      sendRedactedJson(res, 404, { error: describeError(error) })
    }
  })

  app.post('/api/processes/:id/stop', requireScope('admin'), requireOperatorRole, async (req, res) => {
    try {
      const proc = await stores.processes.stop(req.params.id!)
      hub.publish('processes_updated', { action: 'stopped', processId: proc.id })
      sendRedactedJson(res, 200, { process: proc })
    } catch (error) {
      sendRedactedJson(res, 404, { error: describeError(error) })
    }
  })

  // --- Isolated Security Sandboxes ---
  app.get('/api/sandboxes', requireScope('traces:read'), async (req, res) => {
    try {
      const sandboxId = typeof req.query.sandboxId === 'string' ? req.query.sandboxId : undefined
      const limitRaw = Number.parseInt(String(req.query.limit ?? '50'), 10)
      const limit = Number.isFinite(limitRaw) ? limitRaw : 50
      const sandboxes = stores.sandboxes.list()
      const executions = stores.sandboxes.listExecutions(sandboxId, limit)
      sendRedactedJson(res, 200, {
        sandboxes,
        executions,
      })
    } catch (error) {
      sendRedactedJson(res, 500, { error: describeError(error) })
    }
  })

  app.post('/api/sandboxes', requireScope('admin'), requireOperatorRole, async (req, res) => {
    const schema = z.object({
      name: z.string().min(2).max(80),
      description: z.string().max(300).optional(),
      profile: z.enum(['strict', 'standard']).default('strict'),
      networkPolicy: z.enum(['isolated', 'loopback-only']).default('isolated'),
      scrubHostEnv: z.boolean().default(true),
      allowedBinaries: z.array(z.string().min(1).max(60)).max(40).optional(),
      customEnv: z.record(z.string().max(64), z.string().max(500)).optional(),
      maxTimeoutMs: z.number().int().min(500).max(120_000).default(15_000),
      maxMemoryMb: z.number().int().min(32).max(2048).default(256),
      maxOutputChars: z.number().int().min(1000).max(100_000).default(24_000),
    })
    const parsed = schema.safeParse(req.body)
    if (!parsed.success) {
      sendRedactedJson(res, 400, { error: parsed.error.issues[0]?.message ?? 'Nieprawidłowa konfiguracja sandboxa.' })
      return
    }
    try {
      const caller = (req as Request & { caller: AuthenticatedCaller }).caller
      const sandbox = await stores.sandboxes.create({
        ...parsed.data,
        createdBy: caller.label,
      })
      hub.publish('sandboxes_updated', { action: 'created', sandboxId: sandbox.id })
      sendRedactedJson(res, 201, { sandbox })
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.get('/api/sandboxes/:id', requireScope('traces:read'), async (req, res) => {
    try {
      const sandbox = stores.sandboxes.get(req.params.id!)
      if (!sandbox) {
        sendRedactedJson(res, 404, { error: 'Nie znaleziono sandboxa.' })
        return
      }
      const files = await stores.sandboxes.listFiles(sandbox.id)
      const executions = stores.sandboxes.listExecutions(sandbox.id, 60)
      sendRedactedJson(res, 200, {
        sandbox,
        files,
        executions,
      })
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.post('/api/sandboxes/:id/run', requireScope('admin'), requireOperatorRole, async (req, res) => {
    const schema = z.object({
      mode: z.enum(['program-args', 'js-vm', 'guarded-shell']).default('program-args'),
      program: z.string().max(80).optional(),
      args: z.array(z.string().max(2000)).max(64).optional(),
      command: z.string().max(4000).optional(),
      code: z.string().max(20_000).optional(),
      contextData: z.record(z.string(), z.unknown()).optional(),
      cwd: z.string().max(200).optional().default('.'),
      stdin: z.string().max(20_000).optional(),
      timeoutMs: z.number().int().min(50).max(120_000).optional(),
    })
    const parsed = schema.safeParse(req.body)
    if (!parsed.success) {
      sendRedactedJson(res, 400, { error: parsed.error.issues[0]?.message ?? 'Nieprawidłowe parametry uruchomienia w sandboxie.' })
      return
    }
    try {
      const caller = (req as Request & { caller: AuthenticatedCaller }).caller
      const execution = await stores.sandboxes.execute(req.params.id!, {
        ...parsed.data,
        actor: caller.label,
      })
      const files = await stores.sandboxes.listFiles(req.params.id!).catch(() => [])
      hub.publish('sandboxes_updated', {
        action: 'executed',
        sandboxId: req.params.id!,
        executionId: execution.id,
        status: execution.status,
      })
      sendRedactedJson(res, 200, { execution, files })
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.post('/api/sandboxes/:id/files', requireScope('admin'), requireOperatorRole, async (req, res) => {
    const schema = z.object({
      path: z.string().min(1).max(240),
      content: z.string().max(500_000),
    })
    const parsed = schema.safeParse(req.body)
    if (!parsed.success) {
      sendRedactedJson(res, 400, { error: parsed.error.issues[0]?.message ?? 'Podaj ścieżkę i zawartość pliku.' })
      return
    }
    try {
      const file = await stores.sandboxes.writeFileInSandbox(req.params.id!, parsed.data.path, parsed.data.content)
      const files = await stores.sandboxes.listFiles(req.params.id!)
      hub.publish('sandboxes_updated', { action: 'file_written', sandboxId: req.params.id!, path: file.path })
      sendRedactedJson(res, 201, { file, files })
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.get('/api/sandboxes/:id/files/read', requireScope('traces:read'), async (req, res) => {
    const relPath = typeof req.query.path === 'string' ? req.query.path : ''
    if (!relPath) {
      sendRedactedJson(res, 400, { error: 'Podaj parametr ścieżki "?path=...".' })
      return
    }
    try {
      const file = await stores.sandboxes.readFileInSandbox(req.params.id!, relPath)
      sendRedactedJson(res, 200, { file })
    } catch (error) {
      sendRedactedJson(res, 404, { error: describeError(error) })
    }
  })

  app.post('/api/sandboxes/:id/reset', requireScope('admin'), requireOperatorRole, async (req, res) => {
    try {
      const sandbox = await stores.sandboxes.resetSandbox(req.params.id!)
      const files = await stores.sandboxes.listFiles(sandbox.id)
      hub.publish('sandboxes_updated', { action: 'reset', sandboxId: sandbox.id })
      sendRedactedJson(res, 200, { sandbox, files })
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.delete('/api/sandboxes/:id', requireScope('admin'), requireOperatorRole, async (req, res) => {
    try {
      if (req.params.id === 'sbx-default-strict') {
        const sandbox = await stores.sandboxes.resetSandbox(req.params.id)
        hub.publish('sandboxes_updated', { action: 'reset', sandboxId: sandbox.id })
        sendRedactedJson(res, 200, { destroyed: false, resetDefault: true, sandbox })
        return
      }
      const destroyed = await stores.sandboxes.destroySandbox(req.params.id!)
      if (destroyed) {
        hub.publish('sandboxes_updated', { action: 'destroyed', sandboxId: req.params.id! })
      }
      sendRedactedJson(res, destroyed ? 200 : 404, { destroyed })
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  // --- Training Sessions & Skill Evolution Checkpoints ---
  app.get('/api/training/sessions', requireScope('traces:read'), async (req, res) => {
    try {
      const skillSlug = typeof req.query.skill === 'string' && req.query.skill.trim() ? req.query.skill.trim() : undefined
      const overview = await trainingSessions.buildOverview(skillSlug)
      sendRedactedJson(res, 200, overview)
    } catch (error) {
      sendRedactedJson(res, 500, { error: describeError(error) })
    }
  })

  app.get('/api/training/checkpoints/:id/diff', requireScope('traces:read'), async (req, res) => {
    try {
      const detail = await trainingSessions.getCheckpointSkillDiff(req.params.id!)
      if (!detail) {
        sendRedactedJson(res, 404, { error: 'Nie znaleziono punktu kontrolnego ewolucji skilla.' })
        return
      }
      sendRedactedJson(res, 200, detail)
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.post('/api/training/checkpoints', requireScope('admin'), requireOperatorRole, async (req, res) => {
    const paramConfigSchema = z.object({
      skillSlug: z.string().min(1).max(100),
      skillVersion: z.string().min(1).max(32).default('v1'),
      providerId: z.string().min(1).max(60).default('gemini'),
      model: z.string().min(1).max(120).default('gemini-4-hydrogen'),
      maxSteps: z.number().int().min(1).max(25).default(6),
      maxTokenBudget: z.number().int().min(500).max(200_000).default(8000),
      maxDurationMs: z.number().int().min(5000).max(300_000).default(45_000),
      allowedToolGroups: z.array(z.string().min(1).max(40)).min(1).max(26),
    })

    const schema = z.object({
      skillSlug: z.string().min(1).max(100),
      title: z.string().min(2).max(200),
      sessionId: z.string().max(80).optional(),
      failureCategory: z
        .enum([
          'budget_steps_exceeded',
          'budget_tokens_exceeded',
          'timeout_exceeded',
          'missing_tool_group',
          'tool_argument_error',
          'hallucinated_path',
          'policy_rejection',
        ])
        .default('budget_steps_exceeded'),
      failedRunId: z.string().max(80).nullable().optional(),
      failedRunStatus: z.enum(['failed', 'timed_out', 'cancelled']).default('failed'),
      failureSymptom: z.string().min(2).max(1000),
      rootCauseAnalysis: z.string().min(2).max(1000),
      recoveryRunId: z.string().max(80).nullable().optional(),
      recoveryRunStatus: z.enum(['succeeded', 'running', 'queued', 'pending_verification']).default('succeeded'),
      fromSkillVersion: z.string().max(32).optional(),
      toSkillVersion: z.string().max(32).optional(),
      beforeParams: paramConfigSchema,
      afterParams: paramConfigSchema,
      metricsBefore: z
        .object({
          successRatePct: z.number().min(0).max(100),
          avgTokensUsed: z.number().min(0),
          avgDurationMs: z.number().min(0),
          toolErrorsCount: z.number().int().min(0),
        })
        .optional(),
      metricsAfter: z
        .object({
          successRatePct: z.number().min(0).max(100),
          avgTokensUsed: z.number().min(0),
          avgDurationMs: z.number().min(0),
          toolErrorsCount: z.number().int().min(0),
        })
        .optional(),
      reflectionId: z.string().max(80).nullable().optional(),
      snapshotId: z.string().max(80).nullable().optional(),
    })

    const parsed = schema.safeParse(req.body)
    if (!parsed.success) {
      sendRedactedJson(res, 400, { error: parsed.error.issues[0]?.message ?? 'Nieprawidłowe dane punktu ewolucji skilla.' })
      return
    }

    try {
      const caller = (req as Request & { caller: AuthenticatedCaller }).caller
      const checkpoint = await trainingSessions.recordCheckpoint({
        ...parsed.data,
        author: caller.label,
      })
      hub.publish('training_updated', { action: 'checkpoint_recorded', checkpointId: checkpoint.id })
      sendRedactedJson(res, 201, { checkpoint })
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  // --- Team Skill Matrix, Knowledge Gaps & Auto-Assign Training ---
  app.get('/api/skill-matrix', requireScope('traces:read'), requireAdminScope, async (_req, res) => {
    try {
      const report = await stores.teamSkillMatrix.evaluateMatrix({
        evals: stores.evals,
        skills: stores.skills,
        orchestrator: stores.orchestrator,
        runs: stores.runs,
        goals: stores.goals,
      })
      sendRedactedJson(res, 200, report)
    } catch (error) {
      sendRedactedJson(res, 500, { error: describeError(error) })
    }
  })

  app.post('/api/skill-matrix/requirements', requireScope('admin'), requireOperatorRole, async (req, res) => {
    const schema = z.object({
      projectTitle: z.string().trim().min(2).max(160),
      requirementTitle: z.string().trim().min(2).max(240),
      priority: z.enum(['critical', 'high', 'normal', 'low']).optional().default('high'),
      requiredSkillSlug: z.string().trim().min(2).max(120),
      requiredSkillName: z.string().trim().min(2).max(160).optional(),
      requiredToolGroups: z.array(z.string().trim().min(1).max(40)).max(12).optional(),
      minProficiencyScore: z.number().int().min(50).max(100).optional().default(85),
      targetAgentId: z.string().trim().max(80).nullable().optional(),
    })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, { error: parsed.error.issues[0]?.message ?? 'Nieprawidłowe dane wymagania projektowego.' })
      return
    }
    try {
      const requirement = await stores.teamSkillMatrix.addRequirement(parsed.data)
      const report = await stores.teamSkillMatrix.evaluateMatrix({
        evals: stores.evals,
        skills: stores.skills,
        orchestrator: stores.orchestrator,
        runs: stores.runs,
        goals: stores.goals,
      })
      sendRedactedJson(res, 201, { requirement, report })
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.post('/api/skill-matrix/auto-assign-training', requireScope('admin'), requireOperatorRole, async (req, res) => {
    const schema = z.object({
      agentId: z.string().trim().min(2).max(80),
      skillSlug: z.string().trim().min(2).max(120),
      requirementId: z.string().trim().max(80).nullable().optional(),
      targetProficiencyScore: z.number().int().min(70).max(100).optional(),
    })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, { error: parsed.error.issues[0]?.message ?? 'Nieprawidłowe parametry Auto-Assign Training.' })
      return
    }
    try {
      const caller = (req as Request & { caller: AuthenticatedCaller }).caller
      const outcome = await stores.teamSkillMatrix.autoAssignTraining(
        {
          ...parsed.data,
          author: caller.label,
        },
        {
          skills: stores.skills,
        },
      )
      const report = await stores.teamSkillMatrix.evaluateMatrix({
        evals: stores.evals,
        skills: stores.skills,
        orchestrator: stores.orchestrator,
        runs: stores.runs,
        goals: stores.goals,
      })
      hub.publish('training_updated', {
        action: 'auto_assigned_training',
        agentId: outcome.training.agentId,
        skillSlug: outcome.training.skillSlug,
        checkpointId: outcome.training.trainingCheckpointId,
      })
      sendRedactedJson(res, 201, {
        training: outcome.training,
        agent: outcome.agent,
        report,
      })
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  // --- 5 MCP Agent Value Pillars (MCP Value Booster: Tool Quality, Error Recovery, Tx Rollback, Compactor, Batch Pipelines) ---
  app.get('/api/mcp-booster', requireScope('traces:read'), async (_req, res) => {
    try {
      const report = await stores.mcpValueBooster.buildReport()
      sendRedactedJson(res, 200, report)
    } catch (error) {
      sendRedactedJson(res, 500, { error: describeError(error) })
    }
  })

  app.post('/api/mcp-booster/heal-docstring', requireScope('admin'), requireOperatorRole, async (req, res) => {
    const schema = z.object({
      toolName: z.string().trim().min(1).max(80),
      group: z.string().trim().max(40).optional(),
      originalDescription: z.string().trim().max(800).optional(),
      whenToUse: z.string().trim().max(400).optional(),
      parameterRules: z.string().trim().max(400).optional(),
      recoveryHint: z.string().trim().max(400).optional(),
    })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, { error: parsed.error.issues[0]?.message ?? 'Nieprawidłowe parametry narzędzia MCP.' })
      return
    }
    try {
      const caller = (req as Request & { caller: AuthenticatedCaller }).caller
      const healed = await stores.mcpValueBooster.healToolDocstring(
        {
          ...parsed.data,
          author: caller.label,
        },
        {
          optimizationJournal: stores.optimizationJournal,
        },
      )
      const report = await stores.mcpValueBooster.buildReport()
      sendRedactedJson(res, 201, { healed, report })
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.post('/api/mcp-booster/diagnose-error', requireScope('traces:read'), async (req, res) => {
    const schema = z.object({
      toolName: z.string().trim().min(1).max(80),
      errorMessage: z.string().trim().min(2).max(2000),
      failedArgs: z.record(z.string(), z.unknown()).optional().default({}),
    })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, { error: parsed.error.issues[0]?.message ?? 'Nieprawidłowe dane błędu narzędzia.' })
      return
    }
    try {
      const diagnosis = await stores.mcpValueBooster.diagnoseToolError(parsed.data)
      const report = await stores.mcpValueBooster.buildReport()
      sendRedactedJson(res, 201, { diagnosis, report })
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.post('/api/mcp-booster/transactions/begin', requireScope('admin'), requireOperatorRole, async (req, res) => {
    const schema = z.object({
      label: z.string().trim().min(2).max(160),
      paths: z.array(z.string().trim().min(1).max(240)).min(1).max(25),
      sessionId: z.string().trim().max(80).optional(),
    })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, { error: parsed.error.issues[0]?.message ?? 'Podaj etykietę i ścieżki plików transakcji.' })
      return
    }
    try {
      const caller = (req as Request & { caller: AuthenticatedCaller }).caller
      const transaction = await stores.mcpValueBooster.beginWorkspaceTransaction(
        {
          label: parsed.data.label,
          paths: parsed.data.paths,
          agent: caller.label,
          sessionId: parsed.data.sessionId ?? 'tx-workbench',
        },
        stores.config.workspaceDir,
      )
      const report = await stores.mcpValueBooster.buildReport()
      sendRedactedJson(res, 201, { transaction, report })
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.post('/api/mcp-booster/transactions/:id/commit', requireScope('admin'), requireOperatorRole, async (req, res) => {
    try {
      const transaction = await stores.mcpValueBooster.commitWorkspaceTransaction(
        req.params.id!,
        stores.config.workspaceDir,
      )
      const report = await stores.mcpValueBooster.buildReport()
      sendRedactedJson(res, 200, { transaction, report })
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.post('/api/mcp-booster/transactions/:id/rollback', requireScope('admin'), requireOperatorRole, async (req, res) => {
    try {
      const outcome = await stores.mcpValueBooster.rollbackWorkspaceTransaction(
        req.params.id!,
        stores.config.workspaceDir,
      )
      const report = await stores.mcpValueBooster.buildReport()
      sendRedactedJson(res, 200, { ...outcome, report })
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.post('/api/mcp-booster/compact-session', requireScope('traces:read'), async (req, res) => {
    const schema = z.object({
      sessionId: z.string().trim().max(80).optional(),
      focusTopic: z.string().trim().max(160).optional(),
    })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, { error: 'Nieprawidłowe parametry kompresji sesji.' })
      return
    }
    try {
      const packet = await stores.mcpValueBooster.compactSessionContext(parsed.data, {
        traces: stores.traces,
        memory: stores.memory,
        goals: stores.goals,
        artifacts: stores.artifacts,
      })
      const report = await stores.mcpValueBooster.buildReport()
      sendRedactedJson(res, 201, { packet, report })
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.post('/api/mcp-booster/batch-pipeline', requireScope('admin'), requireOperatorRole, async (req, res) => {
    const schema = z.object({
      title: z.string().trim().min(2).max(160),
      sessionId: z.string().trim().max(80).optional(),
      stopOnError: z.boolean().optional().default(true),
      steps: z
        .array(
          z.object({
            toolName: z.string().trim().min(1).max(80),
            args: z.record(z.string(), z.unknown()).optional().default({}),
            maxChars: z.number().int().min(100).max(8000).optional().default(1200),
          }),
        )
        .min(1)
        .max(10),
    })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, { error: parsed.error.issues[0]?.message ?? 'Nieprawidłowa definicja potoku wielonarzędziowego.' })
      return
    }
    try {
      const caller = (req as Request & { caller: AuthenticatedCaller }).caller
      const sessionId = parsed.data.sessionId || `pipe_${Date.now().toString(36)}`
      const stepOutputs: Array<{
        stepIndex: number
        toolName: string
        status: 'ok' | 'error'
        durationMs: number
        distilledOutput: string
        truncated: boolean
      }> = []

      const tStart = Date.now()
      let pipeClient: Client | null = null
      let closePipeServer: (() => Promise<void>) | null = null
      try {
        const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair()
        const { server } = buildMcpServerInstance(stores, {
          sessionId,
          agent: caller.label,
          enforcePolicyGates: false,
        })
        await server.connect(serverTransport)
        closePipeServer = () => server.close()
        pipeClient = await createMcpClient({ name: 'mcp-batch-pipeline', version: '0.2.0' })
        await pipeClient.connect(clientTransport)

        for (let i = 0; i < parsed.data.steps.length; i += 1) {
          const step = parsed.data.steps[i]!
          const stepStart = Date.now()
          const result = await pipeClient.callTool({
            name: step.toolName,
            arguments: step.args ?? {},
          })
          const durationMs = Math.max(1, Date.now() - stepStart)
          const contentArr = Array.isArray(result.content) ? result.content : []
          const rawOut = contentArr
            .map((c) => (typeof c === 'object' && c && 'text' in c ? String((c as { text: unknown }).text) : ''))
            .filter(Boolean)
            .join('\n')
          const isError = Boolean(result.isError)
          const truncated = rawOut.length > step.maxChars
          const distilledOutput = truncated
            ? `${rawOut.slice(0, step.maxChars)}\n… [skrócono do ${step.maxChars} zn.]`
            : rawOut

          stepOutputs.push({
            stepIndex: i + 1,
            toolName: step.toolName,
            status: isError ? 'error' : 'ok',
            durationMs,
            distilledOutput,
            truncated,
          })

          if (isError && parsed.data.stopOnError) {
            break
          }
        }
      } finally {
        await pipeClient?.close().catch(() => undefined)
        await closePipeServer?.().catch(() => undefined)
      }

      const pipeline = await stores.mcpValueBooster.recordBatchPipelineExecution({
        title: parsed.data.title,
        sessionId,
        totalDurationMs: Math.max(1, Date.now() - tStart),
        stepOutputs,
      })
      const report = await stores.mcpValueBooster.buildReport()
      sendRedactedJson(res, 201, { pipeline, report })
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.post('/api/mcp-booster/injection-firewall', requireScope('traces:read'), async (req, res) => {
    const schema = z.object({
      sourceTool: z.string().trim().min(1).max(80),
      payload: z.string().min(1).max(30_000),
    })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, { error: parsed.error.issues[0]?.message ?? 'Podaj narzędzie źródłowe i ładunek do skanowania.' })
      return
    }
    try {
      const scan = await stores.mcpValueBooster.scanUntrustedPayloadForInjection(parsed.data)
      const report = await stores.mcpValueBooster.buildReport()
      sendRedactedJson(res, 201, { scan, report })
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.post('/api/mcp-booster/blast-radius', requireScope('traces:read'), async (req, res) => {
    const schema = z.object({
      targetPaths: z.array(z.string().trim().min(1).max(240)).min(1).max(25),
    })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, { error: parsed.error.issues[0]?.message ?? 'Podaj co najmniej jedną ścieżkę pliku do analizy promienia rażenia.' })
      return
    }
    try {
      const analysis = await stores.mcpValueBooster.analyzeBlastRadius(parsed.data, {
        workspaceDir: stores.config.workspaceDir,
        orchestrator: stores.orchestrator,
      })
      const report = await stores.mcpValueBooster.buildReport()
      sendRedactedJson(res, 201, { analysis, report })
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.post('/api/mcp-booster/semantic-route', requireScope('traces:read'), async (req, res) => {
    const schema = z.object({
      taskPrompt: z.string().trim().min(3).max(2000),
      requestedGroups: z.array(z.string().trim().max(40)).max(20).optional(),
      hasUntrustedInput: z.boolean().optional(),
    })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, { error: parsed.error.issues[0]?.message ?? 'Podaj opis zadania do routingu semantycznego.' })
      return
    }
    try {
      const decision = await stores.mcpValueBooster.routeTaskSemantically(parsed.data)
      const report = await stores.mcpValueBooster.buildReport()
      sendRedactedJson(res, 201, { decision, report })
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.post('/api/mcp-booster/watchdog-scan', requireScope('admin'), requireOperatorRole, async (req, res) => {
    const schema = z.object({
      autoHeal: z.boolean().optional().default(true),
    })
    const parsed = schema.safeParse(req.body ?? {})
    try {
      const scan = await stores.mcpValueBooster.scanDeadlockAndStallWatchdog(
        { orchestrator: stores.orchestrator },
        { autoHeal: parsed.success ? parsed.data.autoHeal : true },
      )
      const report = await stores.mcpValueBooster.buildReport()
      sendRedactedJson(res, 201, { scan, report })
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.post('/api/mcp-booster/verify-contracts', requireScope('traces:read'), async (_req, res) => {
    try {
      const check = await stores.mcpValueBooster.verifyLiveContractsAndDrift({
        workspaceDir: stores.config.workspaceDir,
        orchestrator: stores.orchestrator,
        bridge: stores.bridge,
        goals: stores.goals,
      })
      const report = await stores.mcpValueBooster.buildReport()
      sendRedactedJson(res, 201, { check, report })
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  // --- Dojo Replay (Timeline Branch Forking & Simulation) ---
  app.get('/api/timeline/replays', requireScope('traces:read'), requireOperatorRole, async (req, res) => {
    try {
      const sessionId =
        typeof req.query.sessionId === 'string' && req.query.sessionId.trim() ? req.query.sessionId.trim() : undefined
      const forks = await dojoReplayStore.listForks(sessionId)
      sendRedactedJson(res, 200, { forks })
    } catch (error) {
      sendRedactedJson(res, 500, { error: describeError(error) })
    }
  })

  app.get('/api/timeline/sessions/:id/replays', requireScope('traces:read'), requireOperatorRole, async (req, res) => {
    try {
      const detail = await buildAgentTimelineDetail(stores, req.params.id!)
      const targetSessionId = detail?.sessionId ?? req.params.id!
      const forks = await dojoReplayStore.listForks(targetSessionId)
      sendRedactedJson(res, 200, { sessionId: targetSessionId, forks })
    } catch (error) {
      sendRedactedJson(res, 500, { error: describeError(error) })
    }
  })

  app.post('/api/timeline/sessions/:id/replay', requireScope('admin'), requireOperatorRole, async (req, res) => {
    const schema = z.object({
      forkFrameIndex: z.number().int().min(0).max(500),
      branchTitle: z.string().max(180).optional(),
      modifiedPrompt: z.string().max(15_000).optional(),
      injectedContext: z.string().max(5000).optional(),
      overrideToolArgs: z.string().max(5000).optional(),
      skillSlug: z.string().max(120).nullable().optional(),
      skillVersion: z.string().max(32).nullable().optional(),
      allowedToolGroups: z.array(z.string().max(40)).max(30).optional(),
      maxSteps: z.number().int().min(1).max(30).optional(),
      maxTokenBudget: z.number().int().min(1000).max(250_000).optional(),
      autoOptimizePrompt: z.boolean().optional().default(true),
    })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, {
        error: parsed.error.issues[0]?.message ?? 'Nieprawidłowe parametry symulacji Dojo Replay.',
      })
      return
    }
    try {
      const caller = (req as Request & { caller: AuthenticatedCaller }).caller
      const fork = await dojoReplayStore.forkAndSimulate(
        stores,
        req.params.id!,
        {
          ...parsed.data,
          author: caller.label,
        },
        tracePromptOptimizer,
      )
      hub.publish('replay_updated', {
        forkId: fork.id,
        parentSessionId: fork.parentSessionId,
        replaySessionId: fork.replaySessionId,
      })
      sendRedactedJson(res, 201, { fork })
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  // --- Multi-Agent Memory Fusion & Knowledge Cross-Pollination (D3.js) ---
  app.get('/api/memory-fusion/graph', requireScope('memory:read'), async (_req, res) => {
    try {
      const overview = await memoryFusionStore.buildOverview(stores)
      sendRedactedJson(res, 200, overview)
    } catch (error) {
      sendRedactedJson(res, 500, { error: describeError(error) })
    }
  })

  app.post('/api/memory-fusion/cross-pollinate', requireScope('admin'), requireOperatorRole, async (req, res) => {
    const schema = z.object({
      sourceKey: z.string().trim().min(2).max(200),
      targetNamespace: z.string().trim().min(2).max(80),
      fusionMode: z.enum(['clone_and_link', 'synthesize_rule', 'move']).optional().default('clone_and_link'),
      customNote: z.string().max(600).optional(),
      additionalTags: z.array(z.string().max(40)).max(12).optional(),
    })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, {
        error: parsed.error.issues[0]?.message ?? 'Nieprawidłowe parametry zapylenia wiedzy (Cross-Pollination).',
      })
      return
    }
    try {
      const caller = (req as Request & { caller: AuthenticatedCaller }).caller
      const result = await memoryFusionStore.crossPollinate(stores, {
        ...parsed.data,
        author: caller.label,
      })
      hub.publish('memory_fusion_updated', {
        eventId: result.event.id,
        sourceKey: result.event.sourceKey,
        targetKey: result.targetMemoryKey,
        targetNamespace: result.event.targetNamespace,
      })
      sendRedactedJson(res, 201, result)
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.post('/api/memory-fusion/auto-fuse', requireScope('admin'), requireOperatorRole, async (req, res) => {
    try {
      const caller = (req as Request & { caller: AuthenticatedCaller }).caller
      const result = await memoryFusionStore.autoFuseHighValueMemories(stores, caller.label)
      hub.publish('memory_fusion_updated', {
        autoFusedCount: result.fusedCount,
      })
      sendRedactedJson(res, 200, result)
    } catch (error) {
      sendRedactedJson(res, 500, { error: describeError(error) })
    }
  })

  // --- Trace-Driven Prompt & Execution Auto-Optimizer ---
  app.get('/api/traces/prompt-optimizer', requireScope('traces:read'), requireOperatorRole, async (_req, res) => {
    try {
      const report = await tracePromptOptimizer.buildReport(stores)
      sendRedactedJson(res, 200, report)
    } catch (error) {
      sendRedactedJson(res, 500, { error: describeError(error) })
    }
  })

  app.post('/api/traces/prompt-optimizer/optimize', requireScope('traces:read'), requireOperatorRole, async (req, res) => {
    const schema = z.object({
      prompt: z.string().trim().min(4, 'Wpisz treść promptu do optymalizacji (min. 4 znaki).').max(15_000),
      skillSlug: z.string().max(120).nullable().optional(),
      skillVersion: z.string().max(40).nullable().optional(),
      autoSelectSkill: z.boolean().optional(),
      allowedToolGroups: z.array(z.string().max(40)).max(30).optional(),
      maxSteps: z.number().int().min(1).max(30).optional(),
      directiveIds: z.array(z.string().max(80)).max(15).optional(),
      includeMemoryHints: z.boolean().optional().default(true),
      saveAsTemplateSlug: z.string().max(80).nullable().optional(),
    })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, {
        error: parsed.error.issues[0]?.message ?? 'Nieprawidłowe dane wejściowe optymalizatora promptów.',
      })
      return
    }
    try {
      const caller = (req as Request & { caller: AuthenticatedCaller }).caller
      const result = await tracePromptOptimizer.optimizeFuturePrompt(stores, {
        ...parsed.data,
        author: caller.label,
      })
      hub.publish('prompt_optimizer_updated', {
        optimizationId: result.optimization.id,
        tokenSavingsPct: result.optimization.tokenSavingsPct,
      })
      sendRedactedJson(res, 200, result)
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  // --- Multi-Agent Project Orchestrator & Exclusive Write-Lease Control Plane ---
  app.get('/api/orchestrator/projects', requireScope('traces:read'), requireOperatorRole, async (_req, res) => {
    try {
      const projects = await stores.orchestrator.listProjects()
      sendRedactedJson(res, 200, { projects })
    } catch (error) {
      sendRedactedJson(res, 500, { error: describeError(error) })
    }
  })

  app.post('/api/orchestrator/projects', requireScope('admin'), requireOperatorRole, async (req, res) => {
    const workstreamInputSchema = z.object({
      agentId: z.string().trim().min(1).max(80),
      agentName: z.string().trim().min(1).max(120),
      role: z.string().trim().min(1).max(160),
      goal: z.string().trim().min(1).max(2000),
      priority: z.enum(['critical', 'high', 'normal', 'low']).optional(),
      isCollaborativeWorkflow: z.boolean().optional(),
      ownedPaths: z.array(z.string().max(260)).max(32).optional(),
      readOnlyPaths: z.array(z.string().max(260)).max(32).optional(),
      dependsOnWorkstreams: z.array(z.string().max(80)).max(16).optional(),
      skillSlug: z.string().max(120).nullable().optional(),
      allowedToolGroups: z.array(z.string().max(40)).max(32).optional(),
    })
    const budgetInputSchema = z
      .object({
        maxTokenBudget: z.number().int().min(1000).max(2_000_000).optional(),
        maxMemoryBytes: z.number().int().min(1024).max(50 * 1024 * 1024).optional(),
        maxMemoryEntries: z.number().int().min(5).max(5000).optional(),
        reservePctForCollaborative: z.number().int().min(5).max(80).optional(),
        autoThrottleNonCritical: z.boolean().optional(),
        throttleMode: z.enum(['lower_priority_first', 'pause_immediately']).optional(),
      })
      .optional()
    const schema = z.object({
      name: z.string().trim().min(2).max(160),
      goal: z.string().trim().min(4).max(3000),
      repoRoot: z.string().max(260).optional(),
      status: z.enum(['planning', 'active', 'paused', 'completed']).optional(),
      autoEnforceLeases: z.boolean().optional(),
      requirePeerReviewSignOff: z.boolean().optional(),
      resourceBudget: budgetInputSchema,
      workstreams: z.array(workstreamInputSchema).max(16).optional(),
    })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, { error: parsed.error.issues[0]?.message ?? 'Nieprawidłowe dane projektu orkiestracji.' })
      return
    }
    try {
      const caller = (req as Request & { caller: AuthenticatedCaller }).caller
      const project = await stores.orchestrator.createProject({
        ...parsed.data,
        createdBy: caller.label,
      })
      hub.publish('orchestrator_updated', { action: 'project_created', projectId: project.id })
      sendRedactedJson(res, 201, { project })
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.patch('/api/orchestrator/projects/:id', requireScope('admin'), requireOperatorRole, async (req, res) => {
    const schema = z.object({
      name: z.string().trim().min(2).max(160).optional(),
      goal: z.string().trim().min(4).max(3000).optional(),
      status: z.enum(['planning', 'active', 'paused', 'completed']).optional(),
      autoEnforceLeases: z.boolean().optional(),
      requirePeerReviewSignOff: z.boolean().optional(),
    })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, { error: parsed.error.issues[0]?.message ?? 'Nieprawidłowe parametry projektu.' })
      return
    }
    try {
      const project = await stores.orchestrator.updateProject(req.params.id!, parsed.data)
      if (!project) {
        sendRedactedJson(res, 404, { error: `Nie znaleziono projektu ${req.params.id}.` })
        return
      }
      hub.publish('orchestrator_updated', { action: 'project_updated', projectId: project.id })
      sendRedactedJson(res, 200, { project })
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.delete('/api/orchestrator/projects/:id', requireScope('admin'), requireOperatorRole, async (req, res) => {
    try {
      const removed = await stores.orchestrator.deleteProject(req.params.id!)
      if (!removed) {
        sendRedactedJson(res, 404, { error: `Nie znaleziono projektu ${req.params.id}.` })
        return
      }
      hub.publish('orchestrator_updated', { action: 'project_deleted', projectId: req.params.id! })
      sendRedactedJson(res, 200, { ok: true })
    } catch (error) {
      sendRedactedJson(res, 500, { error: describeError(error) })
    }
  })

  app.post('/api/orchestrator/projects/:id/workstreams', requireScope('admin'), requireOperatorRole, async (req, res) => {
    const schema = z.object({
      workstreamId: z.string().max(80).optional(),
      agentId: z.string().trim().min(1).max(80),
      agentName: z.string().trim().max(120).optional(),
      role: z.string().trim().max(160).optional(),
      goal: z.string().trim().max(2000).optional(),
      status: z.enum(['idle', 'running', 'awaiting_handoff', 'paused', 'blocked', 'done']).optional(),
      priority: z.enum(['critical', 'high', 'normal', 'low']).optional(),
      isCollaborativeWorkflow: z.boolean().optional(),
      governorAction: z.enum(['none', 'throttled_low_priority', 'paused_by_governor']).optional(),
      governorNote: z.string().max(500).nullable().optional(),
      ownedPaths: z.array(z.string().max(260)).max(32).optional(),
      readOnlyPaths: z.array(z.string().max(260)).max(32).optional(),
      dependsOnWorkstreams: z.array(z.string().max(80)).max(16).optional(),
      skillSlug: z.string().max(120).nullable().optional(),
      allowedToolGroups: z.array(z.string().max(40)).max(32).optional(),
      progressNote: z.string().max(1200).optional(),
    })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, { error: parsed.error.issues[0]?.message ?? 'Nieprawidłowe parametry workstreamu.' })
      return
    }
    try {
      const project = await stores.orchestrator.upsertWorkstream(req.params.id!, parsed.data)
      if (!project) {
        sendRedactedJson(res, 404, { error: `Nie znaleziono projektu ${req.params.id}.` })
        return
      }
      hub.publish('orchestrator_updated', { action: 'workstream_upserted', projectId: project.id })
      sendRedactedJson(res, 200, { project })
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.delete('/api/orchestrator/projects/:id/workstreams/:wsId', requireScope('admin'), requireOperatorRole, async (req, res) => {
    try {
      const project = await stores.orchestrator.removeWorkstream(req.params.id!, req.params.wsId!)
      if (!project) {
        sendRedactedJson(res, 404, { error: `Nie znaleziono projektu ${req.params.id}.` })
        return
      }
      hub.publish('orchestrator_updated', { action: 'workstream_removed', projectId: project.id })
      sendRedactedJson(res, 200, { project })
    } catch (error) {
      sendRedactedJson(res, 500, { error: describeError(error) })
    }
  })

  app.post('/api/orchestrator/projects/:id/auto-partition', requireScope('admin'), requireOperatorRole, async (req, res) => {
    try {
      const out = await stores.orchestrator.autoPartitionPaths(req.params.id!)
      if (!out) {
        sendRedactedJson(res, 404, { error: `Nie znaleziono projektu ${req.params.id}.` })
        return
      }
      hub.publish('orchestrator_updated', { action: 'auto_partitioned', projectId: out.project.id })
      sendRedactedJson(res, 200, out)
    } catch (error) {
      sendRedactedJson(res, 500, { error: describeError(error) })
    }
  })

  app.post('/api/orchestrator/projects/:id/contracts', requireScope('admin'), requireOperatorRole, async (req, res) => {
    const schema = z.object({
      name: z.string().trim().min(2).max(160),
      kind: z.enum(['api_schema', 'types_interface', 'file_ready', 'test_gate', 'constraint']).optional(),
      ownerAgentId: z.string().trim().min(1).max(80),
      consumerAgentIds: z.array(z.string().max(80)).max(12).optional(),
      status: z.enum(['draft', 'published', 'verified', 'needs_change']).optional(),
      summary: z.string().trim().min(4).max(4000),
    })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, { error: parsed.error.issues[0]?.message ?? 'Nieprawidłowe dane kontraktu.' })
      return
    }
    try {
      const caller = (req as Request & { caller: AuthenticatedCaller }).caller
      const memKey = `orchestrator/contracts/${parsed.data.name
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9_-]+/g, '-')}`
      const out = await stores.orchestrator.publishContract(req.params.id!, {
        ...parsed.data,
        memoryKey: memKey,
      })
      await stores.memory.set(
        memKey,
        `Contract "${out.contract.name}" v${out.contract.version} (${out.contract.kind}, ${out.contract.status}) by ${out.contract.ownerAgentId}:\n${out.contract.summary}`,
        ['orchestrator', 'contract', out.contract.kind],
        'overwrite',
        { author: caller.label },
      )
      hub.publish('orchestrator_updated', { action: 'contract_published', projectId: out.project.id })
      sendRedactedJson(res, 201, out)
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.post('/api/orchestrator/projects/:id/messages', requireScope('admin'), requireOperatorRole, async (req, res) => {
    const schema = z.object({
      fromAgent: z.string().trim().min(1).max(80).optional(),
      toAgent: z.string().trim().max(80).optional(),
      kind: z.enum(['handoff', 'request_access', 'blocker', 'directive', 'status_update']).optional(),
      content: z.string().trim().min(2).max(2000),
      relatedPaths: z.array(z.string().max(260)).max(16).optional(),
    })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, { error: parsed.error.issues[0]?.message ?? 'Nieprawidłowa treść komunikatu.' })
      return
    }
    try {
      const caller = (req as Request & { caller: AuthenticatedCaller }).caller
      const out = await stores.orchestrator.postMessage(req.params.id!, {
        fromAgent: parsed.data.fromAgent ?? caller.label,
        toAgent: parsed.data.toAgent ?? 'all',
        kind: parsed.data.kind ?? 'directive',
        content: parsed.data.content,
        relatedPaths: parsed.data.relatedPaths,
      })
      hub.publish('orchestrator_updated', { action: 'message_posted', projectId: out.project.id })
      sendRedactedJson(res, 201, out)
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.post('/api/orchestrator/projects/:id/messages/:msgId/resolve', requireScope('admin'), requireOperatorRole, async (req, res) => {
    const schema = z.object({
      grantAccess: z.boolean().optional(),
      note: z.string().max(400).optional(),
    })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, { error: 'Nieprawidłowe parametry rozwiązania komunikatu.' })
      return
    }
    try {
      const caller = (req as Request & { caller: AuthenticatedCaller }).caller
      const project = await stores.orchestrator.resolveMessage(req.params.id!, req.params.msgId!, {
        grantAccess: parsed.data.grantAccess,
        note: parsed.data.note,
        resolverAgent: caller.label,
      })
      if (!project) {
        sendRedactedJson(res, 404, { error: 'Nie znaleziono projektu lub wiadomości.' })
        return
      }
      hub.publish('orchestrator_updated', { action: 'message_resolved', projectId: project.id })
      sendRedactedJson(res, 200, { project })
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.get('/api/orchestrator/projects/:id/peer-reviews', requireScope('traces:read'), requireOperatorRole, async (req, res) => {
    try {
      const peerReviews = await stores.orchestrator.listTaskPlanReviews(req.params.id!)
      sendRedactedJson(res, 200, { count: peerReviews.length, peerReviews })
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.post('/api/orchestrator/projects/:id/peer-reviews', requireScope('traces:write'), async (req, res) => {
    const schema = z.object({
      workstreamId: z.string().max(80).optional(),
      authorAgentId: z.string().min(2).max(80),
      authorAgentName: z.string().max(120).optional(),
      authorRole: z.string().max(120).optional(),
      planTitle: z.string().min(3).max(200),
      planSummary: z.string().min(4).max(2000),
      proposedSteps: z
        .array(
          z.object({
            stepNumber: z.number().int().min(1).max(30).optional(),
            action: z.string().min(3).max(400),
            toolName: z.string().max(100).optional(),
            targetPath: z.string().max(260).nullable().optional(),
            expectedOutcome: z.string().max(400).optional(),
          }),
        )
        .min(1)
        .max(25),
      targetPaths: z.array(z.string().max(260)).max(30).optional(),
      requiredToolGroups: z.array(z.string().max(80)).max(20).optional(),
      pinnedSkillSlugs: z.array(z.string().max(100)).max(20).optional(),
      requiredApprovalsCount: z.number().int().min(1).max(5).optional(),
      assignedReviewerAgentIds: z.array(z.string().max(80)).max(10).optional(),
    })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, {
        error: parsed.error.issues[0]?.message ?? 'Nieprawidłowe dane planu zadań do Peer Review.',
      })
      return
    }
    try {
      const result = await stores.orchestrator.submitTaskPlanForPeerReview(req.params.id!, parsed.data)
      hub.publish('orchestrator_updated', {
        action: 'peer_review_submitted',
        projectId: result.project.id,
        reviewId: result.review.id,
        status: result.review.status,
      })
      sendRedactedJson(res, 201, result)
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.post(
    '/api/orchestrator/projects/:id/peer-reviews/:reviewId/sign-off',
    requireScope('traces:write'),
    async (req, res) => {
      const schema = z.object({
        reviewerAgentId: z.string().min(2).max(80),
        reviewerAgentName: z.string().max(120).optional(),
        reviewerRole: z.string().max(120).optional(),
        decision: z.enum(['approved', 'changes_requested', 'rejected']),
        logicQualityRatingPct: z.number().int().min(10).max(100).optional(),
        comments: z.string().min(3).max(2000),
        suggestedPathAdjustments: z.array(z.string().max(260)).max(25).optional(),
        resolveBlockingPathConflicts: z.boolean().optional(),
      })
      const parsed = schema.safeParse(req.body ?? {})
      if (!parsed.success) {
        sendRedactedJson(res, 400, {
          error: parsed.error.issues[0]?.message ?? 'Nieprawidłowe dane podpisu Peer Review.',
        })
        return
      }
      try {
        const result = await stores.orchestrator.signOffTaskPlanReview(
          req.params.id!,
          req.params.reviewId!,
          parsed.data,
        )
        hub.publish('orchestrator_updated', {
          action: 'peer_review_signed_off',
          projectId: result.project.id,
          reviewId: result.review.id,
          status: result.review.status,
        })
        sendRedactedJson(res, 200, result)
      } catch (error) {
        sendRedactedJson(res, 400, { error: describeError(error) })
      }
    },
  )

  app.post('/api/orchestrator/projects/:id/workstreams/:wsId/launch-dojo', requireScope('admin'), requireOperatorRole, async (req, res) => {
    const schema = z.object({
      maxSteps: z.number().int().min(1).max(20).optional().default(8),
      maxTokenBudget: z.number().int().min(1000).max(150_000).optional().default(32_000),
      providerId: z.string().max(80).nullable().optional(),
      model: z.string().max(160).nullable().optional(),
      bypassPeerReviewGate: z.boolean().optional().default(false),
    })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, { error: 'Nieprawidłowe parametry uruchomienia workstreamu.' })
      return
    }
    try {
      const project = await stores.orchestrator.getProject(req.params.id!)
      if (!project) {
        sendRedactedJson(res, 404, { error: `Nie znaleziono projektu ${req.params.id}.` })
        return
      }
      const ws = project.workstreams.find((w) => w.id === req.params.wsId!)
      if (!ws) {
        sendRedactedJson(res, 404, { error: `Nie znaleziono workstreamu ${req.params.wsId}.` })
        return
      }

      // Enforce Peer Review Sign-Off Gate before Dojo execution unless explicitly bypassed
      const gate = await stores.orchestrator.evaluateDojoLaunchGate(project.id, ws.id)
      if (!gate.allowed && !parsed.data.bypassPeerReviewGate) {
        sendRedactedJson(res, 409, {
          error: gate.reason ?? 'Wymagany jest podpis Peer Review planu zadań przed uruchomieniem w Dojo.',
          code: 'PEER_REVIEW_SIGNOFF_REQUIRED',
          activeReview: gate.activeReview,
        })
        return
      }

      const peerDoNotEdit = project.workstreams
        .filter((peer) => peer.id !== ws.id && peer.status !== 'done')
        .flatMap((peer) => peer.ownedPaths.map((p) => `${p} (właściciel: ${peer.agentId})`))

      const contractsDigest =
        project.contracts.length > 0
          ? project.contracts
              .slice(0, 6)
              .map((c) => `- [${c.kind} | ${c.status}] ${c.name} v${c.version}: ${c.summary.slice(0, 180)}`)
              .join('\n')
          : '(brak opublikowanych kontraktów)'

      const peerReviewSection = gate.activeReview
        ? [
            ``,
            `ZATWIERDZONY PLAN ZADAŃ PEER REVIEW (${gate.activeReview.planTitle} | Receipt SHA-256: ${gate.activeReview.approvalReceiptSha256?.slice(0, 16) ?? 'n/a'}):`,
            ...gate.activeReview.proposedSteps.map(
              (s) => `${s.stepNumber}. [${s.toolName}${s.targetPath ? ` -> ${s.targetPath}` : ''}] ${s.action} (cel: ${s.expectedOutcome})`,
            ),
          ].join('\n')
        : ''

      const boundSessionId = newSessionId()
      const allowedToolGroups = Array.from(new Set([...(ws.allowedToolGroups ?? []), 'orchestrator']))

      // Pre-bind sessionId before starting the run so the first fs_write already holds the exclusive lease
      await stores.orchestrator.upsertWorkstream(project.id, {
        workstreamId: ws.id,
        agentId: ws.agentId,
        status: 'running',
        boundSessionId,
        progressNote: 'Uruchomiono w Poligonie Dojo (powiązana sesja MCP).',
      })

      const scopedPrompt = [
        `[ORKIESTRATOR PROJEKTU: ${project.name} | Projekt ID: ${project.id}]`,
        `Twoja rola: ${ws.agentName} (${ws.agentId}) — ${ws.role}`,
        `Cel główny projektu: ${project.goal}`,
        `Twoje zadanie (Workstream): ${ws.goal}`,
        ``,
        `GRANICE ZAPISU PLIKÓW (wymuszane przez strażnika MCP):`,
        `- Wyłączne ścieżki zapisu (ownedPaths): ${ws.ownedPaths.length > 0 ? ws.ownedPaths.join(', ') : '(brak zastrzeżonych wzorców)'}`,
        `- Ścieżki tylko do odczytu (readOnlyPaths): ${ws.readOnlyPaths.length > 0 ? ws.readOnlyPaths.join(', ') : 'dowolne nienależące do innych'}`,
        `- ZAKAZ EDYCJI (zajęte przez innych agentów): ${peerDoNotEdit.length > 0 ? peerDoNotEdit.join(', ') : 'brak'}`,
        ``,
        `AKTYWNE KONTRAKTY WSPÓŁPRACY:`,
        contractsDigest,
        peerReviewSection,
        ``,
        `PROTOKÓŁ WSPÓŁPRACY MCP:`,
        `1. Na początku wywołaj orchestrator_sync(projectId="${project.id}", agentId="${ws.agentId}").`,
        `2. Jeśli potrzebujesz zmiany poza ownedPaths, NIE nadpisuj pliku — wywołaj orchestrator_handoff(kind="request_access", ...).`,
        `3. Po ustaleniu interfejsu opublikuj go przez orchestrator_publish_contract.`,
        `4. Po zakończeniu pracy zaktualizuj status przez orchestrator_checkpoint_workstream(status="done", releaseLocks=true).`,
      ].join('\n')

      const result = await runner.startRun({
        sessionId: boundSessionId,
        title: `[${ws.agentId}] ${ws.role} — ${project.name}`,
        prompt: scopedPrompt,
        skillSlug: ws.skillSlug,
        providerId: parsed.data.providerId ?? undefined,
        model: parsed.data.model ?? undefined,
        allowedToolGroups,
        maxSteps: parsed.data.maxSteps,
        maxTokenBudget: parsed.data.maxTokenBudget,
      })

      const updatedProject = await stores.orchestrator.upsertWorkstream(project.id, {
        workstreamId: ws.id,
        agentId: ws.agentId,
        boundSessionId: result.run.sessionId,
        lastRunId: result.run.id,
      })

      hub.publish('orchestrator_updated', {
        action: 'workstream_launched',
        projectId: project.id,
        workstreamId: ws.id,
        runId: result.run.id,
      })
      sendRedactedJson(res, 201, { project: updatedProject, run: result.run, peerReview: gate.activeReview })
    } catch (error) {
      sendRedactedJson(res, 500, { error: describeError(error) })
    }
  })

  // Global Resource Governor endpoints
  app.get('/api/orchestrator/governor', requireScope('traces:read'), requireOperatorRole, async (req, res) => {
    try {
      const projectId = typeof req.query.projectId === 'string' && req.query.projectId.trim() ? req.query.projectId.trim() : undefined
      const report = await resourceGovernor.computeReport(projectId)
      sendRedactedJson(res, 200, report)
    } catch (error) {
      sendRedactedJson(res, 500, { error: describeError(error) })
    }
  })

  app.patch('/api/orchestrator/projects/:id/governor', requireScope('admin'), requireOperatorRole, async (req, res) => {
    const schema = z.object({
      maxTokenBudget: z.number().int().min(1000).max(2_000_000).optional(),
      maxMemoryBytes: z.number().int().min(1024).max(50 * 1024 * 1024).optional(),
      maxMemoryEntries: z.number().int().min(5).max(5000).optional(),
      reservePctForCollaborative: z.number().int().min(5).max(80).optional(),
      autoThrottleNonCritical: z.boolean().optional(),
      throttleMode: z.enum(['lower_priority_first', 'pause_immediately']).optional(),
    })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, { error: parsed.error.issues[0]?.message ?? 'Nieprawidłowe parametry Global Resource Governor.' })
      return
    }
    try {
      const caller = (req as Request & { caller: AuthenticatedCaller }).caller
      const preReport = await resourceGovernor.computeReport(req.params.id!)
      const preSnap = preReport.projects[0]
      const updated = await stores.orchestrator.updateResourceBudget(
        req.params.id!,
        parsed.data,
        caller.label,
        preSnap?.totalTokensUsed ?? 0,
        preSnap?.totalMemoryBytes ?? 0,
      )
      if (!updated) {
        sendRedactedJson(res, 404, { error: `Nie znaleziono projektu ${req.params.id}.` })
        return
      }
      const enforced = await resourceGovernor.enforceProjectGovernor(updated.id)
      hub.publish('orchestrator_updated', { action: 'governor_updated', projectId: updated.id })
      sendRedactedJson(res, 200, {
        project: enforced?.project ?? updated,
        snapshot: enforced?.snapshot ?? null,
        actionsTaken: enforced?.actionsTaken ?? [],
      })
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.post('/api/orchestrator/projects/:id/governor/enforce', requireScope('admin'), requireOperatorRole, async (req, res) => {
    const schema = z.object({
      force: z.boolean().optional().default(true),
    })
    const parsed = schema.safeParse(req.body ?? {})
    try {
      const enforced = await resourceGovernor.enforceProjectGovernor(req.params.id!, {
        force: parsed.success ? parsed.data.force : true,
      })
      if (!enforced) {
        sendRedactedJson(res, 404, { error: `Nie znaleziono projektu ${req.params.id}.` })
        return
      }
      hub.publish('orchestrator_updated', { action: 'governor_enforced', projectId: enforced.project.id })
      sendRedactedJson(res, 200, enforced)
    } catch (error) {
      sendRedactedJson(res, 500, { error: describeError(error) })
    }
  })

  app.post('/api/orchestrator/projects/:id/governor/restore', requireScope('admin'), requireOperatorRole, async (req, res) => {
    try {
      const preReport = await resourceGovernor.computeReport(req.params.id!)
      const preSnap = preReport.projects[0]
      const restored = await stores.orchestrator.restoreGovernorPausedWorkstreams(
        req.params.id!,
        preSnap?.totalTokensUsed ?? 0,
        preSnap?.totalMemoryBytes ?? 0,
      )
      if (!restored.project) {
        sendRedactedJson(res, 404, { error: `Nie znaleziono projektu ${req.params.id}.` })
        return
      }
      const postReport = await resourceGovernor.computeReport(req.params.id!)
      hub.publish('orchestrator_updated', { action: 'governor_restored', projectId: restored.project.id })
      sendRedactedJson(res, 200, {
        project: restored.project,
        restoredCount: restored.restoredCount,
        snapshot: postReport.projects[0] ?? null,
      })
    } catch (error) {
      sendRedactedJson(res, 500, { error: describeError(error) })
    }
  })

  app.post('/api/orchestrator/projects/:id/trigger-scheduled', requireScope('admin'), requireOperatorRole, async (req, res) => {
    const schema = z.object({
      onlyDue: z.boolean().optional().default(false),
    })
    const parsed = schema.safeParse(req.body ?? {})
    try {
      const outcome = await dojoSchedulerService.triggerProjectScheduledTasks(req.params.id!, {
        onlyDue: parsed.success ? parsed.data.onlyDue : false,
        triggerSource: 'orchestrator_offline',
      })
      sendRedactedJson(res, 200, outcome)
    } catch (error) {
      sendRedactedJson(res, 404, { error: describeError(error) })
    }
  })

  // --- Agent Cost Attribution Dashboard Endpoints ---
  app.get('/api/cost-attribution', requireScope('traces:read'), async (_req, res) => {
    try {
      const report = await stores.costAttribution.buildReport({
        runs: stores.runs,
        traces: stores.traces,
        orchestrator: stores.orchestrator,
        collaborations: stores.collaborations,
        workflows: stores.workflows,
        dojoScheduler: stores.dojoScheduler,
      })
      sendRedactedJson(res, 200, report)
    } catch (error) {
      sendRedactedJson(res, 500, { error: describeError(error) })
    }
  })

  app.post('/api/cost-attribution/record', requireScope('traces:write'), async (req, res) => {
    const schema = z.object({
      agentId: z.string().min(2).max(80),
      agentName: z.string().min(2).max(120).optional(),
      projectId: z.string().min(2).max(80),
      projectName: z.string().min(2).max(160).optional(),
      workflowId: z.string().min(2).max(80).optional(),
      workflowName: z.string().min(2).max(200),
      workflowKind: z
        .enum(['dojo_run', 'workflow_pipeline', 'multi_agent_collab', 'mcp_tool_session'])
        .optional()
        .default('dojo_run'),
      model: z.string().min(2).max(80).optional().default('gemini-2.5-flash'),
      promptTokens: z.number().int().min(0).max(5_000_000),
      completionTokens: z.number().int().min(0).max(5_000_000),
      toolResultTokens: z.number().int().min(0).max(5_000_000).optional().default(0),
      verifiedOutcome: z.boolean().optional().default(true),
      note: z.string().max(600).nullable().optional(),
    })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, {
        error: parsed.error.issues[0]?.message ?? 'Nieprawidłowe dane wpisu atrybucji kosztu.',
      })
      return
    }
    try {
      const record = await stores.costAttribution.recordAttribution(parsed.data)
      const report = await stores.costAttribution.buildReport({
        runs: stores.runs,
        traces: stores.traces,
        orchestrator: stores.orchestrator,
        collaborations: stores.collaborations,
        workflows: stores.workflows,
        dojoScheduler: stores.dojoScheduler,
      })
      hub.publish('traces_updated', { action: 'cost_attribution_recorded', recordId: record.id })
      if (report.futureCostPredictor.activeAlerts.length > 0) {
        hub.publish('cost_attribution_updated', {
          action: 'budget_alert_triggered',
          alertsCount: report.futureCostPredictor.activeAlerts.length,
          alerts: report.futureCostPredictor.activeAlerts.map((a) => ({
            id: a.id,
            projectId: a.projectId,
            severity: a.severity,
            message: a.message,
          })),
        })
      }
      sendRedactedJson(res, 201, { record: { ...record }, report })
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.patch('/api/cost-attribution/budgets', requireScope('admin'), requireOperatorRole, async (req, res) => {
    const schema = z.object({
      targetType: z.enum(['agent', 'project']),
      targetId: z.string().min(2).max(80),
      allocatedBudgetUsd: z.number().min(0.01).max(10_000),
      justificationNote: z.string().max(500).optional(),
    })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, {
        error: parsed.error.issues[0]?.message ?? 'Nieprawidłowa alokacja budżetu USD.',
      })
      return
    }
    try {
      const budget = await stores.costAttribution.setBudgetAllocation(parsed.data)
      const report = await stores.costAttribution.buildReport({
        runs: stores.runs,
        traces: stores.traces,
        orchestrator: stores.orchestrator,
        collaborations: stores.collaborations,
        workflows: stores.workflows,
        dojoScheduler: stores.dojoScheduler,
      })
      hub.publish('traces_updated', {
        action: 'cost_attribution_budget_updated',
        targetType: budget.targetType,
        targetId: budget.targetId,
      })
      sendRedactedJson(res, 200, { budget: { ...budget }, report })
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.post('/api/cost-attribution/predictor/tasks', requireScope('traces:write'), requireOperatorRole, async (req, res) => {
    const schema = z.object({
      projectId: z.string().min(2).max(80),
      projectName: z.string().min(2).max(160).optional(),
      agentId: z.string().min(2).max(80).optional(),
      taskTitle: z.string().min(2).max(200),
      skillSlug: z.string().max(120).nullable().optional(),
      model: z.string().min(2).max(80).optional().default('gemini-2.5-flash'),
      plannedRunsCount: z.number().int().min(1).max(200),
      estimatedTokensPerRun: z.number().int().min(1_000).max(2_000_000).optional(),
      complexityTier: z.enum(['standard', 'intensive', 'deep_audit']).optional().default('standard'),
    })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, {
        error: parsed.error.issues[0]?.message ?? 'Nieprawidłowe dane planowanego zadania Dojo.',
      })
      return
    }
    try {
      const plannedTask = await stores.costAttribution.addPlannedDojoTask(parsed.data)
      const report = await stores.costAttribution.buildReport({
        runs: stores.runs,
        traces: stores.traces,
        orchestrator: stores.orchestrator,
        collaborations: stores.collaborations,
        workflows: stores.workflows,
        dojoScheduler: stores.dojoScheduler,
      })
      const triggeredForProject = report.futureCostPredictor.activeAlerts.filter(
        (a) => a.projectId === plannedTask.projectId,
      )
      hub.publish('cost_attribution_updated', {
        action: triggeredForProject.length > 0 ? 'budget_alert_triggered' : 'planned_dojo_task_added',
        projectId: plannedTask.projectId,
        taskId: plannedTask.id,
        alertsCount: report.futureCostPredictor.activeAlerts.length,
        triggeredAlert: triggeredForProject[0]
          ? {
              id: triggeredForProject[0].id,
              projectId: triggeredForProject[0].projectId,
              severity: triggeredForProject[0].severity,
              overageUsd: triggeredForProject[0].overageUsd,
              message: triggeredForProject[0].message,
            }
          : null,
      })
      sendRedactedJson(res, 201, {
        plannedTask: { ...plannedTask },
        triggeredAlert: triggeredForProject[0] ? { ...triggeredForProject[0] } : null,
        report,
      })
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.patch('/api/cost-attribution/predictor/thresholds', requireScope('admin'), requireOperatorRole, async (req, res) => {
    const schema = z.object({
      projectId: z.string().min(2).max(80),
      definedLimitUsd: z.number().min(0.05).max(10_000),
      alertThresholdPct: z.number().min(50).max(100).optional(),
      projectionHorizonDays: z.number().int().min(1).max(90).optional(),
    })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, {
        error: parsed.error.issues[0]?.message ?? 'Nieprawidłowy próg alertu budżetowego projektu.',
      })
      return
    }
    try {
      const thresholdConfig = await stores.costAttribution.configureProjectBudgetAlert(parsed.data)
      const report = await stores.costAttribution.buildReport({
        runs: stores.runs,
        traces: stores.traces,
        orchestrator: stores.orchestrator,
        collaborations: stores.collaborations,
        workflows: stores.workflows,
        dojoScheduler: stores.dojoScheduler,
      })
      const triggeredForProject = report.futureCostPredictor.activeAlerts.filter(
        (a) => a.projectId === thresholdConfig.projectId,
      )
      hub.publish('cost_attribution_updated', {
        action: triggeredForProject.length > 0 ? 'budget_alert_triggered' : 'budget_threshold_updated',
        projectId: thresholdConfig.projectId,
        definedLimitUsd: thresholdConfig.definedLimitUsd,
        alertThresholdPct: thresholdConfig.alertThresholdPct,
        alertsCount: report.futureCostPredictor.activeAlerts.length,
      })
      sendRedactedJson(res, 200, {
        thresholdConfig: { ...thresholdConfig },
        triggeredAlert: triggeredForProject[0] ? { ...triggeredForProject[0] } : null,
        report,
      })
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.post('/api/cost-attribution/predictor/alerts/:id/acknowledge', requireScope('admin'), requireOperatorRole, async (req, res) => {
    try {
      const alertId = req.params.id!
      const ackResult = await stores.costAttribution.acknowledgeBudgetAlert(alertId)
      const report = await stores.costAttribution.buildReport({
        runs: stores.runs,
        traces: stores.traces,
        orchestrator: stores.orchestrator,
        collaborations: stores.collaborations,
        workflows: stores.workflows,
        dojoScheduler: stores.dojoScheduler,
      })
      hub.publish('cost_attribution_updated', {
        action: 'budget_alert_acknowledged',
        alertId,
      })
      sendRedactedJson(res, 200, {
        acknowledged: ackResult.acknowledged,
        alertId: ackResult.alertId,
        report,
      })
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  // --- Immutable, Versioned Knowledge Vault Endpoints ---
  app.get('/api/knowledge-vault', requireScope('memory:read'), async (req, res) => {
    try {
      const categoryRaw = typeof req.query.category === 'string' ? req.query.category.trim() : ''
      const allowedCategories = new Set([
        'security_finding',
        'architecture_decision',
        'verified_protocol',
        'domain_invariant',
        'incident_postmortem',
      ])
      const category = allowedCategories.has(categoryRaw)
        ? (categoryRaw as
            | 'security_finding'
            | 'architecture_decision'
            | 'verified_protocol'
            | 'domain_invariant'
            | 'incident_postmortem')
        : undefined
      const tag = typeof req.query.tag === 'string' && req.query.tag.trim() ? req.query.tag.trim() : undefined
      const projectId =
        typeof req.query.projectId === 'string' && req.query.projectId.trim()
          ? req.query.projectId.trim()
          : undefined
      const agent =
        typeof req.query.agent === 'string' && req.query.agent.trim() ? req.query.agent.trim() : undefined
      const query = typeof req.query.q === 'string' ? req.query.q.trim() : ''

      const [entries, integrity, memoryKeys] = await Promise.all([
        stores.knowledgeVault.listEntries({ category, tag, projectId, agent }),
        stores.knowledgeVault.verifyIntegrity(),
        stores.memory.list(),
      ])

      const filtered = query
        ? entries.filter((e) => {
            const q = query.toLowerCase()
            const latest = e.versions[e.versions.length - 1]
            return (
              e.slug.toLowerCase().includes(q) ||
              e.title.toLowerCase().includes(q) ||
              e.tags.some((t) => t.toLowerCase().includes(q)) ||
              (latest &&
                (latest.content.toLowerCase().includes(q) ||
                  latest.summary.toLowerCase().includes(q) ||
                  latest.verifiedByAgent.toLowerCase().includes(q)))
            )
          })
        : entries

      const lang = resolveServerLang(req.query.lang, req.header('accept-language'))
      sendRedactedJson(
        res,
        200,
        localizeSeed(
          {
            entries: filtered,
            integrity,
            ephemeralMemoryCandidates: memoryKeys.slice(0, 25).map((m) => ({
              key: m.key,
              excerpt: m.value.slice(0, 180),
              tags: Array.isArray(m.tags) ? m.tags : [],
              author: m.author,
              updatedAt: m.updatedAt,
            })),
          },
          lang,
        ),
      )
    } catch (error) {
      sendRedactedJson(res, 500, { error: describeError(error) })
    }
  })

  app.get('/api/knowledge-vault/:slug', requireScope('memory:read'), async (req, res) => {
    try {
      const versionParam =
        typeof req.query.version === 'string' && req.query.version.trim()
          ? Number.parseInt(req.query.version, 10)
          : undefined
      const found = await stores.knowledgeVault.getEntry(
        req.params.slug!,
        Number.isFinite(versionParam) ? versionParam : undefined,
      )
      if (!found) {
        sendRedactedJson(res, 404, { error: `Nie znaleziono wpisu '${req.params.slug}' w Skarbcu Wiedzy.` })
        return
      }
      sendRedactedJson(res, 200, found)
    } catch (error) {
      sendRedactedJson(res, 500, { error: describeError(error) })
    }
  })

  app.post('/api/knowledge-vault/commit', requireScope('memory:write'), requireOperatorRole, async (req, res) => {
    const schema = z.object({
      slug: z.string().min(2).max(100).optional(),
      title: z.string().min(2).max(200),
      category: z
        .enum([
          'security_finding',
          'architecture_decision',
          'verified_protocol',
          'domain_invariant',
          'incident_postmortem',
        ])
        .optional()
        .default('verified_protocol'),
      content: z.string().min(4).max(40_000),
      summary: z.string().max(400).optional(),
      tags: z.array(z.string().min(1).max(40)).max(20).optional().default([]),
      projectId: z.string().max(80).nullable().optional(),
      verifiedByAgent: z.string().min(2).max(80).optional(),
      sourceRunId: z.string().max(80).nullable().optional(),
      sourceSessionId: z.string().max(80).nullable().optional(),
      sourceMemoryKey: z.string().max(200).nullable().optional(),
      evidenceRefs: z.array(z.string().min(1).max(200)).max(25).optional().default([]),
    })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, {
        error: parsed.error.issues[0]?.message ?? 'Nieprawidłowe dane wpisu Skarbca Wiedzy.',
      })
      return
    }
    try {
      const caller = (req as Request & { caller: AuthenticatedCaller }).caller
      const outcome = await stores.knowledgeVault.commitChunk({
        ...parsed.data,
        verifiedByAgent: parsed.data.verifiedByAgent || caller.label || 'operator',
      })
      const integrity = await stores.knowledgeVault.verifyIntegrity()
      hub.publish('memory_updated', {
        action: outcome.createdNewEntry ? 'vault_created' : 'vault_version_appended',
        slug: outcome.entry.slug,
        versionId: outcome.committedVersion.versionId,
      })
      sendRedactedJson(res, outcome.createdNewEntry ? 201 : 200, {
        ...outcome,
        integrity,
      })
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.post('/api/knowledge-vault/promote-memory', requireScope('memory:write'), requireOperatorRole, async (req, res) => {
    const schema = z.object({
      memoryKey: z.string().min(1).max(200),
      slug: z.string().min(2).max(100).optional(),
      title: z.string().min(2).max(200).optional(),
      category: z
        .enum([
          'security_finding',
          'architecture_decision',
          'verified_protocol',
          'domain_invariant',
          'incident_postmortem',
        ])
        .optional()
        .default('verified_protocol'),
      projectId: z.string().max(80).nullable().optional(),
      verifiedByAgent: z.string().min(2).max(80).optional(),
      sourceRunId: z.string().max(80).nullable().optional(),
      evidenceRefs: z.array(z.string().min(1).max(200)).max(25).optional().default([]),
    })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, {
        error: parsed.error.issues[0]?.message ?? 'Podaj klucz pamięci roboczej do promocji.',
      })
      return
    }
    try {
      const caller = (req as Request & { caller: AuthenticatedCaller }).caller
      const outcome = await stores.knowledgeVault.promoteFromMemory(stores.memory, {
        ...parsed.data,
        verifiedByAgent: parsed.data.verifiedByAgent || caller.label || 'operator',
      })
      const integrity = await stores.knowledgeVault.verifyIntegrity()
      hub.publish('memory_updated', {
        action: 'vault_promoted_from_memory',
        slug: outcome.entry.slug,
        versionId: outcome.committedVersion.versionId,
      })
      sendRedactedJson(res, 201, {
        ...outcome,
        integrity,
      })
    } catch (error) {
      sendRedactedJson(res, 404, { error: describeError(error) })
    }
  })

  app.post('/api/knowledge-vault/verify', requireScope('memory:read'), requireOperatorRole, async (_req, res) => {
    try {
      const integrity = await stores.knowledgeVault.verifyIntegrity()
      sendRedactedJson(res, 200, integrity)
    } catch (error) {
      sendRedactedJson(res, 500, { error: describeError(error) })
    }
  })

  // --- Resource Notification Service (80% Token & Memory Budget Polling + Direct Task Pause) ---
  app.get('/api/resource-notifications/poll', requireScope('traces:read'), async (_req, res) => {
    try {
      const report = await stores.resourceNotifications.pollGovernorNotifications({
        runs: stores.runs,
        traces: stores.traces,
        orchestrator: stores.orchestrator,
        memory: stores.memory,
        resourceGovernor: stores.resourceGovernor,
        collaborations: stores.collaborations,
      })
      sendRedactedJson(res, 200, report)
    } catch (error) {
      sendRedactedJson(res, 500, { error: describeError(error) })
    }
  })

  app.patch('/api/resource-notifications/config', requireScope('admin'), requireOperatorRole, async (req, res) => {
    const schema = z.object({
      thresholdPct: z.number().min(50).max(99).optional(),
      pollingIntervalMs: z.number().int().min(2000).max(60_000).optional(),
      autoToastEnabled: z.boolean().optional(),
      includeMemoryAlerts: z.boolean().optional(),
      includeTokenAlerts: z.boolean().optional(),
    })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, {
        error: parsed.error.issues[0]?.message ?? 'Nieprawidłowa konfiguracja Resource Notification Service.',
      })
      return
    }
    try {
      const config = await stores.resourceNotifications.configureService(parsed.data)
      const report = await stores.resourceNotifications.pollGovernorNotifications({
        runs: stores.runs,
        traces: stores.traces,
        orchestrator: stores.orchestrator,
        memory: stores.memory,
        resourceGovernor: stores.resourceGovernor,
        collaborations: stores.collaborations,
      })
      hub.publish('resource_notification_updated', {
        action: 'config_updated',
        thresholdPct: config.thresholdPct,
        activeToastCount: report.summary.activeToastCount,
      })
      sendRedactedJson(res, 200, { config: { ...config }, report })
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.post('/api/resource-notifications/simulate', requireScope('admin'), requireOperatorRole, async (req, res) => {
    const schema = z.object({
      agentId: z.string().min(2).max(80),
      agentName: z.string().min(2).max(120).optional(),
      role: z.string().max(160).optional(),
      taskId: z.string().max(80).optional(),
      taskTitle: z.string().min(2).max(200),
      taskKind: z.enum(['dojo_run', 'orchestrator_workstream', 'collaboration']).optional(),
      projectId: z.string().max(80).optional(),
      projectName: z.string().max(160).optional(),
      workstreamId: z.string().max(80).nullable().optional(),
      runId: z.string().max(80).nullable().optional(),
      resourceType: z.enum(['token_budget', 'memory_budget', 'combined']),
      tokensUsed: z.number().int().min(0).max(5_000_000),
      maxTokenBudget: z.number().int().min(500).max(5_000_000),
      memoryBytesUsed: z.number().int().min(0).max(100_000_000).optional(),
      maxMemoryBytes: z.number().int().min(10_240).max(100_000_000).optional(),
    })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, {
        error: parsed.error.issues[0]?.message ?? 'Nieprawidłowe parametry alertu budżetowego.',
      })
      return
    }
    try {
      const notification = await stores.resourceNotifications.simulateOrRegisterBudgetAlert(parsed.data)
      const report = await stores.resourceNotifications.pollGovernorNotifications({
        runs: stores.runs,
        traces: stores.traces,
        orchestrator: stores.orchestrator,
        memory: stores.memory,
        resourceGovernor: stores.resourceGovernor,
        collaborations: stores.collaborations,
      })
      hub.publish('resource_notification_updated', {
        action: 'alert_triggered',
        notificationId: notification.id,
        agentId: notification.agentId,
        utilizationPct: notification.utilizationPct,
      })
      sendRedactedJson(res, 201, {
        notification: { ...notification },
        report,
      })
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.post('/api/resource-notifications/:id/pause-task', requireScope('admin'), requireOperatorRole, async (req, res) => {
    try {
      const caller = (req as Request & { caller: AuthenticatedCaller }).caller
      const result = await stores.resourceNotifications.pauseTaskFromNotification(
        req.params.id!,
        {
          runs: stores.runs,
          orchestrator: stores.orchestrator,
          onPauseRun: async (runId: string) => {
            const run = await runner.requestCancel(runId)
            return run.status === 'cancelled' || run.status === 'cancelling'
          },
        },
        caller.label || 'operator',
      )
      if (!result.paused || !result.notification) {
        sendRedactedJson(res, result.notification ? 409 : 404, { error: result.confirmationMessage })
        return
      }
      const report = await stores.resourceNotifications.pollGovernorNotifications({
        runs: stores.runs,
        traces: stores.traces,
        orchestrator: stores.orchestrator,
        memory: stores.memory,
        resourceGovernor: stores.resourceGovernor,
        collaborations: stores.collaborations,
      })
      hub.publish('resource_notification_updated', {
        action: 'task_paused_from_toast',
        notificationId: result.notification.id,
        agentId: result.notification.agentId,
        taskId: result.notification.taskId,
      })
      if (result.workstreamPaused) hub.publish('orchestrator_updated', {
        projectId: result.notification.projectId,
        action: 'paused_from_resource_toast',
      })
      sendRedactedJson(res, 200, {
        paused: true,
        notification: { ...result.notification },
        workstreamPaused: result.workstreamPaused,
        runPaused: result.runPaused,
        governorAction: result.governorAction,
        confirmationMessage: result.confirmationMessage,
        report,
      })
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.post('/api/resource-notifications/:id/dismiss', requireScope('traces:write'), async (req, res) => {
    try {
      const dismissed = await stores.resourceNotifications.dismissNotification(req.params.id!)
      if (!dismissed) {
        sendRedactedJson(res, 404, { error: 'Nie znaleziono powiadomienia zasobowego.' })
        return
      }
      const report = await stores.resourceNotifications.pollGovernorNotifications({
        runs: stores.runs,
        traces: stores.traces,
        orchestrator: stores.orchestrator,
        memory: stores.memory,
        resourceGovernor: stores.resourceGovernor,
        collaborations: stores.collaborations,
      })
      hub.publish('resource_notification_updated', {
        action: 'notification_dismissed',
        notificationId: dismissed.id,
      })
      sendRedactedJson(res, 200, {
        dismissed: true,
        notification: { ...dismissed },
        report,
      })
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  // --- Agent Setup Assistant (Environment Variables, MCP Catalog Tools & Primary Safety Rules) ---
  app.get('/api/agent-setup', requireScope('traces:read'), async (_req, res) => {
    try {
      const overview = await stores.agentSetup.getOverview({
        secrets: stores.secrets,
        policies: stores.policies,
        orchestrator: stores.orchestrator,
      })
      sendRedactedJson(res, 200, overview)
    } catch (error) {
      sendRedactedJson(res, 500, { error: describeError(error) })
    }
  })

  app.post('/api/agent-setup/apply', requireScope('admin'), requireOperatorRole, async (req, res) => {
    const schema = z.object({
      profileId: z.string().max(80).optional(),
      agentId: z.string().min(2).max(64),
      agentName: z.string().min(2).max(120),
      role: z.string().max(160).optional(),
      goal: z.string().max(400).optional(),
      projectId: z.string().max(80).optional(),
      providerId: z.string().max(80).optional(),
      model: z.string().max(80).optional(),
      skillSlug: z.string().max(120).nullable().optional(),
      maxTokenBudget: z.number().int().min(2000).max(200_000).optional(),
      maxMemoryBytes: z.number().int().min(64_000).max(10_000_000).optional(),
      maxSteps: z.number().int().min(1).max(25).optional(),
      mcpProfileId: z
        .enum(['gateway', 'minimal', 'coding', 'orchestrator', 'research', 'ops', 'full', 'custom'])
        .optional(),
      selectedToolGroups: z.array(z.string().min(1).max(60)).min(1).max(30),
      selectedExtraTools: z.array(z.string().min(1).max(80)).max(40).optional(),
      envVars: z
        .array(
          z.object({
            key: z.string().min(2).max(80),
            value: z.string().max(500),
            isSecret: z.boolean().optional().default(false),
            category: z.enum(['runtime', 'security', 'credentials', 'limits']).optional().default('runtime'),
            description: z.string().max(300).optional().default(''),
            required: z.boolean().optional().default(true),
          }),
        )
        .max(30)
        .optional()
        .default([]),
      safetyRules: z
        .array(
          z.object({
            id: z.string().max(80).optional().default(''),
            toolPattern: z.string().min(1).max(80),
            matchArgsSubstring: z.string().max(120).optional(),
            action: z.enum(['allow', 'require_approval', 'deny']),
            riskLevel: z.enum(['low', 'medium', 'high', 'critical']),
            description: z.string().min(2).max(300),
            enabled: z.boolean().optional().default(true),
          }),
        )
        .max(25)
        .optional()
        .default([]),
      safetyInvariants: z
        .object({
          enforceApprovalGates: z.boolean().optional(),
          enableIndirectInjectionFirewall: z.boolean().optional(),
          sandboxZeroIoDefault: z.boolean().optional(),
          contextGuardMaxInlineChars: z.number().int().min(1000).max(50_000).optional(),
          autoScaleConcurrencyReserve: z.boolean().optional(),
          notifyAtResourceThresholdPct: z.number().min(50).max(99).optional(),
        })
        .optional(),
    })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, {
        error: parsed.error.issues[0]?.message ?? 'Nieprawidłowa konfiguracja Asystenta Konfiguracji Agenta.',
      })
      return
    }
    try {
      const outcome = await stores.agentSetup.applyAgentSetup(parsed.data, {
        secrets: stores.secrets,
        policies: stores.policies,
        orchestrator: stores.orchestrator,
        memory: stores.memory,
        resourceNotifications: stores.resourceNotifications,
      })
      const overview = await stores.agentSetup.getOverview({
        secrets: stores.secrets,
        policies: stores.policies,
        orchestrator: stores.orchestrator,
      })
      hub.publish('agent_setup_updated', {
        agentId: outcome.profile.agentId,
        profileId: outcome.profile.id,
        appliedSecretsCount: outcome.verification.appliedSecretsCount,
        appliedSafetyRulesCount: outcome.verification.appliedSafetyRulesCount,
      })
      hub.publish('orchestrator_updated', {
        projectId: outcome.verification.projectId,
        action: 'agent_setup_applied',
      })
      sendRedactedJson(res, 201, {
        ...outcome,
        overview,
      })
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  // --- Dojo Runs Template Library & Agent Executive Summary ---
  app.get('/api/dojo/templates', requireScope('traces:read'), async (req, res) => {
    try {
      const category = typeof req.query.category === 'string' ? req.query.category : undefined
      const query = typeof req.query.q === 'string' ? req.query.q : undefined
      const templates = stores.dojoTemplates.listTemplates({ category, query })
      sendRedactedJson(res, 200, {
        count: templates.length,
        templates,
      })
    } catch (error) {
      sendRedactedJson(res, 500, { error: describeError(error) })
    }
  })

  app.post('/api/dojo/templates', requireScope('traces:write'), requireOperatorRole, async (req, res) => {
    const schema = z.object({
      id: z.string().max(80).optional(),
      slug: z.string().max(80).optional(),
      name: z.string().min(2).max(140),
      category: z
        .enum([
          'security_audit',
          'progressive_coding',
          'rag_knowledge_vault',
          'multi_agent_collab',
          'finops_optimization',
          'custom',
        ])
        .optional()
        .default('custom'),
      description: z.string().min(4).max(600),
      author: z.string().max(80).optional(),
      tags: z.array(z.string().min(1).max(40)).max(15).optional(),
      executionConfig: z.object({
        title: z.string().min(2).max(160),
        prompt: z.string().min(4).max(4000),
        skillSlug: z.string().max(120).optional(),
        skillVersion: z.number().int().min(1).max(1000).optional(),
        providerId: z.string().max(80).optional(),
        model: z.string().max(80).optional(),
        allowedToolGroups: z.array(z.string().min(1).max(60)).max(25).optional(),
        maxSteps: z.number().int().min(1).max(30).optional(),
        maxTokenBudget: z.number().int().min(1000).max(500_000).optional(),
        maxDurationMs: z.number().int().min(5000).max(600_000).optional(),
      }),
      multiStepWorkflow: z
        .array(
          z.object({
            stepOrder: z.number().int().min(1).max(30).optional(),
            phaseTitle: z.string().min(2).max(140),
            objective: z.string().min(2).max(400),
            recommendedTool: z.string().min(1).max(80).optional(),
            expectedArtifactOrMemoryKey: z.string().min(1).max(120).optional(),
            verificationGate: z.string().min(2).max(300).optional(),
          }),
        )
        .max(20)
        .optional(),
    })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, {
        error: parsed.error.issues[0]?.message ?? 'Nieprawidłowy format szablonu Dojo.',
      })
      return
    }
    try {
      const caller = (req as Request & { caller: AuthenticatedCaller }).caller
      const template = await stores.dojoTemplates.saveTemplate({
        id: parsed.data.id,
        slug: parsed.data.slug,
        name: parsed.data.name,
        category: parsed.data.category as DojoTemplateCategory,
        description: parsed.data.description,
        author: parsed.data.author || caller.label,
        tags: parsed.data.tags,
        executionConfig: parsed.data.executionConfig,
        multiStepWorkflow: parsed.data.multiStepWorkflow,
      })
      hub.publish('dojo_templates_updated', {
        action: 'saved',
        templateId: template.id,
        slug: template.slug,
      })
      sendRedactedJson(res, 201, { template })
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.post('/api/dojo/templates/import', requireScope('traces:write'), requireOperatorRole, async (req, res) => {
    try {
      const payload = req.body?.templateJson ?? req.body?.template ?? req.body
      const template = await stores.dojoTemplates.importTemplateJson(payload)
      hub.publish('dojo_templates_updated', {
        action: 'imported',
        templateId: template.id,
        slug: template.slug,
      })
      sendRedactedJson(res, 201, { template })
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.post('/api/dojo/templates/:id/deploy', requireScope('traces:write'), requireOperatorRole, async (req, res) => {
    try {
      const deployed = await stores.dojoTemplates.deployTemplate(req.params.id!)
      const autoStart = Boolean(req.body?.autoStart)
      let launchedRun = undefined
      if (autoStart) {
        const started = await runner.startRun({
          title: deployed.prefillDraft.title,
          prompt: deployed.prefillDraft.prompt,
          skillSlug: deployed.prefillDraft.skillSlug ?? null,
          skillVersion: deployed.prefillDraft.skillVersion ? `v${deployed.prefillDraft.skillVersion}` : null,
          providerId: deployed.prefillDraft.providerId ?? null,
          model: deployed.prefillDraft.model ?? null,
          allowedToolGroups: [...deployed.prefillDraft.allowedToolGroups],
          maxSteps: deployed.prefillDraft.maxSteps,
          maxTokenBudget: deployed.prefillDraft.maxTokenBudget,
          maxDurationMs: deployed.prefillDraft.maxDurationMs,
        })
        launchedRun = started.run
      }
      hub.publish('dojo_templates_updated', {
        action: 'deployed',
        templateId: deployed.template.id,
        deploymentsCount: deployed.template.deploymentsCount,
      })
      sendRedactedJson(res, 200, {
        ...deployed,
        ...(launchedRun ? { run: launchedRun } : {}),
      })
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.delete('/api/dojo/templates/:id', requireScope('admin'), requireOperatorRole, async (req, res) => {
    try {
      const deleted = await stores.dojoTemplates.deleteTemplate(req.params.id!)
      if (!deleted) {
        sendRedactedJson(res, 404, { error: 'Nie znaleziono szablonu Dojo.' })
        return
      }
      hub.publish('dojo_templates_updated', {
        action: 'deleted',
        templateId: req.params.id,
      })
      sendRedactedJson(res, 200, { deleted: true })
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.get('/api/overview/executive-summary', requireScope('traces:read'), requireOperatorRole, async (_req, res) => {
    try {
      const summary = await buildAgentExecutiveSummary({
        journal: stores.optimizationJournal,
        traces: stores.traces,
        skills: stores.skills,
        runs: stores.runs,
        teamSkillMatrix: stores.teamSkillMatrix,
      })
      sendRedactedJson(res, 200, summary)
    } catch (error) {
      sendRedactedJson(res, 500, { error: describeError(error) })
    }
  })

  // ==========================================================================
  // DOJO COMPARISON VIEW & AGENT HEALTH GUARDIAN ENDPOINTS
  // ==========================================================================

  app.get('/api/dojo/compare', requireScope('traces:read'), requireOperatorRole, async (req, res) => {
    try {
      const invalid = ['runAId', 'runBId'].find(key => req.query[key] !== undefined && typeof req.query[key] !== 'string')
      if (invalid) {
        const lang = resolveServerLang(req.query.lang, req.header('accept-language'))
        sendRedactedJson(res, 400, {
          code: 'INVALID_COMPARISON_PARAMETER', parameter: invalid, error: st(lang, 'learning.failures.kind.invalid_arguments'),
        })
        return
      }
      const runAId = typeof req.query.runAId === 'string' && req.query.runAId.trim() ? req.query.runAId.trim() : null
      const runBId = typeof req.query.runBId === 'string' && req.query.runBId.trim() ? req.query.runBId.trim() : null
      const report = await stores.dojoComparison.compareRuns(stores.runs, stores.traces, {
        runAId,
        runBId,
      })
      sendRedactedJson(res, 200, report)
    } catch (error) {
      if (error instanceof ComparisonRunNotFoundError) {
        const lang = resolveServerLang(req.query.lang, req.header('accept-language'))
        sendRedactedJson(res, 404, {
          code: 'COMPARISON_RUN_NOT_FOUND', parameter: `run${error.slot}Id`, error: st(lang, 'ai-run-not-found', { 0: error.slot }),
        })
        return
      }
      sendRedactedJson(res, 500, { error: describeError(error) })
    }
  })

  app.get('/api/dojo/health-guardian', requireScope('traces:read'), requireOperatorRole, async (_req, res) => {
    try {
      const result = await stores.healthGuardian.scanRunsForStuckProcesses(stores.runs, stores.traces, {
        autoTriggerResetAndRetry: false,
      })
      sendRedactedJson(res, 200, result)
    } catch (error) {
      sendRedactedJson(res, 500, { error: describeError(error) })
    }
  })

  app.get('/api/dojo/health-guardian/logs', requireScope('traces:read'), requireOperatorRole, async (req, res) => {
    try {
      const rawEventType =
        typeof req.query.eventType === 'string' && req.query.eventType.trim()
          ? req.query.eventType.trim()
          : undefined
      const validEventTypes = new Set([
        'stuck_detected',
        'auto_reset_executed',
        'prompt_mutated',
        'retry_launched',
        'recovery_verified',
      ])
      const eventType =
        rawEventType && validEventTypes.has(rawEventType)
          ? (rawEventType as
              | 'stuck_detected'
              | 'auto_reset_executed'
              | 'prompt_mutated'
              | 'retry_launched'
              | 'recovery_verified')
          : undefined
      const skillSlug =
        typeof req.query.skillSlug === 'string' && req.query.skillSlug.trim()
          ? req.query.skillSlug.trim()
          : undefined
      const analytics = await stores.healthGuardian.getRecoveryLogsAndEfficacy({
        eventType,
        skillSlug,
      })
      sendRedactedJson(res, 200, analytics)
    } catch (error) {
      sendRedactedJson(res, 500, { error: describeError(error) })
    }
  })

  app.post('/api/dojo/health-guardian/scan', requireScope('traces:write'), requireOperatorRole, async (req, res) => {
    try {
      const autoTrigger =
        typeof req.body?.autoTriggerResetAndRetry === 'boolean' ? req.body.autoTriggerResetAndRetry : undefined
      // Nothing else picks up a stored retry, so record without running only on request.
      const launchLiveRun = req.body?.launchLiveRun !== false
      const result = await stores.healthGuardian.scanRunsForStuckProcesses(stores.runs, stores.traces, {
        autoTriggerResetAndRetry: autoTrigger,
        cancelRunHook: (runId) => runner.requestCancel(runId),
        startRunHook: launchLiveRun
          ? async (payload) => {
              const started = await runner.startRun(payload)
              return started.run
            }
          : undefined,
      })
      hub.publish('health_guardian_updated', {
        action: 'scanned',
        activeStuckCount: result.activeStuckCount,
        autoRetriedCount: result.autoRetriedResults.length,
      })
      sendRedactedJson(res, 200, result)
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.post('/api/dojo/health-guardian/config', requireScope('traces:write'), requireOperatorRole, async (req, res) => {
    try {
      const config = await stores.healthGuardian.updateConfig({
        enabled: typeof req.body?.enabled === 'boolean' ? req.body.enabled : undefined,
        autoResetAndRetry:
          typeof req.body?.autoResetAndRetry === 'boolean' ? req.body.autoResetAndRetry : undefined,
        repeatErrorThreshold:
          typeof req.body?.repeatErrorThreshold === 'number' ? req.body.repeatErrorThreshold : undefined,
        loopSignatureWindow:
          typeof req.body?.loopSignatureWindow === 'number' ? req.body.loopSignatureWindow : undefined,
        maxRetryAttemptsPerRun:
          typeof req.body?.maxRetryAttemptsPerRun === 'number' ? req.body.maxRetryAttemptsPerRun : undefined,
        retryTokenBudgetMultiplier:
          typeof req.body?.retryTokenBudgetMultiplier === 'number'
            ? req.body.retryTokenBudgetMultiplier
            : undefined,
        retryStepLimitBonus:
          typeof req.body?.retryStepLimitBonus === 'number' ? req.body.retryStepLimitBonus : undefined,
        injectErrorAvoidanceDirective:
          typeof req.body?.injectErrorAvoidanceDirective === 'boolean'
            ? req.body.injectErrorAvoidanceDirective
            : undefined,
      })
      hub.publish('health_guardian_updated', {
        action: 'config_updated',
        enabled: config.enabled,
        autoResetAndRetry: config.autoResetAndRetry,
      })
      sendRedactedJson(res, 200, { config })
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.post('/api/dojo/health-guardian/reset-retry', requireScope('traces:write'), requireOperatorRole, async (req, res) => {
    try {
      const runId = typeof req.body?.runId === 'string' && req.body.runId.trim() ? req.body.runId.trim() : undefined
      const incidentId =
        typeof req.body?.incidentId === 'string' && req.body.incidentId.trim()
          ? req.body.incidentId.trim()
          : undefined
      if (!runId && !incidentId) {
        sendRedactedJson(res, 400, { error: 'Wymagany jest identyfikator runId lub incidentId.' })
        return
      }
      const launchLiveRun = req.body?.launchLiveRun !== false
      const result = await stores.healthGuardian.triggerResetAndRetry(stores.runs, {
        runId,
        incidentId,
        customPromptOverride:
          typeof req.body?.customPromptOverride === 'string' ? req.body.customPromptOverride : undefined,
        customMaxSteps: typeof req.body?.customMaxSteps === 'number' ? req.body.customMaxSteps : undefined,
        customMaxTokenBudget:
          typeof req.body?.customMaxTokenBudget === 'number' ? req.body.customMaxTokenBudget : undefined,
        cancelRunHook: (id) => runner.requestCancel(id),
        startRunHook: launchLiveRun
          ? async (payload) => {
              const started = await runner.startRun(payload)
              return started.run
            }
          : undefined,
      })
      hub.publish('health_guardian_updated', {
        action: 'reset_and_retry',
        incidentId: result.incident.id,
        runId: result.incident.runId,
        retryRunId: result.retryRun.id,
      })
      hub.publish('run_updated', {
        runId: result.retryRun.id,
        status: result.retryRun.status,
      })
      sendRedactedJson(res, 200, result)
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.post('/api/dojo/health-guardian/simulate-stuck', requireScope('traces:write'), requireOperatorRole, async (_req, res) => {
    try {
      const sim = await stores.healthGuardian.simulateStuckAgentProcess(stores.runs)
      hub.publish('health_guardian_updated', {
        action: 'simulated_stuck_run',
        stuckRunId: sim.stuckRun.id,
        activeStuckCount: sim.scanResult.activeStuckCount,
      })
      hub.publish('run_updated', {
        runId: sim.stuckRun.id,
        status: sim.stuckRun.status,
      })
      sendRedactedJson(res, 201, sim)
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  // ==========================================================================
  // AGENT EFFICIENCY & AUTONOMY HUB REST API (10 NEW CAPABILITIES)
  // ==========================================================================

  app.get('/api/agent-efficiency', requireScope('traces:read'), async (_req, res) => {
    try {
      const report = stores.efficiencyHub.getOverviewReport()
      sendRedactedJson(res, 200, report)
    } catch (error) {
      sendRedactedJson(res, 500, { error: describeError(error) })
    }
  })

  app.post('/api/agent-efficiency/fuzzy-patch', requireScope('traces:write'), async (req, res) => {
    const schema = z.object({
      path: z.string().min(1).max(300),
      targetBlock: z.string().min(1).max(20_000),
      replacementBlock: z.string().max(20_000),
      inlineSourceContent: z.string().max(100_000).optional(),
      applyToDisk: z.boolean().optional(),
    })
    const parsed = schema.safeParse(req.body)
    if (!parsed.success) {
      sendRedactedJson(res, 400, { error: 'Nieprawidłowe parametry łatki Fuzzy Patch (wymagane path i targetBlock).' })
      return
    }
    try {
      const result = await stores.efficiencyHub.fuzzyPatchFile(stores.config, parsed.data)
      hub.publish('agent_efficiency_updated', { pillar: 'fuzzy_ast_patch', id: result.id })
      sendRedactedJson(res, 200, result)
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.post('/api/agent-efficiency/symbol-skeleton', requireScope('traces:read'), async (req, res) => {
    const schema = z.object({
      path: z.string().min(1).max(300),
      inlineSourceContent: z.string().max(120_000).optional(),
    })
    const parsed = schema.safeParse(req.body)
    if (!parsed.success) {
      sendRedactedJson(res, 400, { error: 'Wymagana jest ścieżka pliku path.' })
      return
    }
    try {
      const result = await stores.efficiencyHub.extractSymbolSkeleton(stores.config, parsed.data)
      hub.publish('agent_efficiency_updated', { pillar: 'symbol_skeleton_indexer', id: result.id })
      sendRedactedJson(res, 200, result)
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.post('/api/agent-efficiency/dry-run', requireScope('traces:read'), async (req, res) => {
    const schema = z.object({
      agentId: z.string().max(100).optional(),
      sessionId: z.string().max(100).optional(),
      plannedSteps: z
        .array(
          z.object({
            tool: z.string().min(1).max(120),
            args: z.record(z.string(), z.unknown()).default({}),
          }),
        )
        .min(1)
        .max(25),
    })
    const parsed = schema.safeParse(req.body)
    if (!parsed.success) {
      sendRedactedJson(res, 400, { error: 'Wymagana jest niepusta tablica plannedSteps.' })
      return
    }
    try {
      const report = await stores.efficiencyHub.simulateDryRunPlan(
        {
          cfg: stores.config,
          policies: stores.policies,
          orchestrator: stores.orchestrator,
        },
        parsed.data,
      )
      hub.publish('agent_efficiency_updated', { pillar: 'pre_exec_dry_run', id: report.id })
      sendRedactedJson(res, 200, report)
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.post('/api/agent-efficiency/hypotheses', requireScope('traces:write'), async (req, res) => {
    const schema = z.object({
      action: z.enum(['propose', 'update_status', 'list', 'prune_refuted']),
      id: z.string().max(120).optional(),
      sessionId: z.string().max(120).optional(),
      agentId: z.string().max(120).optional(),
      title: z.string().max(240).optional(),
      observation: z.string().max(1000).optional(),
      hypothesisStatement: z.string().max(1000).optional(),
      status: z.enum(['untested', 'testing', 'confirmed', 'refuted']).optional(),
      confidencePct: z.number().min(0).max(100).optional(),
      supportingEvidenceRefs: z.array(z.string().max(240)).optional(),
      contradictingEvidenceRefs: z.array(z.string().max(240)).optional(),
      nextVerificationTool: z.string().max(120).optional(),
    })
    const parsed = schema.safeParse(req.body)
    if (!parsed.success) {
      sendRedactedJson(res, 400, { error: 'Nieprawidłowe parametry operacji Hypothesis Ledger.' })
      return
    }
    try {
      const result = await stores.efficiencyHub.manageHypothesisLedger(parsed.data)
      hub.publish('agent_efficiency_updated', { pillar: 'hypothesis_ledger', action: parsed.data.action })
      sendRedactedJson(res, 200, result)
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.post('/api/agent-efficiency/context-pack', requireScope('traces:read'), async (req, res) => {
    const schema = z.object({
      query: z.string().min(1).max(500),
      maxTokenBudget: z.number().int().min(150).max(16_000).optional(),
    })
    const parsed = schema.safeParse(req.body)
    if (!parsed.success) {
      sendRedactedJson(res, 400, { error: 'Wymagane jest zapytanie query.' })
      return
    }
    try {
      const result = await stores.efficiencyHub.assembleBudgetedContextPack(
        {
          knowledgeVault: stores.knowledgeVault,
          memory: stores.memory,
          goals: stores.goals,
          skills: stores.skills,
        },
        parsed.data,
      )
      hub.publish('agent_efficiency_updated', { pillar: 'budgeted_context_packer', id: result.id })
      sendRedactedJson(res, 200, result)
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.post('/api/agent-efficiency/verify-grounding', requireScope('traces:read'), async (req, res) => {
    const schema = z.object({
      draftText: z.string().min(1).max(20_000),
      explicitFilePaths: z.array(z.string().max(300)).optional(),
      explicitToolNames: z.array(z.string().max(140)).optional(),
      explicitMemoryKeys: z.array(z.string().max(200)).optional(),
      explicitSourceUrls: z.array(z.string().max(2000)).max(50).optional(),
    })
    const parsed = schema.safeParse(req.body)
    if (!parsed.success) {
      sendRedactedJson(res, 400, { error: 'Wymagany jest tekst draftText do weryfikacji uziemienia.' })
      return
    }
    try {
      const report = await stores.efficiencyHub.verifyReferenceGrounding(
        {
          cfg: stores.config,
          memory: stores.memory,
          knowledgeVault: stores.knowledgeVault,
          outcomes: new OutcomeStore(stores.config.outcomesFile),
          artifacts: stores.artifacts,
          traces: stores.traces,
        },
        parsed.data,
      )
      hub.publish('agent_efficiency_updated', { pillar: 'anti_hallucination_grounding', id: report.id })
      sendRedactedJson(res, 200, report)
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.post('/api/agent-efficiency/model-route', requireScope('traces:read'), async (req, res) => {
    const schema = z.object({
      taskPrompt: z.string().min(1).max(4000),
      estimatedInputTokens: z.number().int().min(50).max(200_000).optional(),
      requiresMultiFileEdit: z.boolean().optional(),
      requiresSecurityAudit: z.boolean().optional(),
      primaryProviderRateLimited: z.boolean().optional(),
    })
    const parsed = schema.safeParse(req.body)
    if (!parsed.success) {
      sendRedactedJson(res, 400, { error: 'Wymagany jest prompt zadania taskPrompt.' })
      return
    }
    try {
      const decision = await stores.efficiencyHub.routeAdaptiveModelTier(parsed.data)
      hub.publish('agent_efficiency_updated', { pillar: 'adaptive_model_tier_router', id: decision.id })
      sendRedactedJson(res, 200, decision)
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.post('/api/agent-efficiency/json-repair', requireScope('traces:read'), async (req, res) => {
    const schema = z.object({
      rawInput: z.string().min(1).max(30_000),
      coerceScalarTypes: z.boolean().optional(),
    })
    const parsed = schema.safeParse(req.body)
    if (!parsed.success) {
      sendRedactedJson(res, 400, { error: 'Wymagany jest surowy ciąg rawInput do naprawy JSON.' })
      return
    }
    try {
      const result = await stores.efficiencyHub.repairMalformedJsonPayload(parsed.data)
      hub.publish('agent_efficiency_updated', { pillar: 'malformed_json_auto_repair', id: result.id })
      sendRedactedJson(res, 200, result)
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.post('/api/agent-efficiency/checkpoint-cursor', requireScope('traces:write'), async (req, res) => {
    const schema = z.object({
      action: z.enum(['create', 'advance', 'resume', 'list']),
      queueId: z.string().max(120).optional(),
      title: z.string().max(240).optional(),
      agentId: z.string().max(120).optional(),
      items: z.array(z.string().max(300)).optional(),
      itemStatus: z.enum(['completed', 'failed', 'skipped']).optional(),
      resultSummary: z.string().max(500).optional(),
    })
    const parsed = schema.safeParse(req.body)
    if (!parsed.success) {
      sendRedactedJson(res, 400, { error: 'Nieprawidłowe parametry Checkpoint Cursor Queue.' })
      return
    }
    try {
      const result = await stores.efficiencyHub.manageCheckpointCursorQueue(parsed.data)
      hub.publish('agent_efficiency_updated', { pillar: 'resumable_checkpoint_cursor', action: parsed.data.action })
      sendRedactedJson(res, 200, result)
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.post('/api/agent-efficiency/idempotency-guard', requireScope('traces:write'), async (req, res) => {
    const schema = z.object({
      action: z.enum(['check_or_lock', 'commit', 'list']),
      idempotencyKey: z.string().min(1).max(160),
      toolName: z.string().max(120).optional(),
      args: z.record(z.string(), z.unknown()).optional(),
      agentId: z.string().max(120).optional(),
      outcome: z.record(z.string(), z.unknown()).optional(),
      ttlSeconds: z.number().int().min(60).max(604_800).optional(),
    })
    const parsed = schema.safeParse(req.body)
    if (!parsed.success) {
      sendRedactedJson(res, 400, { error: 'Wymagany jest klucz idempotencyKey oraz action.' })
      return
    }
    try {
      const result = await stores.efficiencyHub.checkOrCommitIdempotencyGuard(parsed.data)
      hub.publish('agent_efficiency_updated', {
        pillar: 'idempotency_side_effect_guard',
        idempotencyKey: result.idempotencyKey,
      })
      sendRedactedJson(res, 200, result)
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  // ==========================================================================
  // DOJO MULTI-MODAL DATA INTAKE & AGENT DRIFT DETECTOR REST ENDPOINTS
  // ==========================================================================

  app.get('/api/dojo/multimodal-drift', requireScope('traces:read'), async (_req, res) => {
    try {
      const overview = await stores.dojoMultimodalDrift.getOverview({
        runs: stores.runs,
        skills: stores.skills,
      })
      sendRedactedJson(res, 200, overview)
    } catch (error) {
      sendRedactedJson(res, 500, { error: describeError(error) })
    }
  })

  app.post('/api/dojo/multimodal-intake', requireScope('traces:write'), requireOperatorRole, async (req, res) => {
    const schema = z.object({
      title: z.string().min(2).max(200),
      modality: z.enum(['image', 'pdf', 'code_snippet']),
      sourceChannel: z.enum(['file_upload', 'camera_capture', 'clipboard_paste']),
      mimeType: z.string().max(120).optional(),
      fileName: z.string().max(180).optional(),
      rawContent: z.string().max(350_000).optional(),
      previewDataUrl: z.string().max(350_000).optional().nullable(),
      extractedGroundingText: z.string().max(25_000).optional(),
      structuredFacts: z.array(z.string().max(240)).optional(),
      languageOrFormat: z.string().max(80).optional(),
      pinnedToActiveContext: z.boolean().optional(),
      linkedRunId: z.string().max(120).optional().nullable(),
    })
    const parsed = schema.safeParse(req.body)
    if (!parsed.success) {
      sendRedactedJson(res, 400, { error: parsed.error.issues[0]?.message ?? 'Nieprawidłowe dane Multi-Modal Data Intake.' })
      return
    }
    try {
      const caller = (req as Request & { caller: AuthenticatedCaller }).caller
      const grounder = await stores.dojoMultimodalDrift.commitGrounder({
        ...parsed.data,
        createdBy: caller.label,
      })
      hub.publish('dojo_multimodal_drift_updated', {
        action: 'grounder_committed',
        grounderId: grounder.id,
        modality: grounder.modality,
      })
      sendRedactedJson(res, 201, { grounder })
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.post('/api/dojo/multimodal-intake/:id/toggle-pin', requireScope('traces:write'), requireOperatorRole, async (req, res) => {
    const schema = z.object({
      pinned: z.boolean().optional(),
    })
    const parsed = schema.safeParse(req.body ?? {})
    try {
      const grounder = await stores.dojoMultimodalDrift.togglePinGrounder(
        req.params.id!,
        parsed.success ? parsed.data.pinned : undefined,
      )
      hub.publish('dojo_multimodal_drift_updated', {
        action: 'grounder_pin_toggled',
        grounderId: grounder.id,
        pinned: grounder.pinnedToActiveContext,
      })
      sendRedactedJson(res, 200, { grounder })
    } catch (error) {
      sendRedactedJson(res, 404, { error: describeError(error) })
    }
  })

  app.delete('/api/dojo/multimodal-intake/:id', requireScope('traces:write'), requireOperatorRole, async (req, res) => {
    try {
      const outcome = await stores.dojoMultimodalDrift.deleteGrounder(req.params.id!)
      hub.publish('dojo_multimodal_drift_updated', {
        action: 'grounder_deleted',
        grounderId: outcome.deletedId,
      })
      sendRedactedJson(res, 200, outcome)
    } catch (error) {
      sendRedactedJson(res, 404, { error: describeError(error) })
    }
  })

  app.post('/api/dojo/multimodal-intake/inject-prompt', requireScope('traces:read'), requireOperatorRole, async (req, res) => {
    const schema = z.object({
      basePrompt: z.string().min(1).max(16_000),
      grounderIds: z.array(z.string().max(120)).optional(),
    })
    const parsed = schema.safeParse(req.body)
    if (!parsed.success) {
      sendRedactedJson(res, 400, { error: 'Wymagany jest basePrompt do wstrzyknięcia uziemienia.' })
      return
    }
    try {
      const compiled = stores.dojoMultimodalDrift.buildCompiledGrounderPromptBlock(parsed.data.grounderIds)
      const groundedPrompt = compiled.promptBlock
        ? `${parsed.data.basePrompt.trim()}\n\n${compiled.promptBlock}`
        : parsed.data.basePrompt.trim()
      sendRedactedJson(res, 200, {
        includedCount: compiled.includedGrounders.length,
        totalGrounderTokens: compiled.totalTokens,
        includedGrounderIds: compiled.includedGrounders.map((g) => g.id),
        promptBlock: compiled.promptBlock,
        groundedPrompt,
      })
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.post('/api/dojo/drift-detector/analyze', requireScope('traces:write'), requireOperatorRole, async (req, res) => {
    const schema = z.object({
      runId: z.string().max(120).optional().nullable(),
      initialSystemInstructions: z.string().max(12_000).optional(),
      initialTaskPrompt: z.string().max(10_000).optional(),
      allowedToolGroups: z.array(z.string().max(60)).optional(),
      sessionInputs: z
        .array(
          z.object({
            stepIndex: z.number().int().optional(),
            role: z.enum(['agent', 'tool_call', 'user_input']).optional(),
            tool: z.string().max(120).optional().nullable(),
            content: z.string().min(1).max(4000),
          }),
        )
        .optional(),
      pinnedGrounderIds: z.array(z.string().max(120)).optional(),
    })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, { error: parsed.error.issues[0]?.message ?? 'Nieprawidłowe dane Agent Drift Detector.' })
      return
    }
    try {
      const report = await stores.dojoMultimodalDrift.analyzeSessionDrift(
        { runs: stores.runs, skills: stores.skills },
        parsed.data,
      )
      hub.publish('dojo_multimodal_drift_updated', {
        action: 'drift_analyzed',
        reportId: report.id,
        driftStatus: report.driftStatus,
        alignmentScorePct: report.alignmentScorePct,
      })
      sendRedactedJson(res, 200, { report })
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.post('/api/dojo/drift-detector/:id/reanchor', requireScope('traces:write'), requireOperatorRole, async (req, res) => {
    const schema = z.object({
      reanchoredRunId: z.string().max(120).optional().nullable(),
    })
    const parsed = schema.safeParse(req.body ?? {})
    try {
      const report = await stores.dojoMultimodalDrift.markReportReanchored(
        req.params.id!,
        parsed.success ? parsed.data.reanchoredRunId : null,
      )
      hub.publish('dojo_multimodal_drift_updated', {
        action: 'drift_reanchored',
        reportId: report.id,
      })
      sendRedactedJson(res, 200, { report })
    } catch (error) {
      sendRedactedJson(res, 404, { error: describeError(error) })
    }
  })

  // ===========================================================================
  // EPHEMERAL MEMORY SWEEPER & DOJO TASK PRIORITIZER (RL BOTTLENECK RESOLVER)
  // ===========================================================================
  app.get('/api/workspace/memory-sweeper', requireScope('memory:read'), async (req, res) => {
    try {
      const overview = await stores.sweeperPrioritizer.getSweeperOverview({
        memory: stores.memory,
        graph: stores.graph,
        runs: stores.runs,
        traces: stores.traces,
        goals: stores.goals,
      })
      const lang = resolveServerLang(req.query.lang, req.header('accept-language'))
      sendRedactedJson(res, 200, localizeSeed(overview, lang))
    } catch (error) {
      sendRedactedJson(res, 500, { error: describeError(error) })
    }
  })

  app.post('/api/workspace/memory-sweeper/sweep', requireScope('memory:write'), requireOperatorRole, async (req, res) => {
    const schema = z.object({
      mode: z.enum(['idle_auto_sweep', 'manual_sweep', 'dry_run_scan']).optional(),
      targetMemoryKeys: z.array(z.string().min(1).max(200)).max(50).optional(),
      forceWhenBusy: z.boolean().optional(),
      utilityThreshold: z.number().int().min(10).max(85).optional(),
    })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, { error: parsed.error.issues[0]?.message ?? 'Nieprawidłowe parametry cyklu Ephemeral Memory Sweeper.' })
      return
    }
    try {
      if (parsed.data.utilityThreshold !== undefined) {
        await stores.sweeperPrioritizer.updateSweeperConfig({
          utilityThreshold: parsed.data.utilityThreshold,
        })
      }
      const result = await stores.sweeperPrioritizer.executeSweepCycle(
        {
          memory: stores.memory,
          graph: stores.graph,
          runs: stores.runs,
          traces: stores.traces,
          goals: stores.goals,
        },
        {
          mode: parsed.data.mode ?? 'manual_sweep',
          targetMemoryKeys: parsed.data.targetMemoryKeys,
          forceWhenBusy: parsed.data.forceWhenBusy ?? true,
        },
      )
      hub.publish('sweeper_prioritizer_updated', {
        action: 'memory_sweep_executed',
        cycleId: result.cycleLog.id,
        archivedNodesCount: result.cycleLog.archivedNodesCount,
        reclaimedTokensInCycle: result.cycleLog.reclaimedTokensInCycle,
      })
      sendRedactedJson(res, 200, result)
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.post('/api/workspace/memory-sweeper/restore/:archiveId', requireScope('memory:write'), requireOperatorRole, async (req, res) => {
    try {
      const restored = await stores.sweeperPrioritizer.restoreArchivedNode(
        {
          memory: stores.memory,
          graph: stores.graph,
        },
        req.params.archiveId!,
      )
      const overview = await stores.sweeperPrioritizer.getSweeperOverview({
        memory: stores.memory,
        graph: stores.graph,
        runs: stores.runs,
        traces: stores.traces,
        goals: stores.goals,
      })
      hub.publish('sweeper_prioritizer_updated', {
        action: 'memory_node_restored',
        archiveId: req.params.archiveId,
        restoredKey: restored.memoryKey,
      })
      sendRedactedJson(res, 200, { restored, overview })
    } catch (error) {
      sendRedactedJson(res, 404, { error: describeError(error) })
    }
  })

  app.post('/api/workspace/memory-sweeper/toggle-pin', requireScope('memory:write'), requireOperatorRole, async (req, res) => {
    const schema = z.object({
      memoryKey: z.string().min(1).max(200),
    })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, { error: parsed.error.issues[0]?.message ?? 'Wymagany klucz węzła pamięci (memoryKey).' })
      return
    }
    try {
      const pinResult = await stores.sweeperPrioritizer.togglePinExemptNode(parsed.data.memoryKey)
      const overview = await stores.sweeperPrioritizer.getSweeperOverview({
        memory: stores.memory,
        graph: stores.graph,
        runs: stores.runs,
        traces: stores.traces,
        goals: stores.goals,
      })
      hub.publish('sweeper_prioritizer_updated', {
        action: 'memory_node_pin_toggled',
        memoryKey: parsed.data.memoryKey,
        pinnedExempt: pinResult.pinnedExempt,
      })
      sendRedactedJson(res, 200, { ...pinResult, overview })
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.patch('/api/workspace/memory-sweeper/config', requireScope('memory:write'), requireOperatorRole, async (req, res) => {
    const schema = z.object({
      autoSweepOnIdleEnabled: z.boolean().optional(),
      utilityThreshold: z.number().int().min(10).max(85).optional(),
      idleWindowSeconds: z.number().int().min(5).max(3600).optional(),
      maxActiveContextTokenTarget: z.number().int().min(500).max(100000).optional(),
      protectSharedCoreAndContracts: z.boolean().optional(),
    })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, { error: parsed.error.issues[0]?.message ?? 'Nieprawidłowa konfiguracja Ephemeral Memory Sweeper.' })
      return
    }
    try {
      const config = await stores.sweeperPrioritizer.updateSweeperConfig(parsed.data)
      const overview = await stores.sweeperPrioritizer.getSweeperOverview({
        memory: stores.memory,
        graph: stores.graph,
        runs: stores.runs,
        traces: stores.traces,
        goals: stores.goals,
      })
      hub.publish('sweeper_prioritizer_updated', {
        action: 'sweeper_config_updated',
        config,
      })
      sendRedactedJson(res, 200, overview)
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.get('/api/orchestrator/task-prioritizer', requireScope('traces:read'), async (req, res) => {
    try {
      const projectId = typeof req.query.projectId === 'string' && req.query.projectId.trim() ? req.query.projectId.trim() : undefined
      const overview = await stores.sweeperPrioritizer.evaluateAndPrioritizeTasks(
        {
          orchestrator: stores.orchestrator,
          dojoScheduler: stores.dojoScheduler,
          tasks: stores.tasks,
          runs: stores.runs,
        },
        { projectId, applyToStores: false },
      )
      sendRedactedJson(res, 200, overview)
    } catch (error) {
      sendRedactedJson(res, 500, { error: describeError(error) })
    }
  })

  app.post('/api/orchestrator/task-prioritizer/apply', requireScope('traces:write'), requireOperatorRole, async (req, res) => {
    const schema = z.object({
      projectId: z.string().max(120).optional(),
    })
    const parsed = schema.safeParse(req.body ?? {})
    try {
      const overview = await stores.sweeperPrioritizer.evaluateAndPrioritizeTasks(
        {
          orchestrator: stores.orchestrator,
          dojoScheduler: stores.dojoScheduler,
          tasks: stores.tasks,
          runs: stores.runs,
        },
        {
          projectId: parsed.success ? parsed.data.projectId : undefined,
          applyToStores: true,
        },
      )
      hub.publish('sweeper_prioritizer_updated', {
        action: 'dojo_task_prioritizer_applied',
        highPriorityTaggedTasksCount: overview.summaryStats.highPriorityTaggedTasksCount,
      })
      hub.publish('orchestrator_updated', { action: 'rl_task_prioritizer_applied' })
      sendRedactedJson(res, 200, overview)
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.post('/api/orchestrator/task-prioritizer/rl-feedback', requireScope('traces:write'), requireOperatorRole, async (req, res) => {
    const schema = z.object({
      runId: z.string().max(120).optional(),
      projectId: z.string().max(120).optional().nullable(),
      workstreamId: z.string().max(120).optional().nullable(),
      archetypeId: z.string().max(120).optional(),
      skillSlug: z.string().max(120).optional(),
      outcome: z.enum(['succeeded', 'failed']),
      bottleneckResolved: z.boolean(),
      downstreamUnblockedCount: z.number().int().min(0).max(50).optional(),
      tokensUsed: z.number().int().min(10).max(200000).optional(),
    })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, { error: parsed.error.issues[0]?.message ?? 'Nieprawidłowe dane epizodu RL Dojo Task Prioritizer.' })
      return
    }
    try {
      const result = await stores.sweeperPrioritizer.recordRlFeedbackEpisode(
        {
          orchestrator: stores.orchestrator,
          dojoScheduler: stores.dojoScheduler,
          tasks: stores.tasks,
          runs: stores.runs,
        },
        parsed.data,
      )
      hub.publish('sweeper_prioritizer_updated', {
        action: 'dojo_task_prioritizer_rl_feedback_recorded',
        episodeId: result.episode.id,
        archetypeId: result.updatedArchetype.archetypeId,
        newQValue: result.updatedArchetype.qValueScore,
      })
      sendRedactedJson(res, 200, result)
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  // --- Dojo Auto-Compliance Auditor (Background Daemon & Approvals/Policies Highlighter) ---
  app.get('/api/dojo/compliance-auditor', requireScope('traces:read'), async (req, res) => {
    // ?lang=en or an English Accept-Language turns the seeded demo text English.
    const lang = resolveServerLang(req.query.lang, req.header('accept-language'))
    try {
      const report = await stores.complianceBrainstorming.getComplianceReport()
      sendRedactedJson(res, 200, localizeSeed(report, lang))
    } catch (error) {
      sendRedactedJson(res, 500, { error: describeError(error) })
    }
  })

  app.post('/api/dojo/compliance-auditor/scan', requireScope('traces:write'), requireOperatorRole, async (req, res) => {
    const schema = z.object({
      trigger: z.enum(['manual_scan', 'background_daemon', 'policy_change']).optional(),
    })
    const parsed = schema.safeParse(req.body ?? {})
    try {
      const report = await stores.complianceBrainstorming.runComplianceScan(
        {
          policies: stores.policies,
          orchestrator: stores.orchestrator,
          runs: stores.runs,
          skills: stores.skills,
          tasks: stores.tasks,
        },
        parsed.success && parsed.data.trigger ? parsed.data.trigger : 'manual_scan',
      )
      const seeded = localizeSeed(report, resolveServerLang(req.query.lang, req.header('accept-language')))
      hub.publish('compliance_auditor_updated', {
        action: 'manual_scan_completed',
        complianceScorePct: report.complianceScorePct,
        totalOpenCount: report.totalOpenCount,
        highlightedRuleIds: report.highlightedRuleIds,
      })
      sendRedactedJson(res, 200, seeded)
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.post('/api/dojo/compliance-auditor/findings/:id/remediate', requireScope('traces:write'), requireOperatorRole, async (req, res) => {
    const schema = z.object({
      note: z.string().max(500).optional(),
    })
    const parsed = schema.safeParse(req.body ?? {})
    try {
      const result = await stores.complianceBrainstorming.remediateFinding(
        {
          policies: stores.policies,
          orchestrator: stores.orchestrator,
          runs: stores.runs,
          skills: stores.skills,
          tasks: stores.tasks,
        },
        req.params.id!,
        parsed.success ? parsed.data.note : undefined,
      )
      hub.publish('compliance_auditor_updated', {
        action: 'finding_remediated',
        findingId: result.remediatedFinding.id,
        updatedPolicyRuleId: result.updatedPolicyRuleId,
        complianceScorePct: result.report.complianceScorePct,
      })
      sendRedactedJson(res, 200, result)
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.patch('/api/dojo/compliance-auditor/config', requireScope('traces:write'), requireOperatorRole, async (req, res) => {
    const schema = z.object({
      enabled: z.boolean().optional(),
      intervalSeconds: z.number().int().min(10).max(3600).optional(),
      scanPolicies: z.boolean().optional(),
      scanWorkstreams: z.boolean().optional(),
      scanSkillsAndTemplates: z.boolean().optional(),
      scanActiveRuns: z.boolean().optional(),
      autoHighlightInPoliciesView: z.boolean().optional(),
    })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, { error: parsed.error.issues[0]?.message ?? 'Nieprawidłowa konfiguracja Auto-Compliance Auditor.' })
      return
    }
    try {
      const report = await stores.complianceBrainstorming.updateAuditorConfig(parsed.data)
      hub.publish('compliance_auditor_updated', {
        action: 'config_updated',
        enabled: report.config.enabled,
        intervalSeconds: report.config.intervalSeconds,
      })
      sendRedactedJson(res, 200, report)
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  // --- Agent Brainstorming (Free-Form Sticky Note & Arrow Canvas -> Project Orchestrator Serializer) ---
  app.get('/api/brainstorming/boards', requireScope('traces:read'), async (_req, res) => {
    try {
      const boards = await stores.complianceBrainstorming.listBoards()
      sendRedactedJson(res, 200, { boards })
    } catch (error) {
      sendRedactedJson(res, 500, { error: describeError(error) })
    }
  })

  app.post('/api/brainstorming/boards', requireScope('traces:write'), requireOperatorRole, async (req, res) => {
    const schema = z.object({
      name: z.string().min(2).max(180),
      description: z.string().max(600).optional(),
      targetProjectId: z.string().max(120).nullable().optional(),
    })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, { error: parsed.error.issues[0]?.message ?? 'Podaj nazwę tablicy burzy mózgów.' })
      return
    }
    try {
      const board = await stores.complianceBrainstorming.createBoard(parsed.data)
      hub.publish('brainstorming_updated', { action: 'board_created', boardId: board.id })
      sendRedactedJson(res, 201, { board })
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.put('/api/brainstorming/boards/:id', requireScope('traces:write'), requireOperatorRole, async (req, res) => {
    const schema = z.object({
      name: z.string().min(2).max(180),
      description: z.string().max(600).optional(),
      targetProjectId: z.string().max(120).nullable().optional(),
    })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, { error: parsed.error.issues[0]?.message ?? 'Nieprawidłowe dane tablicy.' })
      return
    }
    try {
      const board = await stores.complianceBrainstorming.upsertBoard({
        id: req.params.id!,
        ...parsed.data,
      })
      hub.publish('brainstorming_updated', { action: 'board_updated', boardId: board.id })
      sendRedactedJson(res, 200, { board })
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.delete('/api/brainstorming/boards/:id', requireScope('traces:write'), requireOperatorRole, async (req, res) => {
    try {
      const deleted = await stores.complianceBrainstorming.deleteBoard(req.params.id!)
      if (!deleted) {
        sendRedactedJson(res, 404, { error: 'Nie znaleziono tablicy burzy mózgów.' })
        return
      }
      hub.publish('brainstorming_updated', { action: 'board_deleted', boardId: req.params.id! })
      sendRedactedJson(res, 200, { deleted: true })
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.post('/api/brainstorming/boards/:id/notes', requireScope('traces:write'), requireOperatorRole, async (req, res) => {
    const schema = z.object({
      title: z.string().min(2).max(180),
      objective: z.string().max(1000).optional(),
      agentId: z.string().max(80).optional(),
      agentName: z.string().max(120).optional(),
      role: z.string().max(120).optional(),
      priority: z.enum(['critical', 'high', 'normal', 'low']).optional(),
      color: z.enum(['amber', 'sky', 'emerald', 'violet', 'rose', 'slate']).optional(),
      x: z.number().min(0).max(4000).optional(),
      y: z.number().min(0).max(4000).optional(),
      ownedPaths: z.array(z.string().max(240)).max(30).optional(),
      readOnlyPaths: z.array(z.string().max(240)).max(30).optional(),
      allowedToolGroups: z.array(z.string().max(80)).max(25).optional(),
      skillSlug: z.string().max(120).nullable().optional(),
      estimatedTokens: z.number().int().min(1000).max(500000).optional(),
      deliverables: z.array(z.string().max(240)).max(20).optional(),
    })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, { error: parsed.error.issues[0]?.message ?? 'Nieprawidłowe dane karteczki (Sticky Note).' })
      return
    }
    try {
      const result = await stores.complianceBrainstorming.addStickyNote(req.params.id!, parsed.data)
      hub.publish('brainstorming_updated', { action: 'note_added', boardId: req.params.id!, noteId: result.note.id })
      sendRedactedJson(res, 201, result)
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.patch('/api/brainstorming/boards/:id/notes/:noteId', requireScope('traces:write'), requireOperatorRole, async (req, res) => {
    const schema = z.object({
      title: z.string().min(2).max(180).optional(),
      objective: z.string().max(1000).optional(),
      agentId: z.string().max(80).optional(),
      agentName: z.string().max(120).optional(),
      role: z.string().max(120).optional(),
      priority: z.enum(['critical', 'high', 'normal', 'low']).optional(),
      color: z.enum(['amber', 'sky', 'emerald', 'violet', 'rose', 'slate']).optional(),
      x: z.number().min(0).max(4000).optional(),
      y: z.number().min(0).max(4000).optional(),
      ownedPaths: z.array(z.string().max(240)).max(30).optional(),
      readOnlyPaths: z.array(z.string().max(240)).max(30).optional(),
      allowedToolGroups: z.array(z.string().max(80)).max(25).optional(),
      skillSlug: z.string().max(120).nullable().optional(),
      estimatedTokens: z.number().int().min(1000).max(500000).optional(),
      deliverables: z.array(z.string().max(240)).max(20).optional(),
    })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, { error: parsed.error.issues[0]?.message ?? 'Nieprawidłowa aktualizacja karteczki.' })
      return
    }
    try {
      const result = await stores.complianceBrainstorming.updateStickyNote(req.params.id!, req.params.noteId!, parsed.data)
      hub.publish('brainstorming_updated', { action: 'note_updated', boardId: req.params.id!, noteId: result.note.id })
      sendRedactedJson(res, 200, result)
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.delete('/api/brainstorming/boards/:id/notes/:noteId', requireScope('traces:write'), requireOperatorRole, async (req, res) => {
    try {
      const board = await stores.complianceBrainstorming.deleteStickyNote(req.params.id!, req.params.noteId!)
      hub.publish('brainstorming_updated', { action: 'note_deleted', boardId: req.params.id!, noteId: req.params.noteId! })
      sendRedactedJson(res, 200, { board })
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.post('/api/brainstorming/boards/:id/arrows', requireScope('traces:write'), requireOperatorRole, async (req, res) => {
    const schema = z.object({
      fromNoteId: z.string().min(2).max(120),
      toNoteId: z.string().min(2).max(120),
      label: z.string().max(200).optional(),
      kind: z.enum(['dependency', 'contract_handoff', 'verification_gate']).optional(),
      contractName: z.string().max(160).nullable().optional(),
    })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, { error: parsed.error.issues[0]?.message ?? 'Nieprawidłowe dane strzałki łączącej.' })
      return
    }
    try {
      const result = await stores.complianceBrainstorming.addArrow(req.params.id!, parsed.data)
      hub.publish('brainstorming_updated', { action: 'arrow_added', boardId: req.params.id!, arrowId: result.arrow.id })
      sendRedactedJson(res, 201, result)
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.delete('/api/brainstorming/boards/:id/arrows/:arrowId', requireScope('traces:write'), requireOperatorRole, async (req, res) => {
    try {
      const board = await stores.complianceBrainstorming.deleteArrow(req.params.id!, req.params.arrowId!)
      hub.publish('brainstorming_updated', { action: 'arrow_deleted', boardId: req.params.id!, arrowId: req.params.arrowId! })
      sendRedactedJson(res, 200, { board })
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.post('/api/brainstorming/boards/:id/serialize', requireScope('traces:write'), requireOperatorRole, async (req, res) => {
    const schema = z.object({
      targetProjectId: z.string().max(120).nullable().optional(),
      projectName: z.string().max(180).optional(),
      createNewProject: z.boolean().optional(),
    })
    const parsed = schema.safeParse(req.body ?? {})
    try {
      const result = await stores.complianceBrainstorming.serializeBoardToOrchestrator(
        {
          orchestrator: stores.orchestrator,
          tasks: stores.tasks,
        },
        req.params.id!,
        parsed.success ? parsed.data : undefined,
      )
      hub.publish('brainstorming_updated', {
        action: 'board_serialized_to_orchestrator',
        boardId: req.params.id!,
        projectId: result.projectId,
        queueCount: result.serializedQueue.length,
      })
      hub.publish('orchestrator_updated', {
        action: 'brainstorming_queue_dispatched',
        projectId: result.projectId,
      })
      sendRedactedJson(res, 200, result)
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  // ---------------------------------------------------------------------------
  // Multi-Agent Coordination & Shared Environment Hub (Suite 41)
  // ---------------------------------------------------------------------------

  app.get('/api/coordination-hub', requireScope('traces:read'), requireOperatorRole, async (_req, res) => {
    try {
      const overview = await stores.coordinationHub.buildOverview({
        skills: stores.skills,
        memory: stores.memory,
        orchestrator: stores.orchestrator,
        policies: stores.policies,
        tasks: stores.tasks,
      })
      sendRedactedJson(res, 200, overview)
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.post('/api/coordination-hub/blackboard', requireScope('traces:write'), requireOperatorRole, async (req, res) => {
    const schema = z.object({
      key: z.string().min(2).max(160),
      namespace: z.string().min(2).max(80).optional(),
      title: z.string().min(2).max(200),
      status: z.enum(['hypothesis', 'in_progress', 'verified', 'blocked']).optional(),
      summary: z.string().min(2).max(2000),
      structuredPayload: z.record(z.string(), z.unknown()).optional(),
      ownerAgentId: z.string().min(2).max(80),
      ownerRole: z.string().max(120).optional(),
      subscriberAgentIds: z.array(z.string().max(80)).max(30).optional(),
      confidencePct: z.number().min(0).max(100).optional(),
      evidenceRefs: z.array(z.string().max(240)).max(25).optional(),
    })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, { error: parsed.error.issues[0]?.message ?? 'Nieprawidłowe dane slotu tablicy Blackboard.' })
      return
    }
    try {
      const slot = await stores.coordinationHub.upsertBlackboardSlot({ memory: stores.memory }, parsed.data)
      hub.publish('coordination_hub_updated', {
        action: 'blackboard_upserted',
        key: slot.key,
        status: slot.status,
      })
      sendRedactedJson(res, 200, { slot })
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.post('/api/coordination-hub/locks/acquire', requireScope('traces:write'), requireOperatorRole, async (req, res) => {
    const schema = z.object({
      resourceKey: z.string().min(2).max(240),
      resourceKind: z.enum(['api_contract', 'db_schema', 'code_symbol', 'shared_skill', 'deployment_slot']).optional(),
      holderAgentId: z.string().min(2).max(80),
      holderRole: z.string().max(120).optional(),
      intentDescription: z.string().min(2).max(500),
      relatedPaths: z.array(z.string().max(240)).max(25).optional(),
      ttlMinutes: z.number().int().min(1).max(180).optional(),
    })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, { error: parsed.error.issues[0]?.message ?? 'Nieprawidłowe żądanie blokady semantycznej.' })
      return
    }
    try {
      const result = await stores.coordinationHub.acquireSemanticLock(parsed.data)
      hub.publish('coordination_hub_updated', {
        action: result.acquired ? 'lock_acquired' : 'lock_queued',
        resourceKey: result.lock.resourceKey,
        holderAgentId: result.lock.holderAgentId,
      })
      sendRedactedJson(res, 200, result)
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.post('/api/coordination-hub/locks/release', requireScope('traces:write'), requireOperatorRole, async (req, res) => {
    const schema = z.object({
      lockIdOrKey: z.string().min(2).max(240),
      agentId: z.string().min(2).max(80).optional(),
    })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, { error: parsed.error.issues[0]?.message ?? 'Nieprawidłowe żądanie zwolnienia blokady.' })
      return
    }
    try {
      const result = await stores.coordinationHub.releaseSemanticLock(parsed.data)
      hub.publish('coordination_hub_updated', {
        action: 'lock_released',
        lockIdOrKey: parsed.data.lockIdOrKey,
        promotedNextAgentId: result.promotedNextAgentId,
      })
      sendRedactedJson(res, 200, result)
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.post('/api/coordination-hub/consensus/propose', requireScope('traces:write'), requireOperatorRole, async (req, res) => {
    const schema = z.object({
      title: z.string().min(3).max(220),
      category: z
        .enum(['architecture_contract', 'schema_migration', 'tool_bundle_change', 'conflict_resolution'])
        .optional(),
      problemStatement: z.string().min(4).max(2000),
      proposerAgentId: z.string().min(2).max(80),
      targetProjectId: z.string().max(120).nullable().optional(),
      quorumThresholdPct: z.number().min(50).max(100).optional(),
      requiredVotersCount: z.number().int().min(2).max(10).optional(),
      options: z
        .array(
          z.object({
            id: z.string().max(40).optional(),
            label: z.string().min(2).max(180),
            technicalSummary: z.string().min(2).max(800),
          }),
        )
        .min(2)
        .max(6)
        .optional(),
    })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, { error: parsed.error.issues[0]?.message ?? 'Nieprawidłowa propozycja konsensusu RFC.' })
      return
    }
    try {
      const proposal = await stores.coordinationHub.createConsensusProposal(parsed.data)
      hub.publish('coordination_hub_updated', {
        action: 'consensus_proposed',
        proposalId: proposal.id,
      })
      sendRedactedJson(res, 201, { proposal })
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.post('/api/coordination-hub/consensus/vote', requireScope('traces:write'), requireOperatorRole, async (req, res) => {
    const schema = z.object({
      proposalId: z.string().min(2).max(120),
      agentId: z.string().min(2).max(80),
      agentRole: z.string().max(120).optional(),
      selectedOptionId: z.string().min(1).max(60).optional(),
      choice: z.enum(['approve', 'reject', 'abstain_with_caveat']),
      weight: z.number().min(0.5).max(5).optional(),
      rationale: z.string().min(2).max(1000),
      evidenceRef: z.string().max(240).nullable().optional(),
    })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, { error: parsed.error.issues[0]?.message ?? 'Nieprawidłowy głos w konsensusie RFC.' })
      return
    }
    try {
      const proposal = await stores.coordinationHub.castConsensusVote(parsed.data)
      hub.publish('coordination_hub_updated', {
        action: 'consensus_voted',
        proposalId: proposal.id,
        status: proposal.status,
      })
      sendRedactedJson(res, 200, { proposal })
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.post('/api/coordination-hub/bundles/assemble', requireScope('traces:write'), requireOperatorRole, async (req, res) => {
    const schema = z.object({
      slug: z.string().max(100).optional(),
      name: z.string().min(2).max(160),
      targetRole: z.string().min(2).max(120),
      description: z.string().min(2).max(1000),
      recommendedMcpProfile: z
        .enum(['gateway', 'minimal', 'coding', 'orchestrator', 'research', 'ops', 'full'])
        .optional(),
      toolGroups: z.array(z.string().max(80)).min(1).max(30),
      pinnedTools: z.array(z.string().max(120)).max(40).optional(),
      skillSlugs: z.array(z.string().max(120)).max(30).optional(),
      memoryNamespacePrefix: z.string().max(100).optional(),
      readinessChecklist: z.array(z.string().max(240)).max(20).optional(),
    })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, { error: parsed.error.issues[0]?.message ?? 'Nieprawidłowa definicja pakietu roli agenta.' })
      return
    }
    try {
      const bundle = await stores.coordinationHub.assembleCapabilityBundle(parsed.data)
      hub.publish('coordination_hub_updated', {
        action: 'bundle_assembled',
        slug: bundle.slug,
      })
      sendRedactedJson(res, 201, { bundle })
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.post('/api/coordination-hub/bundles/match-task', requireScope('traces:read'), requireOperatorRole, async (req, res) => {
    const schema = z.object({
      taskObjective: z.string().min(3).max(2000),
    })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, { error: parsed.error.issues[0]?.message ?? 'Podaj cel zadania (taskObjective).' })
      return
    }
    try {
      const match = await stores.coordinationHub.matchBundleForTask(
        { skills: stores.skills },
        parsed.data.taskObjective,
      )
      sendRedactedJson(res, 200, match)
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.post('/api/coordination-hub/presence', requireScope('traces:write'), requireOperatorRole, async (req, res) => {
    const schema = z.object({
      agentId: z.string().min(2).max(80),
      agentName: z.string().max(120).optional(),
      role: z.string().max(140).optional(),
      status: z.enum(['idle', 'busy', 'awaiting_handoff', 'offline']).optional(),
      activeBundleSlug: z.string().max(100).optional(),
      mountedToolGroups: z.array(z.string().max(80)).max(35).optional(),
      mountedSkillSlugs: z.array(z.string().max(120)).max(25).optional(),
      contextWindowUtilizationPct: z.number().min(0).max(100).optional(),
      currentTaskSummary: z.string().max(400).nullable().optional(),
    })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, { error: parsed.error.issues[0]?.message ?? 'Nieprawidłowe dane obecności agenta.' })
      return
    }
    try {
      const node = await stores.coordinationHub.registerAgentPresence(parsed.data)
      hub.publish('coordination_hub_updated', {
        action: 'presence_updated',
        agentId: node.agentId,
        status: node.status,
      })
      sendRedactedJson(res, 200, { node })
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.post('/api/coordination-hub/auction', requireScope('traces:write'), requireOperatorRole, async (req, res) => {
    const schema = z.object({
      taskTitle: z.string().min(3).max(200),
      taskObjective: z.string().min(4).max(1200),
      requiredToolGroups: z.array(z.string().max(80)).max(25).optional(),
      requiredSkillSlugs: z.array(z.string().max(120)).max(20).optional(),
    })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, { error: parsed.error.issues[0]?.message ?? 'Nieprawidłowe dane aukcji zadania.' })
      return
    }
    try {
      const auction = await stores.coordinationHub.auctionTaskToBestAgent(
        { memory: stores.memory, skills: stores.skills },
        parsed.data,
      )
      hub.publish('coordination_hub_updated', {
        action: 'task_auction_completed',
        auctionId: auction.auctionId,
        winningAgentId: auction.winningAgentId,
      })
      sendRedactedJson(res, 200, auction)
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.get('/api/coordination-hub/playbooks', requireScope('traces:read'), requireOperatorRole, async (_req, res) => {
    try {
      const playbooks = await stores.coordinationHub.listPlaybooks()
      sendRedactedJson(res, 200, { playbooks })
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.post('/api/coordination-hub/playbooks', requireScope('traces:write'), requireOperatorRole, async (req, res) => {
    const schema = z.object({
      slug: z.string().max(100).optional(),
      name: z.string().min(2).max(180),
      category: z
        .enum(['coordination', 'security_audit', 'fullstack_delivery', 'knowledge_synthesis'])
        .optional(),
      description: z.string().min(2).max(1000),
      targetRole: z.string().min(2).max(140),
      requiredToolGroups: z.array(z.string().max(80)).min(1).max(25),
      requiredSkillSlugs: z.array(z.string().max(120)).max(20).optional(),
      steps: z
        .array(
          z.object({
            title: z.string().min(2).max(160),
            toolName: z.string().min(2).max(120),
            skillSlug: z.string().max(120).nullable().optional(),
            purpose: z.string().min(2).max(400),
            blackboardOutputKey: z.string().max(160).nullable().optional(),
          }),
        )
        .min(1)
        .max(15),
    })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, { error: parsed.error.issues[0]?.message ?? 'Nieprawidłowa definicja potoku Playbook.' })
      return
    }
    try {
      const playbook = await stores.coordinationHub.composePlaybook(parsed.data)
      hub.publish('coordination_hub_updated', {
        action: 'playbook_composed',
        slug: playbook.slug,
      })
      sendRedactedJson(res, 201, { playbook })
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.post('/api/coordination-hub/handoff-capsules', requireScope('traces:write'), requireOperatorRole, async (req, res) => {
    const schema = z.object({
      fromAgentId: z.string().min(2).max(80),
      fromAgentRole: z.string().max(120).optional(),
      toAgentId: z.string().min(2).max(80),
      toAgentRole: z.string().max(120).optional(),
      taskTitle: z.string().min(2).max(200),
      executiveSummary: z.string().min(4).max(2000),
      completedDeliverables: z.array(z.string().max(240)).max(25).optional(),
      touchedFiles: z.array(z.string().max(240)).max(35).optional(),
      activeBlackboardKeys: z.array(z.string().max(160)).max(25).optional(),
      transferSemanticLocks: z.boolean().optional(),
      recommendedBundleSlug: z.string().max(100).optional(),
      pinnedSkillSlugs: z.array(z.string().max(120)).max(20).optional(),
      nextStepChecklist: z.array(z.string().max(240)).max(20).optional(),
    })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, { error: parsed.error.issues[0]?.message ?? 'Nieprawidłowe dane kapsuły Handoff.' })
      return
    }
    try {
      const capsule = await stores.coordinationHub.createHandoffCapsule(
        { memory: stores.memory },
        parsed.data,
      )
      hub.publish('coordination_hub_updated', {
        action: 'handoff_capsule_created',
        capsuleId: capsule.id,
        fromAgentId: capsule.fromAgentId,
        toAgentId: capsule.toAgentId,
      })
      sendRedactedJson(res, 201, { capsule })
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.post('/api/coordination-hub/env-doctor', requireScope('traces:write'), requireOperatorRole, async (req, res) => {
    const schema = z.object({
      autoProvisionMissing: z.boolean().optional(),
    })
    const parsed = schema.safeParse(req.body ?? {})
    try {
      const report = await stores.coordinationHub.runEnvironmentDependencyDoctor(
        { skills: stores.skills, memory: stores.memory },
        { autoProvisionMissing: parsed.success ? parsed.data.autoProvisionMissing : false },
      )
      hub.publish('coordination_hub_updated', {
        action: 'env_doctor_executed',
        healthScorePct: report.healthScorePct,
        autoProvisionedCount: report.autoProvisionedCount,
      })
      sendRedactedJson(res, 200, report)
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.get('/api/coordination-hub/universal-registry', requireScope('traces:read'), requireOperatorRole, async (req, res) => {
    try {
      const query = typeof req.query.query === 'string' ? req.query.query : undefined
      const category =
        typeof req.query.category === 'string' &&
        ['coordination', 'security_governance', 'code_synthesis', 'memory_rag', 'evaluation_qa'].includes(
          req.query.category,
        )
          ? (req.query.category as
              | 'coordination'
              | 'security_governance'
              | 'code_synthesis'
              | 'memory_rag'
              | 'evaluation_qa')
          : undefined
      const requiredToolGroup =
        typeof req.query.requiredToolGroup === 'string' ? req.query.requiredToolGroup : undefined
      const entries = await stores.coordinationHub.listUniversalRegistrySkills({
        query,
        category,
        requiredToolGroup,
      })
      sendRedactedJson(res, 200, { count: entries.length, entries })
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.post('/api/coordination-hub/universal-registry/register', requireScope('traces:write'), requireOperatorRole, async (req, res) => {
    const schema = z.object({
      slug: z.string().max(100).optional(),
      name: z.string().min(2).max(160),
      artifactKind: z.enum(['skill', 'tool_definition']).optional(),
      category: z
        .enum(['coordination', 'security_governance', 'code_synthesis', 'memory_rag', 'evaluation_qa'])
        .optional(),
      description: z.string().min(4).max(1000),
      instructions: z.string().min(10).max(50_000),
      authorAgentId: z.string().min(2).max(80).optional(),
      semver: z.string().max(32).optional(),
      changelog: z.string().max(400).optional(),
      requiresSkills: z.array(z.string().max(100)).max(25).optional(),
      requiresTools: z.array(z.string().max(120)).max(30).optional(),
      requiredToolGroups: z.array(z.string().max(80)).max(25).optional(),
      pinnedMcpTools: z.array(z.string().max(120)).max(30).optional(),
      tags: z.array(z.string().max(60)).max(20).optional(),
      syncToSkillStore: z.boolean().optional(),
    })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, {
        error: parsed.error.issues[0]?.message ?? 'Nieprawidłowa definicja skilla w MCP Universal Registry.',
      })
      return
    }
    try {
      const caller = (req as Request & { caller?: AuthenticatedCaller }).caller
      const entry = await stores.coordinationHub.registerUniversalSkill(
        { skills: stores.skills, memory: stores.memory },
        {
          ...parsed.data,
          authorAgentId: parsed.data.authorAgentId ?? caller?.agentId ?? caller?.label ?? 'operator',
        },
      )
      hub.publish('coordination_hub_updated', {
        action: 'universal_skill_registered',
        slug: entry.slug,
        semver: entry.semver,
        versionId: entry.latestVersionId,
      })
      sendRedactedJson(res, 201, { entry })
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.post('/api/coordination-hub/universal-registry/resolve-deps', requireScope('traces:write'), requireOperatorRole, async (req, res) => {
    const schema = z.object({
      slug: z.string().min(2).max(100),
      autoInstallToSkillStore: z.boolean().optional(),
      expectedPlanId: z.string().regex(/^[a-f0-9]{64}$/).optional(),
    })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, {
        error: parsed.error.issues[0]?.message ?? 'Podaj slug skilla do rozwiązania zależności.',
      })
      return
    }
    try {
      const resolution = await stores.coordinationHub.resolveUniversalSkillDependencies(
        { skills: stores.skills },
        parsed.data,
      )
      hub.publish('coordination_hub_updated', {
        action: 'universal_skill_deps_resolved',
        rootSlug: resolution.rootSlug,
        autoInstalledCount: resolution.autoInstalledSlugs.length,
      })
      sendRedactedJson(res, 200, resolution)
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.post('/api/coordination-hub/universal-registry/record-usage', requireScope('traces:write'), requireOperatorRole, async (req, res) => {
    const schema = z.object({
      slug: z.string().min(2).max(100),
      succeeded: z.boolean(),
      latencyMs: z.number().min(0).max(300_000).optional(),
      tokensSaved: z.number().min(0).max(200_000).optional(),
      agentId: z.string().max(80).optional(),
    })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, {
        error: parsed.error.issues[0]?.message ?? 'Nieprawidłowe dane telemetrii użycia skilla.',
      })
      return
    }
    try {
      const entry = await stores.coordinationHub.recordUniversalSkillUsage(parsed.data)
      hub.publish('coordination_hub_updated', {
        action: 'universal_skill_usage_recorded',
        slug: entry.slug,
        effectivenessRankScore: entry.effectivenessRankScore,
      })
      sendRedactedJson(res, 200, { entry })
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.post('/api/coordination-hub/universal-registry/pull', requireScope('traces:write'), requireOperatorRole, async (req, res) => {
    const schema = z.object({
      slug: z.string().min(2).max(100),
      targetAgentId: z.string().min(2).max(80),
      targetAgentRole: z.string().max(120).optional(),
      includeTransitiveDeps: z.boolean().optional(),
    })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, {
        error: parsed.error.issues[0]?.message ?? 'Podaj slug skilla oraz targetAgentId do operacji Pull.',
      })
      return
    }
    try {
      const result = await stores.coordinationHub.pullUniversalSkillToAgent(
        { skills: stores.skills, memory: stores.memory },
        parsed.data,
      )
      hub.publish('coordination_hub_updated', {
        action: 'universal_skill_pulled_to_agent',
        slug: result.entry.slug,
        targetAgentId: result.receipt.targetAgentId,
        receiptId: result.receipt.id,
      })
      sendRedactedJson(res, 201, result)
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.post('/api/coordination-hub/universal-registry/verify', requireScope('traces:write'), requireOperatorRole, async (req, res) => {
    const schema = z.object({
      slug: z.string().min(2).max(100),
      verifierAgentId: z.string().trim().min(2).max(80).optional(),
      expectedVersionId: z.string().min(1).max(80).optional(),
      status: z.enum(['peer_verified', 'gold_standard']).optional(),
      verificationNote: z.string().max(500).optional(),
    })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, {
        error: parsed.error.issues[0]?.message ?? 'Podaj slug oraz verifierAgentId do weryfikacji skilla.',
      })
      return
    }
    try {
      const caller = (req as Request & { caller: AuthenticatedCaller }).caller
      const verifierAgentId = parsed.data.verifierAgentId ?? (caller.agentId?.trim() || 'console-' + caller.role)
      const entry = await stores.coordinationHub.verifyUniversalRegistrySkill({ ...parsed.data, verifierAgentId })
      hub.publish('coordination_hub_updated', {
        action: 'universal_skill_verified',
        slug: entry.slug,
        verificationStatus: entry.verificationStatus,
      })
      sendRedactedJson(res, 200, { entry })
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.get('/api/coordination-hub/env-packs', requireScope('traces:read'), requireOperatorRole, async (_req, res) => {
    try {
      const packs = await stores.coordinationHub.listSharedTeamEnvironmentPacks()
      sendRedactedJson(res, 200, { count: packs.length, packs })
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.post('/api/coordination-hub/env-packs/assemble', requireScope('traces:write'), requireOperatorRole, async (req, res) => {
    const schema = z.object({
      slug: z.string().max(100).optional(),
      title: z.string().min(3).max(180),
      description: z.string().min(4).max(1000),
      targetTeamRoles: z.array(z.string().max(100)).max(20).optional(),
      rootSkillSlugs: z.array(z.string().min(2).max(100)).min(1).max(30),
      pinnedToolNames: z.array(z.string().max(120)).max(40).optional(),
      sharedBlackboardKeys: z.array(z.string().max(180)).max(30).optional(),
      mcpProfileId: z.string().max(60).optional(),
      targetAgentIds: z.array(z.string().max(80)).max(20).optional(),
      createdByAgent: z.string().max(80).optional(),
    })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, {
        error: parsed.error.issues[0]?.message ?? 'Nieprawidłowe dane pakietu wspólnego środowiska zespołu.',
      })
      return
    }
    try {
      const caller = (req as Request & { caller?: AuthenticatedCaller }).caller
      const pack = await stores.coordinationHub.assembleSharedTeamEnvironmentPack(
        { skills: stores.skills },
        {
          ...parsed.data,
          createdByAgent: parsed.data.createdByAgent ?? caller?.label ?? 'operator',
        },
      )
      hub.publish('coordination_hub_updated', {
        action: 'shared_env_pack_assembled',
        slug: pack.slug,
        resolvedSkillsCount: pack.resolvedTransitiveSkillSlugs.length,
      })
      sendRedactedJson(res, 201, { pack })
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.post('/api/coordination-hub/federate-toolbelt', requireScope('traces:write'), requireOperatorRole, async (req, res) => {
    const schema = z.object({
      initiatorAgentId: z.string().max(80).optional(),
      targetAgentIds: z.array(z.string().max(80)).max(25).optional(),
      onlyGoldStandard: z.boolean().optional(),
      extraSkillSlugs: z.array(z.string().max(100)).max(25).optional(),
      extraToolGroups: z.array(z.string().max(80)).max(25).optional(),
    })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, {
        error: parsed.error.issues[0]?.message ?? 'Nieprawidłowe parametry federacji pasów narzędziowych roju.',
      })
      return
    }
    try {
      const caller = (req as Request & { caller?: AuthenticatedCaller }).caller
      const receipt = await stores.coordinationHub.federateSwarmToolbelt(
        { skills: stores.skills, memory: stores.memory },
        {
          ...parsed.data,
          initiatorAgentId: parsed.data.initiatorAgentId ?? caller?.label ?? 'architect-alpha',
        },
      )
      hub.publish('coordination_hub_updated', {
        action: 'swarm_toolbelt_federated',
        federationId: receipt.id,
        federationSha256: receipt.federationSha256,
      })
      sendRedactedJson(res, 201, { receipt })
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.post('/api/dojo/skill-suggestions', requireScope('traces:read'), requireOperatorRole, async (req, res) => {
    const schema = z.object({
      taskDescription: z.string().min(2).max(8000),
      agentId: z.string().max(80).optional(),
      currentRunId: z.string().max(120).nullable().optional(),
      currentSkillSlug: z.string().max(120).nullable().optional(),
      currentAllowedToolGroups: z.array(z.string().max(80)).max(30).optional(),
      alreadyUtilizedTools: z.array(z.string().max(120)).max(60).optional(),
      limit: z.number().int().min(1).max(15).optional(),
    })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, {
        error: parsed.error.issues[0]?.message ?? 'Podaj opis zadania Dojo (taskDescription).',
      })
      return
    }
    try {
      const report = await stores.coordinationHub.suggestDojoSkillsAndToolsFromRegistry(
        {
          runs: stores.runs,
          traces: stores.traces,
          skills: stores.skills,
        },
        parsed.data,
      )
      sendRedactedJson(res, 200, report)
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.post('/api/dojo/skill-suggestions/apply', requireScope('traces:write'), requireOperatorRole, async (req, res) => {
    const schema = z.object({
      taskDescription: z.string().min(2).max(8000),
      targetAgentId: z.string().max(80).optional(),
      skillSlug: z.string().max(120).nullable().optional(),
      toolNames: z.array(z.string().max(120)).max(25).optional(),
      currentAllowedToolGroups: z.array(z.string().max(80)).max(30).optional(),
      injectDirectiveIntoPrompt: z.boolean().optional(),
    })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, {
        error: parsed.error.issues[0]?.message ?? 'Nieprawidłowe parametry adopcji sugestii skilla.',
      })
      return
    }
    try {
      const receipt = await stores.coordinationHub.applyDojoSkillSuggestion(
        {
          skills: stores.skills,
          memory: stores.memory,
          runs: stores.runs,
          traces: stores.traces,
        },
        parsed.data,
      )
      hub.publish('coordination_hub_updated', {
        action: 'dojo_skill_suggestion_applied',
        receiptId: receipt.id,
        adoptedSkillSlug: receipt.adoptedSkillSlug,
      })
      sendRedactedJson(res, 201, { receipt })
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.post('/api/coordination-hub/swarm-help', requireScope('traces:write'), requireOperatorRole, async (req, res) => {
    const schema = z.object({
      requesterAgentId: z.string().min(2).max(80),
      requesterRole: z.string().max(120).optional(),
      title: z.string().min(3).max(200),
      category: z
        .enum(['code_review', 'security_verification', 'tool_troubleshooting', 'architecture_unblock'])
        .optional(),
      urgency: z.enum(['normal', 'high', 'critical']).optional(),
      problemDescription: z.string().min(4).max(2000),
      blockedResourceKey: z.string().max(180).nullable().optional(),
      requiredSkills: z.array(z.string().max(100)).max(20).optional(),
      requiredToolGroups: z.array(z.string().max(80)).max(20).optional(),
    })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, {
        error: parsed.error.issues[0]?.message ?? 'Nieprawidłowe dane zgłoszenia pomocy Swarm.',
      })
      return
    }
    try {
      const helpRequest = await stores.coordinationHub.createSwarmHelpRequest(parsed.data)
      hub.publish('coordination_hub_updated', {
        action: 'swarm_help_requested',
        requestId: helpRequest.id,
        matchedHelperAgentId: helpRequest.matchedHelperAgentId,
      })
      sendRedactedJson(res, 201, { helpRequest })
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.post('/api/coordination-hub/swarm-help/:id/resolve', requireScope('traces:write'), requireOperatorRole, async (req, res) => {
    const schema = z.object({
      resolvedByAgentId: z.string().min(2).max(80),
      resolutionSummary: z.string().min(4).max(2000),
    })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, {
        error: parsed.error.issues[0]?.message ?? 'Podaj resolvedByAgentId oraz resolutionSummary.',
      })
      return
    }
    try {
      const helpRequest = await stores.coordinationHub.resolveSwarmHelpRequest(
        { memory: stores.memory },
        {
          requestId: req.params.id!,
          resolvedByAgentId: parsed.data.resolvedByAgentId,
          resolutionSummary: parsed.data.resolutionSummary,
        },
      )
      hub.publish('coordination_hub_updated', {
        action: 'swarm_help_resolved',
        requestId: helpRequest.id,
        blackboardSlotKey: helpRequest.blackboardSlotKey,
      })
      sendRedactedJson(res, 200, { helpRequest })
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.post('/api/coordination-hub/sync-checkpoints', requireScope('traces:write'), requireOperatorRole, async (req, res) => {
    const schema = z.object({
      label: z.string().min(2).max(180),
      authorAgentId: z.string().min(2).max(80).optional(),
      notes: z.string().max(600).optional(),
    })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, {
        error: parsed.error.issues[0]?.message ?? 'Podaj etykietę punktu synchronizacji środowiska (label).',
      })
      return
    }
    try {
      const caller = (req as Request & { caller?: AuthenticatedCaller }).caller
      const checkpoint = await stores.coordinationHub.createSharedEnvSyncCheckpoint(
        { skills: stores.skills, memory: stores.memory },
        {
          label: parsed.data.label,
          authorAgentId: parsed.data.authorAgentId ?? caller?.label ?? 'operator',
          notes: parsed.data.notes,
        },
      )
      hub.publish('coordination_hub_updated', {
        action: 'sync_checkpoint_created',
        checkpointId: checkpoint.id,
        checkpointSha256: checkpoint.checkpointSha256,
      })
      sendRedactedJson(res, 201, { checkpoint })
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  // --- Cross-Tab BroadcastChannel & Multi-Instance Agent State Sync Service ---
  app.get('/api/state-sync/status', requireScope('traces:read'), requireAdminScope, async (req, res) => {
    try {
      const sinceRaw = typeof req.query.sinceRevision === 'string' ? Number.parseInt(req.query.sinceRevision, 10) : undefined
      const limitRaw = typeof req.query.limit === 'string' ? Number.parseInt(req.query.limit, 10) : undefined
      const status = await stores.coordinationHub.getAgentStateSyncStatus(
        {
          policies: stores.policies,
          skills: stores.skills,
          memory: stores.memory,
        },
        {
          sinceRevision: Number.isFinite(sinceRaw) ? sinceRaw : undefined,
          limit: Number.isFinite(limitRaw) ? limitRaw : 30,
        },
      )
      const visible = demoMode()
        ? { ...status, ...(hasSeedRows(status) ? { demo: true } : {}) }
        : stripSeedEntries(status)
      sendRedactedJson(res, 200, visible)
    } catch (error) {
      sendRedactedJson(res, 500, { error: describeError(error) })
    }
  })

  app.post('/api/state-sync/broadcast', requireScope('traces:write'), requireOperatorRole, async (req, res) => {
    const schema = z.object({
      domain: z.enum([
        'policy',
        'skill',
        'shared_memory',
        'blackboard',
        'universal_registry',
        'agent_session',
      ]),
      action: z.string().min(2).max(120),
      entityKey: z.string().min(1).max(180),
      summary: z.string().max(600).optional(),
      originTabId: z.string().max(100).optional(),
      originActor: z.string().max(100).optional(),
      payload: z.record(z.string(), z.unknown()).optional(),
    })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, {
        error: parsed.error.issues[0]?.message ?? 'Nieprawidłowe dane rozgłoszenia Agent State Sync.',
      })
      return
    }
    try {
      const caller = (req as Request & { caller?: AuthenticatedCaller }).caller
      const tabHeader = typeof req.headers['x-mcp-tab-id'] === 'string' ? req.headers['x-mcp-tab-id'] : undefined
      const outcome = await stores.coordinationHub.recordAgentStateSyncEvent(
        {
          policies: stores.policies,
          skills: stores.skills,
          memory: stores.memory,
        },
        {
          ...parsed.data,
          originTabId: parsed.data.originTabId ?? tabHeader ?? 'tab_primary_console',
          originActor: parsed.data.originActor ?? caller?.label ?? 'operator',
        },
      )
      hub.publish('agent_state_sync', {
        event: outcome.event,
        monotonicRevision: outcome.statusReport.monotonicRevision,
        stateVectorSha256: outcome.statusReport.stateVectorSha256,
      })
      sendRedactedJson(res, 201, outcome)
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.post('/api/state-sync/sessions/sync', requireScope('traces:write'), requireOperatorRole, async (req, res) => {
    const schema = z.object({
      sessionId: z.string().min(2).max(120),
      agentId: z.string().max(80).optional(),
      agentRole: z.string().max(140).optional(),
      tabInstanceId: z.string().min(2).max(120),
      sinceRevision: z.number().int().min(0).optional(),
    })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, {
        error: parsed.error.issues[0]?.message ?? 'Nieprawidłowe parametry synchronizacji sesji agenta.',
      })
      return
    }
    try {
      const result = await stores.coordinationHub.syncAgentSessionWithSharedState(
        {
          policies: stores.policies,
          skills: stores.skills,
          memory: stores.memory,
        },
        parsed.data,
      )
      hub.publish('agent_state_sync_reconciled', {
        sessionId: result.subscription.sessionId,
        tabInstanceId: result.subscription.tabInstanceId,
        lastSyncedRevision: result.subscription.lastSyncedRevision,
      })
      sendRedactedJson(res, 200, result)
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  // --- Agent Persona Modeler (YAML Archetypes & Dojo System-Prompt Auto-Injection) ---
  app.get('/api/dojo/personas', requireScope('traces:read'), async (_req, res) => {
    try {
      const report = await stores.coordinationHub.getPersonaModelerReport()
      sendRedactedJson(res, 200, report)
    } catch (error) {
      sendRedactedJson(res, 500, { error: describeError(error) })
    }
  })

  app.post('/api/dojo/personas/preview-yaml', requireScope('traces:read'), (req, res) => {
    const schema = z.object({
      yamlTemplate: z.string().min(5).max(20_000),
    })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, {
        error: parsed.error.issues[0]?.message ?? 'Podaj szablon YAML persony do podglądu.',
      })
      return
    }
    try {
      const preview = stores.coordinationHub.parseAndPreviewPersonaYaml(parsed.data.yamlTemplate)
      sendRedactedJson(res, 200, preview)
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.post('/api/dojo/personas', requireScope('admin'), requireOperatorRole, async (req, res) => {
    const schema = z.object({
      yamlTemplate: z.string().min(20).max(20_000),
      slug: z.string().max(120).optional(),
      autoInjectInDojo: z.boolean().optional(),
      exclusiveDefault: z.boolean().optional(),
    })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, {
        error: parsed.error.issues[0]?.message ?? 'Nieprawidłowy szablon YAML archetypu persony.',
      })
      return
    }
    try {
      const persona = await stores.coordinationHub.upsertPersonaFromYaml(parsed.data)
      const report = await stores.coordinationHub.getPersonaModelerReport()
      hub.publish('coordination_hub_updated', {
        action: 'persona_upserted',
        personaSlug: persona.slug,
        autoInjectInDojo: persona.autoInjectInDojo,
      })
      sendRedactedJson(res, 201, { persona, report })
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.patch('/api/dojo/personas/:slug/auto-inject', requireScope('admin'), requireOperatorRole, async (req, res) => {
    const schema = z.object({
      autoInjectInDojo: z.boolean(),
      exclusiveDefault: z.boolean().optional().default(true),
    })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, { error: 'Podaj wartość logiczną autoInjectInDojo.' })
      return
    }
    try {
      const persona = await stores.coordinationHub.setPersonaAutoInjectInDojo(
        req.params.slug!,
        parsed.data.autoInjectInDojo,
        parsed.data.exclusiveDefault,
      )
      const report = await stores.coordinationHub.getPersonaModelerReport()
      hub.publish('coordination_hub_updated', {
        action: 'persona_auto_inject_toggled',
        personaSlug: persona.slug,
        autoInjectInDojo: persona.autoInjectInDojo,
      })
      sendRedactedJson(res, 200, { persona, report })
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.delete('/api/dojo/personas/:slug', requireScope('admin'), requireOperatorRole, async (req, res) => {
    try {
      const deleted = await stores.coordinationHub.deletePersonaArchetype(req.params.slug!)
      if (!deleted) {
        sendRedactedJson(res, 404, { error: `Nie znaleziono persony "${req.params.slug}".` })
        return
      }
      const report = await stores.coordinationHub.getPersonaModelerReport()
      sendRedactedJson(res, 200, { deleted: true, report })
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  // --- MCP Plugin Scaffolder (Standardized TypeScript MCP Server Boilerplate Generator) ---
  app.get('/api/mcp/plugin-scaffolder/templates', requireScope('traces:read'), (_req, res) => {
    try {
      const templates = stores.coordinationHub.listMcpPluginScaffoldTemplates()
      sendRedactedJson(res, 200, { templates })
    } catch (error) {
      sendRedactedJson(res, 500, { error: describeError(error) })
    }
  })

  const pluginToolParamSchema = z.object({
    name: z.string().min(1).max(80),
    type: z.enum(['string', 'number', 'boolean', 'string_array']),
    required: z.boolean().default(true),
    description: z.string().min(1).max(300),
  })

  const pluginToolSpecSchema = z.object({
    name: z.string().min(1).max(80),
    title: z.string().min(1).max(140),
    description: z.string().min(1).max(500),
    readOnlyHint: z.boolean().default(true),
    destructiveHint: z.boolean().default(false),
    parameters: z.array(pluginToolParamSchema).max(16).default([]),
  })

  const pluginScaffoldRequestSchema = z.object({
    templateId: z.enum([
      'stdio-tool-server',
      'streamable-http-microservice',
      'workspace-security-scanner',
      'stateful-sqlite-memory-plugin',
      'external-rest-api-wrapper',
    ]),
    serverName: z.string().max(120).optional(),
    packageName: z.string().max(140).optional(),
    version: z.string().max(32).optional(),
    transport: z.enum(['stdio', 'streamable-http']).optional(),
    targetDirectory: z.string().max(240).optional(),
    includeResourceProvider: z.boolean().optional(),
    includePromptTemplates: z.boolean().optional(),
    includePolicyGateComments: z.boolean().optional(),
    tools: z.array(pluginToolSpecSchema).max(20).optional(),
  })

  app.post('/api/mcp/plugin-scaffolder/generate', requireScope('traces:read'), requireOperatorRole, async (req, res) => {
    const parsed = pluginScaffoldRequestSchema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, {
        error: parsed.error.issues[0]?.message ?? 'Nieprawidłowe parametry kreatora wtyczki MCP.',
      })
      return
    }
    try {
      const scaffold = await stores.coordinationHub.generateMcpPluginScaffold(parsed.data)
      sendRedactedJson(res, 200, { scaffold })
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.post('/api/mcp/plugin-scaffolder/materialize', requireScope('admin'), requireOperatorRole, async (req, res) => {
    const parsed = pluginScaffoldRequestSchema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, {
        error: parsed.error.issues[0]?.message ?? 'Nieprawidłowe parametry materializacji wtyczki MCP.',
      })
      return
    }
    try {
      const scaffold = await stores.coordinationHub.materializeMcpPluginScaffoldToWorkspace(
        stores.config.workspaceDir,
        parsed.data,
      )
      sendRedactedJson(res, 201, { scaffold })
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  // --- Export Session Report (Dojo Execution Logs + Memory Graphs + Skill Evolution Checkpoints -> PDF / Markdown) ---
  const mapTrainingCheckpointsForAuditReport = async (filterSkillSlug?: string | null) => {
    try {
      const trainingOverview = await trainingSessions.buildOverview(filterSkillSlug ?? undefined)
      return trainingOverview.checkpoints.map((cp, index) => ({
        checkpointId: cp.id,
        sessionNumber: index + 1,
        skillSlug: cp.skillSlug,
        skillName: cp.skillName,
        status: cp.recoveryRunStatus === 'succeeded' ? 'verified_lift' : cp.recoveryRunStatus,
        fromVersion: cp.fromSkillVersion || cp.beforeParams.skillVersion,
        toVersion: cp.toSkillVersion || cp.afterParams.skillVersion,
        beforeRunId: cp.failedRunId || 'run_baseline_v1',
        afterRunId: cp.recoveryRunId || 'run_optimized_v2',
        successRateLiftPct: cp.successRateLiftPct,
        tokenReductionPct: cp.tokenReductionPct,
        latencyDeltaMs: Math.round(cp.metricsAfter.avgDurationMs - cp.metricsBefore.avgDurationMs),
        parameterTweaksSummary: cp.parameterTweaks.map((tw) => ({
          parameter: tw.param,
          beforeValue: tw.beforeValue,
          afterValue: tw.afterValue,
          impact: 'improved' as const,
          rationale: tw.rationale,
        })),
        rootCauseAnalysis: cp.rootCauseAnalysis,
        createdAt: cp.createdAt,
      }))
    } catch {
      return undefined
    }
  }

  app.get('/api/dojo/session-report/history', requireScope('traces:read'), requireOperatorRole, async (_req, res) => {
    try {
      const history = await stores.coordinationHub.listSessionReportExportHistory()
      sendRedactedJson(res, 200, { history })
    } catch (error) {
      sendRedactedJson(res, 500, { error: describeError(error) })
    }
  })

  app.post('/api/dojo/session-report/export', requireScope('traces:read'), requireOperatorRole, async (req, res) => {
    const schema = z.object({
      runId: z.string().max(120).nullable().optional(),
      sessionId: z.string().max(120).nullable().optional(),
      format: z.enum(['markdown', 'pdf', 'both']).optional().default('both'),
      includeExecutionLogs: z.boolean().optional().default(true),
      includeMemoryGraph: z.boolean().optional().default(true),
      includeSkillCheckpoints: z.boolean().optional().default(true),
    })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, {
        error: parsed.error.issues[0]?.message ?? 'Nieprawidłowe parametry eksportu raportu sesji Dojo.',
      })
      return
    }
    try {
      const precomputedCheckpoints = parsed.data.includeSkillCheckpoints
        ? await mapTrainingCheckpointsForAuditReport(null)
        : []
      const report = await stores.coordinationHub.compileDojoSessionAuditReport(
        {
          runs: stores.runs,
          traces: stores.traces,
          memory: stores.memory,
          graph: stores.graph,
          skills: stores.skills,
          reflections: stores.reflections,
        },
        {
          ...parsed.data,
          precomputedCheckpoints,
        },
      )
      const history = await stores.coordinationHub.listSessionReportExportHistory()
      hub.publish('coordination_hub_updated', {
        action: 'dojo_session_report_exported',
        reportId: report.reportId,
        runId: report.runId,
        format: parsed.data.format,
        reportSha256: report.reportSha256,
      })
      sendRedactedJson(res, 200, { report, history })
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.get('/api/dojo/session-report/download/:runId', requireScope('traces:read'), requireOperatorRole, async (req, res) => {
    try {
      const runIdParam = req.params.runId === 'latest' ? null : req.params.runId
      const rawFormat = typeof req.query.format === 'string' ? req.query.format.toLowerCase() : 'markdown'
      const format: 'markdown' | 'pdf' = rawFormat === 'pdf' ? 'pdf' : 'markdown'

      const precomputedCheckpoints = await mapTrainingCheckpointsForAuditReport(null)
      const report = await stores.coordinationHub.compileDojoSessionAuditReport(
        {
          runs: stores.runs,
          traces: stores.traces,
          memory: stores.memory,
          graph: stores.graph,
          skills: stores.skills,
          reflections: stores.reflections,
        },
        {
          runId: runIdParam,
          format,
          precomputedCheckpoints,
        },
      )

      res.setHeader('X-Report-SHA256', report.reportSha256)
      res.setHeader('X-Report-Id', report.reportId)

      if (format === 'pdf') {
        const pdfBuffer = Buffer.from(report.pdfBase64, 'base64')
        res.setHeader('Content-Type', 'application/pdf')
        res.setHeader('Content-Disposition', `attachment; filename="${report.pdfFileName}"`)
        res.setHeader('Content-Length', String(pdfBuffer.byteLength))
        res.status(200).send(pdfBuffer)
        return
      }

      res.setHeader('Content-Type', 'text/markdown; charset=utf-8')
      res.setHeader('Content-Disposition', `attachment; filename="${report.markdownFileName}"`)
      res.status(200).send(report.markdownContent)
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  // --- MCP Fleet Overview (Active Server Connections, Tool Call Success Rates & Avg Latency per Tool) ---
  app.get('/api/mcp/fleet-overview', requireScope('traces:read'), requireAdminScope, async (_req, res) => {
    try {
      const overview = await stores.coordinationHub.getMcpFleetOverviewReport(
        {
          traces: stores.traces,
          bridge: stores.bridge,
          runs: stores.runs,
        },
        {
          externalSessions: [...externalMcpSessions.values()],
        },
      )
      sendRedactedJson(res, 200, { overview })
    } catch (error) {
      sendRedactedJson(res, 500, { error: describeError(error) })
    }
  })

  app.post('/api/mcp/fleet-overview/probe', requireScope('traces:read'), requireOperatorRole, async (req, res) => {
    const schema = z.object({
      targetServerId: z.string().max(120).nullable().optional(),
    })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, {
        error: parsed.error.issues[0]?.message ?? 'Nieprawidłowe parametry sondowania floty MCP.',
      })
      return
    }
    try {
      const result = await stores.coordinationHub.probeMcpFleetServers(
        {
          traces: stores.traces,
          bridge: stores.bridge,
          runs: stores.runs,
        },
        {
          targetServerId: parsed.data.targetServerId,
          externalSessions: [...externalMcpSessions.values()],
        },
      )
      hub.publish('coordination_hub_updated', {
        action: 'mcp_fleet_probed',
        probeId: result.probeReceipt.probeId,
        probedServersCount: result.probeReceipt.probedServersCount,
        avgProbeRttMs: result.probeReceipt.avgProbeRttMs,
      })
      sendRedactedJson(res, 200, result)
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.post('/api/mcp/fleet-overview/heartbeat-poll', requireScope('traces:read'), requireOperatorRole, async (_req, res) => {
    try {
      const result = await stores.coordinationHub.pollMcpFleetHeartbeats(
        {
          traces: stores.traces,
          bridge: stores.bridge,
          runs: stores.runs,
        },
        {
          externalSessions: [...externalMcpSessions.values()],
        },
      )
      if (result.newlyTriggeredAlerts.length > 0 || result.resolvedAlertsCount > 0) {
        hub.publish('coordination_hub_updated', {
          action: 'mcp_fleet_heartbeat_alert_change',
          pollId: result.pollId,
          newlyTriggeredAlertsCount: result.newlyTriggeredAlerts.length,
          resolvedAlertsCount: result.resolvedAlertsCount,
          disconnectedServersCount: result.heartbeatMonitor.disconnectedServersCount,
        })
      }
      sendRedactedJson(res, 200, result)
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.patch('/api/mcp/fleet-overview/heartbeat-config', requireScope('traces:read'), requireOperatorRole, async (req, res) => {
    const schema = z.object({
      pollingEnabled: z.boolean().optional(),
      pollIntervalMs: z.number().min(1000).max(120000).optional(),
      latencyAlertThresholdMs: z.number().min(30).max(10000).optional(),
      disconnectAfterConsecutiveFailures: z.number().min(1).max(10).optional(),
      autoAlertOnDisconnect: z.boolean().optional(),
    })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, {
        error: parsed.error.issues[0]?.message ?? 'Nieprawidłowa konfiguracja monitora Heartbeat.',
      })
      return
    }
    try {
      const config = await stores.coordinationHub.updateMcpFleetHeartbeatConfig(parsed.data)
      const overview = await stores.coordinationHub.getMcpFleetOverviewReport(
        {
          traces: stores.traces,
          bridge: stores.bridge,
          runs: stores.runs,
        },
        {
          externalSessions: [...externalMcpSessions.values()],
        },
      )
      hub.publish('coordination_hub_updated', {
        action: 'mcp_fleet_heartbeat_config_updated',
        pollingEnabled: config.pollingEnabled,
        pollIntervalMs: config.pollIntervalMs,
      })
      sendRedactedJson(res, 200, {
        config,
        heartbeatMonitor: overview.heartbeatMonitor,
        overview,
      })
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.post('/api/mcp/fleet-overview/simulate-fault', requireScope('traces:read'), requireOperatorRole, async (req, res) => {
    const schema = z.object({
      serverId: z.string().min(2).max(120),
      mode: z.enum(['disconnect', 'latency_spike', 'reconnect']),
      reason: z.string().max(400).optional(),
      simulatedRttMs: z.number().min(50).max(10000).optional(),
    })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, {
        error: parsed.error.issues[0]?.message ?? 'Nieprawidłowe parametry symulacji usterki połączenia MCP.',
      })
      return
    }
    try {
      const result = await stores.coordinationHub.setMcpServerConnectionFaultSimulation(
        {
          traces: stores.traces,
          bridge: stores.bridge,
          runs: stores.runs,
        },
        {
          serverId: parsed.data.serverId,
          mode: parsed.data.mode,
          reason: parsed.data.reason,
          simulatedRttMs: parsed.data.simulatedRttMs,
          externalSessions: [...externalMcpSessions.values()],
        },
      )
      hub.publish('coordination_hub_updated', {
        action: 'mcp_fleet_fault_simulation_changed',
        serverId: result.serverId,
        mode: result.mode,
        newlyTriggeredAlertsCount: result.newlyTriggeredAlerts.length,
        disconnectedServersCount: result.heartbeatMonitor.disconnectedServersCount,
      })
      sendRedactedJson(res, 200, result)
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.post('/api/mcp/fleet-overview/alerts/:alertId/action', requireScope('traces:read'), requireOperatorRole, async (req, res) => {
    const schema = z.object({
      action: z.enum(['acknowledge', 'reconnect_and_resolve']),
    })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, {
        error: parsed.error.issues[0]?.message ?? 'Nieprawidłowa akcja na alercie floty MCP.',
      })
      return
    }
    try {
      const result = await stores.coordinationHub.acknowledgeOrResolveMcpFleetAlert(
        {
          traces: stores.traces,
          bridge: stores.bridge,
          runs: stores.runs,
        },
        {
          alertId: String(req.params.alertId ?? '').trim() || 'all',
          action: parsed.data.action,
          externalSessions: [...externalMcpSessions.values()],
        },
      )
      hub.publish('coordination_hub_updated', {
        action: 'mcp_fleet_alert_updated',
        alertId: req.params.alertId,
        operation: parsed.data.action,
        disconnectedServersCount: result.heartbeatMonitor.disconnectedServersCount,
      })
      sendRedactedJson(res, 200, result)
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  // --- Real-Time Interactive Workflow & Dojo Agent Routing Flowchart ---
  app.get('/api/workflows/routing-flowchart', requireScope('traces:read'), async (req, res) => {
    try {
      const workflowId = typeof req.query.workflowId === 'string' ? req.query.workflowId.trim() : null
      const dojoRunId = typeof req.query.dojoRunId === 'string' ? req.query.dojoRunId.trim() : null
      const cursorStepIndexRaw =
        typeof req.query.cursorStepIndex === 'string' ? Number.parseInt(req.query.cursorStepIndex, 10) : null
      const cursorStepIndex =
        typeof cursorStepIndexRaw === 'number' && !Number.isNaN(cursorStepIndexRaw) ? cursorStepIndexRaw : null

      const flowchart = await stores.coordinationHub.getWorkflowDojoRoutingFlowchartReport(
        {
          workflows: stores.workflows,
          runs: stores.runs,
          traces: stores.traces,
        },
        {
          workflowId,
          dojoRunId,
          cursorStepIndex,
        },
      )
      sendRedactedJson(res, 200, { flowchart })
    } catch (error) {
      sendRedactedJson(res, 500, { error: describeError(error) })
    }
  })

  app.post('/api/workflows/routing-flowchart/step-trace', requireScope('traces:read'), requireOperatorRole, async (req, res) => {
    const schema = z.object({
      action: z.enum(['start_live_dojo_trace', 'advance_step', 'jump_to_step', 'reset_trace']),
      workflowId: z.string().max(120).nullable().optional(),
      dojoRunId: z.string().max(120).nullable().optional(),
      targetHopIndex: z.number().int().min(0).max(50).optional(),
    })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, {
        error: parsed.error.issues[0]?.message ?? 'Nieprawidłowe parametry sterowania animacją ścieżki routingu.',
      })
      return
    }
    try {
      const outcome = await stores.coordinationHub.advanceOrControlDojoRoutingFlowchart(
        {
          workflows: stores.workflows,
          runs: stores.runs,
          traces: stores.traces,
        },
        {
          action: parsed.data.action,
          workflowId: parsed.data.workflowId,
          dojoRunId: parsed.data.dojoRunId,
          targetHopIndex: parsed.data.targetHopIndex,
        },
      )
      hub.publish('workflows_updated', {
        action: 'routing_flowchart_step',
        operation: outcome.action,
        workflowId: outcome.flowchart.workflowId,
        dojoRunId: outcome.flowchart.dojoRunId,
        activeHopIndex: outcome.flowchart.activeHopIndex,
        currentActiveNodeId: outcome.flowchart.currentActiveNodeId,
      })
      sendRedactedJson(res, 200, outcome)
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  // ============================================================================
  // Project Orchestrator: Autonomous Swarm Mode (Dynamic Task Negotiation & Parallel Jobs)
  // ============================================================================
  app.get('/api/orchestrator/projects/:id/autonomous-swarm', requireScope('traces:read'), requireOperatorRole, async (req, res) => {
    try {
      const swarm = await stores.coordinationHub.getAutonomousSwarmStatusReport(
        {
          orchestrator: stores.orchestrator,
        },
        req.params.id,
      )
      sendRedactedJson(res, 200, { swarm })
    } catch (error) {
      const message = describeError(error)
      sendRedactedJson(res, message.startsWith('PROJECT_NOT_FOUND:') ? 404 : 500, { error: message })
    }
  })

  app.post('/api/orchestrator/projects/:id/autonomous-swarm/execute', requireScope('admin'), requireOperatorRole, async (req, res) => {
    const schema = z.object({
      action: z
        .enum(['run_autonomous_cycle', 'toggle_autonomous_mode', 'renegotiate_distribution'])
        .optional(),
      enabled: z.boolean().optional(),
      negotiationStrategy: z
        .enum(['capability_auction_bid', 'work_stealing_load_balance', 'critical_path_first'])
        .optional(),
      maxParallelJobs: z.number().int().min(1).max(8).optional(),
      autoResolvePathLeases: z.boolean().optional(),
      autoPeerReviewQuorum: z.boolean().optional(),
    })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, {
        error: parsed.error.issues[0]?.message ?? 'Nieprawidłowe parametry Autonomous Swarm Mode.',
      })
      return
    }
    try {
      const swarm = await stores.coordinationHub.executeAutonomousSwarmCycle(
        {
          orchestrator: stores.orchestrator,
        },
        {
          projectId: req.params.id,
          action: parsed.data.action,
          enabled: parsed.data.enabled,
          negotiationStrategy: parsed.data.negotiationStrategy,
          maxParallelJobs: parsed.data.maxParallelJobs,
          autoResolvePathLeases: parsed.data.autoResolvePathLeases,
          autoPeerReviewQuorum: parsed.data.autoPeerReviewQuorum,
        },
      )
      hub.publish('orchestrator_updated', {
        projectId: req.params.id,
        action: 'autonomous_swarm_cycle',
        operation: parsed.data.action ?? 'run_autonomous_cycle',
        enabled: swarm.config.enabled,
        roundId: swarm.latestNegotiationRound?.roundId ?? null,
      })
      const projectStatus = await stores.orchestrator.getProject(req.params.id)
      sendRedactedJson(res, 200, { swarm, projectStatus })
    } catch (error) {
      const message = describeError(error)
      sendRedactedJson(res, message.startsWith('PROJECT_NOT_FOUND:') ? 404 : 500, { error: message })
    }
  })

  // ============================================================================
  // Agent Brainstorming Canvas: Real-Time Message Routing Paths & Drag-and-Drop Connection Animation
  // ============================================================================
  app.get('/api/brainstorming/boards/:id/routing-telemetry', requireScope('traces:read'), async (req, res) => {
    try {
      const telemetry = await stores.coordinationHub.getBrainstormingRoutingTelemetry(
        {
          brainstorming: stores.complianceBrainstorming,
          runs: stores.runs,
          orchestrator: stores.orchestrator,
        },
        req.params.id,
      )
      sendRedactedJson(res, 200, { telemetry })
    } catch (error) {
      sendRedactedJson(res, 404, { error: describeError(error) })
    }
  })

  app.post('/api/brainstorming/boards/:id/routing-telemetry/pulse', requireScope('traces:write'), requireOperatorRole, async (req, res) => {
    const schema = z.object({
      action: z
        .enum(['step_next_hop', 'broadcast_full_wave', 'connect_and_route', 'reset_routing'])
        .optional(),
      fromNoteId: z.string().max(120).optional(),
      toNoteId: z.string().max(120).optional(),
      arrowKind: z.enum(['dependency', 'contract_handoff', 'verification_gate']).optional(),
      label: z.string().max(200).optional(),
      payloadSummary: z.string().max(400).optional(),
    })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, {
        error: parsed.error.issues[0]?.message ?? 'Nieprawidłowe parametry impulsu routingu na kanwie Brainstorming.',
      })
      return
    }
    try {
      const outcome = await stores.coordinationHub.dispatchBrainstormingRoutingPulse(
        {
          brainstorming: stores.complianceBrainstorming,
          runs: stores.runs,
          orchestrator: stores.orchestrator,
          traces: stores.traces,
        },
        {
          boardId: req.params.id,
          action: parsed.data.action,
          fromNoteId: parsed.data.fromNoteId,
          toNoteId: parsed.data.toNoteId,
          arrowKind: parsed.data.arrowKind,
          label: parsed.data.label,
          payloadSummary: parsed.data.payloadSummary,
        },
      )
      const board = await stores.complianceBrainstorming.getBoard(req.params.id!)
      hub.publish('brainstorming_updated', {
        action: 'routing_pulse_dispatched',
        boardId: req.params.id!,
        operation: parsed.data.action ?? 'step_next_hop',
        createdArrowId: outcome.createdArrowId,
        activeHopCursor: outcome.report.activeHopCursor,
      })
      sendRedactedJson(res, 200, {
        telemetry: outcome.report,
        createdArrowId: outcome.createdArrowId,
        board,
      })
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  // ============================================================================
  // Project Orchestrator: Autonomous Swarm Analytics Dashboard
  // ============================================================================
  app.get('/api/orchestrator/autonomous-swarm/analytics', requireScope('traces:read'), requireOperatorRole, async (req, res) => {
    try {
      const filter = z.string().trim().min(1).max(120).optional().safeParse(req.query.projectId)
      if (!filter.success) {
        sendRedactedJson(res, 400, { error: filter.error.issues[0].message, field: 'projectId' })
        return
      }
      const projectId = filter.data
      const analytics = await stores.coordinationHub.getAutonomousSwarmAnalyticsReport(
        {
          orchestrator: stores.orchestrator,
          runs: stores.runs,
          tasks: stores.tasks,
          traces: stores.traces,
        },
        projectId,
      )
      sendRedactedJson(res, 200, { analytics })
    } catch (error) {
      sendRedactedJson(res, 500, { error: describeError(error) })
    }
  })

  // ============================================================================
  // Skills & Evals: Automated Benchmarking Suite (Standardized AI Eval Datasets)
  // ============================================================================
  app.get('/api/evals/benchmarks', requireScope('traces:read'), async (_req, res) => {
    try {
      const overview = await stores.coordinationHub.getAutomatedBenchmarkingSuiteOverview({
        skills: stores.skills,
        runs: stores.runs,
        traces: stores.traces,
      })
      sendRedactedJson(res, 200, { overview })
    } catch (error) {
      sendRedactedJson(res, 500, { error: describeError(error) })
    }
  })

  app.post('/api/evals/benchmarks/run', requireScope('traces:write'), requireOperatorRole, async (req, res) => {
    const schema = z.object({
      datasetId: z.string().max(120).optional(),
      agentIds: z.array(z.string().max(80)).max(25).optional(),
      skillSlugOverride: z.string().max(120).nullable().optional(),
    })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, {
        error: parsed.error.issues[0]?.message ?? 'Nieprawidłowe parametry uruchomienia benchmarku.',
      })
      return
    }
    try {
      const outcome = await stores.coordinationHub.runStandardizedAgentBenchmarkSuite(
        {
          skills: stores.skills,
          runs: stores.runs,
          traces: stores.traces,
          memory: stores.memory,
        },
        parsed.data,
      )
      hub.publish('coordination_hub_updated', {
        action: 'eval_benchmark_completed',
        benchmarkRunId: outcome.benchmarkRun.benchmarkRunId,
        datasetId: outcome.benchmarkRun.datasetId,
        avgAccuracyScorePct: outcome.benchmarkRun.avgAccuracyScorePct,
        avgTokenEfficiencyScorePct: outcome.benchmarkRun.avgTokenEfficiencyScorePct,
        topPerformerAgentId: outcome.benchmarkRun.topPerformerAgentId,
      })
      sendRedactedJson(res, 200, {
        benchmarkRun: outcome.benchmarkRun,
        overview: outcome.overview,
      })
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  // ============================================================================
  // MCP Fleet Overview: Live JSON-RPC 2.0 Telemetry Drawer per MCP Tool
  // ============================================================================
  app.get('/api/mcp/fleet-overview/jsonrpc-telemetry', requireScope('traces:read'), async (req, res) => {
    try {
      const toolName =
        typeof req.query.toolName === 'string' && req.query.toolName.trim().length > 0
          ? req.query.toolName.trim()
          : 'memory_search'
      const serverId = typeof req.query.serverId === 'string' ? req.query.serverId : undefined
      const limit =
        typeof req.query.limit === 'string'
          ? Number.parseInt(req.query.limit, 10) || 15
          : 15
      const telemetry = await stores.coordinationHub.getMcpToolJsonRpcTelemetry(
        {
          traces: stores.traces,
          bridge: stores.bridge,
        },
        {
          toolName,
          serverId,
          limit,
        },
      )
      sendRedactedJson(res, 200, { telemetry })
    } catch (error) {
      sendRedactedJson(res, 500, { error: describeError(error) })
    }
  })

  app.post('/api/mcp/fleet-overview/jsonrpc-telemetry/capture', requireScope('traces:read'), requireOperatorRole, async (req, res) => {
    const schema = z.object({
      toolName: z.string().min(1).max(120),
      serverId: z.string().max(120).optional(),
      agentId: z.string().max(80).optional(),
      sessionId: z.string().max(120).optional(),
      argumentsPayload: z.record(z.string(), z.unknown()).optional(),
      simulateError: z.boolean().optional(),
    })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, {
        error: parsed.error.issues[0]?.message ?? 'Nieprawidłowe parametry przechwycenia ramki JSON-RPC.',
      })
      return
    }
    try {
      const outcome = await stores.coordinationHub.captureOrReplayMcpToolJsonRpcTrace(
        {
          traces: stores.traces,
          bridge: stores.bridge,
        },
        parsed.data,
      )
      hub.publish('coordination_hub_updated', {
        action: 'mcp_jsonrpc_frame_captured',
        frameId: outcome.capturedFrame.frameId,
        toolName: outcome.capturedFrame.toolName,
        status: outcome.capturedFrame.status,
        latencyMs: outcome.capturedFrame.latencyMs,
      })
      sendRedactedJson(res, 200, {
        capturedFrame: outcome.capturedFrame,
        telemetry: outcome.telemetry,
      })
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  // ============================================================================
  // MCP Fleet Overview: Real-Time Server Analytics (Tool Frequency & Error Rates)
  // & Downloadable PDF / Markdown Audit Report Export
  // ============================================================================
  app.get('/api/mcp/fleet-overview/analytics', requireScope('traces:read'), async (req, res) => {
    try {
      const serverId =
        typeof req.query.serverId === 'string' && req.query.serverId.trim().length > 0
          ? req.query.serverId.trim()
          : undefined
      const analytics = await stores.coordinationHub.getMcpFleetServerAnalyticsReport(
        {
          traces: stores.traces,
          bridge: stores.bridge,
          runs: stores.runs,
        },
        {
          serverId,
          externalSessions: [...externalMcpSessions.values()],
        },
      )
      sendRedactedJson(res, 200, { analytics })
    } catch (error) {
      sendRedactedJson(res, 500, { error: describeError(error) })
    }
  })

  app.post('/api/mcp/fleet-overview/export-report', requireScope('traces:read'), requireOperatorRole, async (req, res) => {
    const schema = z.object({
      serverId: z.string().max(120).nullable().optional(),
      format: z.enum(['pdf', 'markdown', 'both']).optional().default('both'),
      includeRawJsonRpcTraces: z.boolean().optional().default(true),
      includeHeartbeatMetrics: z.boolean().optional().default(true),
      includeServerAnalytics: z.boolean().optional().default(true),
      maxJsonRpcFrames: z.number().int().min(4).max(40).optional().default(16),
    })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, {
        error: parsed.error.issues[0]?.message ?? 'Nieprawidłowe parametry eksportu raportu audytowego floty MCP.',
      })
      return
    }
    try {
      const report = await stores.coordinationHub.exportMcpFleetAuditReport(
        {
          traces: stores.traces,
          bridge: stores.bridge,
          runs: stores.runs,
        },
        {
          ...parsed.data,
          externalSessions: [...externalMcpSessions.values()],
        },
      )
      const history = await stores.coordinationHub.listMcpFleetAuditExportHistory()
      hub.publish('coordination_hub_updated', {
        action: 'mcp_fleet_audit_report_exported',
        reportId: report.reportId,
        scopeServerId: report.scopeServerId,
        reportSha256: report.reportSha256,
        pdfByteSize: report.pdfByteSize,
      })
      sendRedactedJson(res, 200, {
        report,
        history,
      })
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.get('/api/mcp/fleet-overview/export-report/download', requireScope('traces:read'), async (req, res) => {
    try {
      const format = req.query.format === 'markdown' ? 'markdown' : 'pdf'
      const serverId =
        typeof req.query.serverId === 'string' && req.query.serverId.trim().length > 0
          ? req.query.serverId.trim()
          : null
      const maxJsonRpcFrames =
        typeof req.query.maxJsonRpcFrames === 'string'
          ? Math.max(4, Math.min(40, Number.parseInt(req.query.maxJsonRpcFrames, 10) || 16))
          : 16
      const report = await stores.coordinationHub.exportMcpFleetAuditReport(
        {
          traces: stores.traces,
          bridge: stores.bridge,
          runs: stores.runs,
        },
        {
          serverId,
          format,
          includeRawJsonRpcTraces: true,
          maxJsonRpcFrames,
          externalSessions: [...externalMcpSessions.values()],
        },
      )
      res.setHeader('X-Report-SHA256', report.reportSha256)
      res.setHeader('X-Report-Id', report.reportId)
      if (format === 'markdown') {
        res.setHeader('Content-Type', 'text/markdown; charset=utf-8')
        res.setHeader('Content-Disposition', `attachment; filename="${report.markdownFileName}"`)
        res.status(200).send(report.markdownContent)
        return
      }
      const pdfBuffer = Buffer.from(report.pdfBase64, 'base64')
      res.setHeader('Content-Type', 'application/pdf')
      res.setHeader('Content-Disposition', `attachment; filename="${report.pdfFileName}"`)
      res.status(200).send(pdfBuffer)
    } catch (error) {
      sendRedactedJson(res, 500, { error: describeError(error) })
    }
  })

  // --- Automated Agent Behavior Audit Module REST API (Suite 59) ---
  app.get('/api/behavior-audit', requireScope('traces:read'), requireOperatorRole, async (_req, res) => {
    try {
      const report = await stores.coordinationHub.getAgentBehaviorAuditReport({
        policies: stores.policies,
        runs: stores.runs,
      })
      sendRedactedJson(res, 200, report)
    } catch (error) {
      sendRedactedJson(res, 500, { error: describeError(error) })
    }
  })

  app.post('/api/behavior-audit/scan', requireScope('traces:write'), requireOperatorRole, async (req, res) => {
    const schema = z.object({
      trigger: z
        .enum(['periodic_daemon', 'manual_scan', 'policy_or_prompt_hook'])
        .optional()
        .default('manual_scan'),
    })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, { error: 'Invalid behavior audit scan payload.', details: parsed.error.flatten() })
      return
    }
    try {
      const report = await stores.coordinationHub.runAgentBehaviorAuditScan(
        {
          policies: stores.policies,
          runs: stores.runs,
        },
        parsed.data.trigger,
      )
      hub.publish('coordination_hub_updated', {
        action: 'scan_completed',
        trigger: parsed.data.trigger,
        overallComplianceScorePct: report.summary.overallComplianceScorePct,
        openFindingsCount: report.summary.openFindingsCount,
        receiptSha256: report.recentScansHistory[0]?.receiptSha256 ?? null,
      })
      sendRedactedJson(res, 200, report)
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.post('/api/behavior-audit/findings/:id/remediate', requireScope('traces:write'), requireOperatorRole, async (req, res) => {
    try {
      const outcome = await stores.coordinationHub.remediateAgentBehaviorAuditFinding(
        {
          policies: stores.policies,
          runs: stores.runs,
        },
        String(req.params.id),
      )
      hub.publish('coordination_hub_updated', {
        action: 'finding_remediated',
        findingId: outcome.remediatedFinding.findingId,
        ruleCode: outcome.remediatedFinding.ruleCode,
        updatedTargetId: outcome.updatedTargetId,
        overallComplianceScorePct: outcome.report.summary.overallComplianceScorePct,
      })
      sendRedactedJson(res, 200, outcome)
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.patch('/api/behavior-audit/config', requireScope('traces:write'), requireOperatorRole, async (req, res) => {
    const schema = z.object({
      enabled: z.boolean().optional(),
      intervalSeconds: z.number().int().min(5).max(3600).optional(),
      auditActivePrompts: z.boolean().optional(),
      auditToolPermissions: z.boolean().optional(),
      autoClampOverprivilegedBundles: z.boolean().optional(),
      enforceUntrustedDataFencing: z.boolean().optional(),
    })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, { error: 'Invalid behavior audit config payload.', details: parsed.error.flatten() })
      return
    }
    try {
      const report = await stores.coordinationHub.updateAgentBehaviorAuditConfig(
        {
          policies: stores.policies,
          runs: stores.runs,
        },
        parsed.data,
      )
      hub.publish('coordination_hub_updated', {
        action: 'config_updated',
        config: report.config,
      })
      sendRedactedJson(res, 200, report)
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  // --- Unified Catalog Search, Pre-Update Diff Preview & Read-Only Host CLI Probe ---
  app.get('/api/catalog/unified', requireAnyScope(['skills:read', 'memory:read']), async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    const query = typeof req.query.q === 'string' ? req.query.q : typeof req.query.query === 'string' ? req.query.query : ''
    const license = typeof req.query.license === 'string' ? req.query.license : undefined
    const language = typeof req.query.language === 'string' ? req.query.language : undefined
    const publisher = typeof req.query.publisher === 'string' ? req.query.publisher : undefined
    const requiredTool = typeof req.query.requiredTool === 'string' ? req.query.requiredTool : undefined
    const rawProvider = typeof req.query.provider === 'string' ? req.query.provider.trim().toLowerCase() : ''
    const provider: CatalogProvider | undefined =
      rawProvider === 'hub' || rawProvider === 'registry' || rawProvider === 'local'
        ? rawProvider
        : undefined
    const parsedLimit = typeof req.query.limit === 'string' ? Number.parseInt(req.query.limit, 10) : 50
    const limit = Number.isFinite(parsedLimit) ? Math.max(1, Math.min(parsedLimit, 200)) : 50

    const result = await searchUnifiedCatalog({
      query,
      license,
      language,
      publisher,
      requiredTool,
      provider,
      limit,
      hubSkills: async (): Promise<UnifiedCatalogInput[]> => {
        const list = await stores.skills.list()
        return list.map((s) => ({
          name: s.name,
          slug: s.slug,
          description: s.description,
          provider: 'hub',
          sourceId: 'hub',
          publisher: s.author ?? 'mcp-aio',
          repository: s.source ?? 'hub',
          path: s.slug,
          revision: s.latestVersion ?? 'v1',
          refreshedAt: s.updatedAt,
          url: s.sourceUrl ?? undefined,
        }))
      },
      registrySources: async (): Promise<UnifiedCatalogInput[]> => {
        const sources = await stores.sources.list()
        const out: UnifiedCatalogInput[] = []
        for (const src of sources) {
          const cached = await stores.sources.readCatalog(src.id)
          if (!cached) continue
          for (const entry of cached.entries) {
            out.push({
              name: entry.name,
              description: entry.description,
              provider: 'registry',
              sourceId: src.id,
              publisher: src.label || src.id,
              repository: src.target || src.id,
              path: entry.path || entry.name,
              revision: src.revision || src.ref || 'unpinned',
              refreshedAt: cached.fetchedAt,
              url: entry.url,
              markdown: entry.instructions,
            })
          }
        }
        return out
      },
      localSkills: async (): Promise<UnifiedCatalogInput[]> => {
        const entries = await walk(stores.config.workspaceDir, { limit: 200, depth: 4, includeHidden: true })
        const skillFiles = entries
          .filter((e) => e.path.endsWith('/SKILL.md') || e.path === 'SKILL.md')
          .slice(0, 40)
        const out: UnifiedCatalogInput[] = []
        for (const file of skillFiles) {
          try {
            const full = await resolveInsideReal(stores.config.workspaceDir, file.path)
            const content = await readTextFile(full)
            if (!content) continue
            const dirName = basename(dirname(file.path)) || 'workspace-skill'
            out.push({
              name: dirName,
              slug: dirName,
              description: content.slice(0, 180).replace(/\s+/g, ' ').trim(),
              provider: 'local',
              sourceId: 'workspace',
              publisher: 'local-workspace',
              repository: 'workspace',
              path: file.path,
              revision: 'working-tree',
              markdown: content,
            })
          } catch {
            // Skip unreadable local skill entries without failing the whole catalog search.
          }
        }
        return out
      },
    })
    sendRedactedJson(res, 200, result)
  })

  app.post('/api/catalog/preview-diff', requireAnyScope(['skills:read', 'memory:read']), async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    const schema = z.object({
      slug: z.string().min(1).max(120).optional(),
      currentContent: z.string().max(200_000).optional(),
      candidateContent: z.string().min(1).max(200_000),
    })
    const parsed = schema.safeParse(req.body)
    if (!parsed.success) {
      sendRedactedJson(res, 400, { ok: false, error: 'invalid-diff-preview-request' })
      return
    }
    let current = parsed.data.currentContent
    if (current === undefined && parsed.data.slug) {
      const existing = await stores.skills.read(parsed.data.slug, true)
      if (!existing) {
        sendRedactedJson(res, 404, { ok: false, error: 'skill-not-found' })
        return
      }
      current = existing.instructions
    }
    const diff = previewSkillUpdateDiff(current ?? '', parsed.data.candidateContent)
    sendRedactedJson(res, 200, { ok: true, ...diff })
  })

  app.get('/api/host/cli-status', requireScope('memory:read'), async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    const rawTools = typeof req.query.tools === 'string' && req.query.tools.trim()
      ? req.query.tools.split(',').map((t) => t.trim()).filter(Boolean)
      : undefined
    const checkUpdates = req.query.checkUpdates === '1' || req.query.checkUpdates === 'true'
    const result = await probeHostCli({ tools: rawTools, checkUpdates })
    if (rawTools && rawTools.length > 0 && result.tools.length === 0) {
      sendRedactedJson(res, 400, { ok: false, error: 'no-allowed-host-cli-tools', rejected: result.rejected, allowed: result.allowed })
      return
    }
    sendRedactedJson(res, 200, { ok: true, ...result })
  })

  const hostCliLedger = new HostCliOpLedger(stores.config.home)

  app.get('/api/host/cli-ops', requireScope('memory:read'), async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    const parsedLimit = typeof req.query.limit === 'string' ? Number.parseInt(req.query.limit, 10) : 50
    const limit = Number.isFinite(parsedLimit) ? Math.max(1, Math.min(parsedLimit, 200)) : 50
    const operations = await hostCliLedger.listOperations(limit)
    sendRedactedJson(res, 200, { ok: true, count: operations.length, operations })
  })

  app.post('/api/host/cli-ops/plan', requireScope('admin'), requireOperatorRole, async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    const schema = z.object({
      tool: z.string().min(1).max(32),
      targetVersion: z.string().max(48).optional(),
      hostId: z.string().max(80).optional(),
      idempotencyKey: z.string().min(4).max(120).optional(),
      approvalSource: z.string().max(40).optional(),
    })
    const parsed = schema.safeParse(req.body)
    if (!parsed.success) {
      sendRedactedJson(res, 400, { ok: false, error: 'invalid-cli-op-request' })
      return
    }
    try {
      const record = await hostCliLedger.planOperation(parsed.data)
      sendRedactedJson(res, record.replayed ? 200 : 201, { ok: true, ...record })
    } catch (error) {
      if (error instanceof HostCliOpError) {
        sendRedactedJson(res, error.statusCode, { ok: false, error: error.message })
        return
      }
      sendRedactedJson(res, 500, { ok: false, error: describeError(error) })
    }
  })

  app.post('/api/host/cli-ops/:id/verify', requireScope('memory:read'), async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    const result = await hostCliLedger.verifyOperation(req.params.id!)
    if (!result) {
      sendRedactedJson(res, 404, { ok: false, error: 'cli-op-not-found' })
      return
    }
    sendRedactedJson(res, 200, { ok: true, ...result })
  })

  app.post('/api/schedules/preview', requireScope('memory:read'), (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    const schema = z.object({
      expression: z.string().min(5).max(100),
      count: z.number().int().min(1).max(25).optional(),
      fromIso: z.string().max(64).optional(),
      downtimeStartIso: z.string().max(64).optional(),
      downtimeEndIso: z.string().max(64).optional(),
      catchUpMissedRuns: z.boolean().optional(),
    })
    const parsed = schema.safeParse(req.body)
    if (!parsed.success) {
      sendRedactedJson(res, 400, { ok: false, error: 'invalid-schedule-preview-request' })
      return
    }
    const result = previewCronSchedule(parsed.data)
    sendRedactedJson(res, result.ok ? 200 : 400, result)
  })

  // --- Operator Quality: Secret-Free Export, Post-Update Check & Client Compatibility ---
  app.get('/api/operator/settings-export', requireScope('admin'), async (_req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    const [allowed, sources, tokens, updateState] = await Promise.all([
      listAllowedProjects(stores.config),
      stores.sources.list(),
      stores.tokens.list(),
      autoUpdate.config.enabled ? autoUpdate.loadState() : Promise.resolve(null),
    ])
    const exported = exportSanitizedSettings({
      version: stores.config.version,
      config: stores.config,
      projects: allowed.projects,
      sources,
      tokens,
      autoUpdate: autoUpdate.config.enabled
        ? {
            enabled: true,
            branch: autoUpdate.config.branch,
            currentSha: updateState?.currentSha ?? null,
            lastResult: updateState?.lastResult ?? 'idle',
          }
        : { enabled: false },
    })
    sendRedactedJson(res, 200, exported)
  })

  app.get('/api/operator/post-update-check', requireScope('memory:read'), async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    const includeHostCli = req.query.includeHostCli === '1' || req.query.includeHostCli === 'true'
    const updateState = autoUpdate.config.enabled ? await autoUpdate.loadState() : null
    const report = await runPostUpdateSelfDiagnostics({
      version: stores.config.version,
      autoUpdate: updateState
        ? {
            currentSha: updateState.currentSha,
            previousSha: updateState.previousSha,
            lastResult: updateState.lastResult,
            failedAttempts: updateState.failedAttempts,
            updatedAt: updateState.updatedAt,
          }
        : null,
      checks: [
        {
          id: 'auto_update',
          label: 'Auto-update state',
          enabled: autoUpdate.config.enabled,
          skipReason: 'Auto-update is disabled on this instance.',
          run: async () => ({
            ok: updateState?.lastResult !== 'failure' && updateState?.lastResult !== 'rollback',
            detail: `lastResult=${updateState?.lastResult ?? 'idle'} failedAttempts=${updateState?.failedAttempts ?? 0}`,
          }),
        },
        {
          id: 'skills_store',
          label: 'Skills store readable',
          run: async () => {
            const list = await stores.skills.list()
            return { ok: true, detail: `skills=${list.length}` }
          },
        },
        {
          id: 'sources_store',
          label: 'Catalog sources readable',
          run: async () => {
            const list = await stores.sources.list()
            return { ok: true, detail: `sources=${list.length}` }
          },
        },
        {
          id: 'memory_store',
          label: 'Memory store readable',
          run: async () => {
            const list = await stores.memory.list()
            return { ok: true, detail: `notes=${list.length}` }
          },
        },
        {
          id: 'tasks_store',
          label: 'Tasks store readable',
          run: async () => {
            const list = await stores.tasks.list()
            return { ok: true, detail: `tasks=${list.length}` }
          },
        },
        {
          id: 'workspace_projects',
          label: 'Workspace allowlist probe',
          run: async () => {
            const allowed = await listAllowedProjects(stores.config)
            return { ok: allowed.projects.length > 0, detail: `projects=${allowed.projects.length}` }
          },
        },
        {
          id: 'host_cli',
          label: 'Host CLI probe',
          enabled: includeHostCli,
          run: async () => {
            const probe = await probeHostCli({ tools: ['node', 'git'] })
            const ok = probe.tools.every((t) => t.installed)
            return { ok, detail: probe.tools.map((t) => `${t.tool}=${t.installedVersion ?? 'missing'}`).join(', ') }
          },
        },
      ],
    })
    sendRedactedJson(res, 200, report)
  })

  app.get('/api/operator/client-compatibility', requireScope('memory:read'), (_req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    sendRedactedJson(res, 200, buildClientCompatibilityReport({ version: stores.config.version }))
  })

  const valueReportOutcomes = new OutcomeStore(stores.config.outcomesFile)

  app.get('/api/operator/value-report', requireScope('traces:read'), requireAdminScope, async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    const parsedDays = typeof req.query.days === 'string' ? Number.parseInt(req.query.days, 10) : 7
    const days = Number.isFinite(parsedDays) ? Math.max(1, Math.min(parsedDays, 90)) : 7
    const [traces, outcomesData, tokensWithBudgets] = await Promise.all([
      stores.traces.read({ limit: 5000 }),
      valueReportOutcomes.all(),
      stores.tokens.listWithBudgets(),
    ])
    sendRedactedJson(
      res,
      200,
      {
        ok: true,
        ...buildPeriodValueReport({
          days,
          traces,
          outcomes: outcomesData.records,
          tokensWithBudgets,
        }),
      },
    )
  })

  app.get('/api/operator/agent-panel', requireScope('traces:read'), requireAdminScope, async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    const parsedDays = typeof req.query.days === 'string' ? Number.parseInt(req.query.days, 10) : 7
    const days = Number.isFinite(parsedDays) ? Math.max(1, Math.min(parsedDays, 90)) : 7
    const [traces, outcomesData, tokensWithBudgets] = await Promise.all([
      stores.traces.read({ limit: 5000 }),
      valueReportOutcomes.all(),
      stores.tokens.listWithBudgets(),
    ])
    sendRedactedJson(
      res,
      200,
      {
        ok: true,
        ...buildAgentPanelReport({
          days,
          traces,
          outcomes: outcomesData.records,
          tokensWithBudgets,
        }),
      },
    )
  })

  let cachedContractTools: { version: string; tools: Array<{ name: string; description?: string; inputSchema?: Record<string, unknown> }> } | null = null
  const loadContractTools = async () => {
    if (cachedContractTools && cachedContractTools.version === stores.config.version) {
      return cachedContractTools.tools
    }
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair()
    const { server } = buildMcpServerInstance(stores, {
      enforcePolicyGates: false,
      internalCatalog: true,
    })
    let client: Client | null = null
    try {
      await server.connect(serverTransport)
      client = await createMcpClient({ name: 'schema-contract-reader', version: stores.config.version })
      await client.connect(clientTransport)
      const listed = await client.listTools()
      const tools = (listed.tools ?? []).map((t) => ({
        name: t.name,
        description: t.description,
        inputSchema: t.inputSchema as Record<string, unknown> | undefined,
      }))
      cachedContractTools = { version: stores.config.version, tools }
      return tools
    } finally {
      if (client) await client.close().catch(() => {})
      await server.close().catch(() => {})
    }
  }

  app.get('/api/operator/schema-contract', requireScope('traces:read'), requireAdminScope, async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    const includeToolSchemas = req.query.includeToolSchemas === 'true' || req.query.includeToolSchemas === '1'
    const includeStoreAudit = req.query.includeStoreAudit !== 'false' && req.query.includeStoreAudit !== '0'
    try {
      const tools = await loadContractTools()
      const contract = await buildApiContractDocument({
        serverName: stores.config.name,
        serverVersion: stores.config.version,
        tools,
        home: stores.config.home,
        includeToolSchemas,
        includeStoreAudit,
      })
      sendRedactedJson(res, 200, { ok: true, contract })
    } catch (error) {
      sendRedactedJson(res, 500, { ok: false, error: describeError(error) })
    }
  })

  app.post('/api/operator/schema-contract/diff', requireScope('traces:read'), requireAdminScope, requireOperatorRole, async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    const schema = z.object({
      baseline: z.object({
        storeSchemaVersion: z.number().int().min(1),
        surface: z.object({
          surfaceDigest: z.string(),
          tools: z.array(
            z.object({
              name: z.string().min(1),
              group: z.string().optional().default('system'),
              deprecated: z.boolean().optional().default(false),
              requiredParams: z.array(z.string()).optional().default([]),
              inputSchemaDigest: z.string().optional().default(''),
            }),
          ),
        }),
        deprecations: z
          .array(
            z.object({
              tool: z.string().min(1),
              status: z.enum(['deprecated', 'retired']),
            }),
          )
          .optional()
          .default([]),
      }),
    })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, { ok: false, error: 'invalid-schema-contract-diff-request' })
      return
    }
    try {
      const tools = await loadContractTools()
      const current = await buildApiContractDocument({
        serverName: stores.config.name,
        serverVersion: stores.config.version,
        tools,
        includeToolSchemas: false,
        includeStoreAudit: false,
      })
      const diff = diffApiContracts(parsed.data.baseline, current)
      sendRedactedJson(res, 200, { ok: true, diff })
    } catch (error) {
      sendRedactedJson(res, 500, { ok: false, error: describeError(error) })
    }
  })

  app.get('/api/operator/host-setup', requireAnyScope(['skills:read', 'memory:read']), (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    const hostParam = typeof req.query.host === 'string' ? req.query.host.trim() : ''
    if (!hostParam) {
      sendRedactedJson(res, 200, {
        ok: true,
        hosts: listSupportedSetupHosts(),
        profiles: MCP_PROFILE_IDS,
      })
      return
    }
    const rawProfile = typeof req.query.profile === 'string' ? req.query.profile.trim() : ''
    const profile = (MCP_PROFILE_IDS as readonly string[]).includes(rawProfile)
      ? (rawProfile as McpProfileId)
      : undefined
    const transport = req.query.transport === 'stdio' ? 'stdio' : 'http'
    const setup = generateHostSetupSnippet({
      host: hostParam,
      baseUrl: requestBaseUrl(req),
      profile,
      transport,
    })
    if (!setup) {
      sendRedactedJson(res, 404, { ok: false, error: 'unknown-host' })
      return
    }
    const serializedSetup = JSON.stringify(setup)
    if (/(?:aenv_|ghp_|github_pat_|sk-|AIza)[A-Za-z0-9_-]{8,}/.test(serializedSetup)) {
      sendRedactedJson(res, 500, { ok: false, error: 'unexpected-secret-in-host-setup' })
      return
    }
    // Preserve literal ${MCP_AIO_TOKEN} placeholders without Bearer-header redaction.
    res.status(200).json({ ok: true, setup })
  })

  app.post('/api/operator/host-setup/verify', requireAnyScope(['skills:read', 'memory:read']), (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    const schema = z.object({
      host: z.string().min(1).max(60),
      rawConfig: z.string().min(1).max(64_000),
      configPath: z.string().max(240).optional(),
    })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, { ok: false, error: 'invalid-host-config-verify-request' })
      return
    }
    sendRedactedJson(res, 200, { ok: true, validation: validateHostClientConfig(parsed.data) })
  })

  const tokenLoopGuard = stores.tokenLoopGuard

  app.get('/api/operator/loop-guard', requireScope('traces:read'), requireAdminScope, async (_req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    sendRedactedJson(res, 200, { ok: true, ...(await tokenLoopGuard.snapshot()) })
  })

  app.get('/api/operator/loop-guard/:tokenId', requireScope('traces:read'), requireAdminScope, async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    const status = await tokenLoopGuard.getStatus(req.params.tokenId!)
    sendRedactedJson(res, 200, { ok: true, status })
  })

  app.put('/api/operator/loop-guard/:tokenId', requireScope('admin'), requireOperatorRole, async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    const schema = z.object({
      enabled: z.boolean().optional(),
      windowMs: z.number().int().min(1000).max(3_600_000).optional(),
      maxIdenticalCallsInWindow: z.number().int().min(1).max(500).optional(),
      maxConsecutiveErrors: z.number().int().min(1).max(200).optional(),
      cooldownMs: z.number().int().min(1000).max(3_600_000).optional(),
    })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, { ok: false, error: 'invalid-loop-guard-policy' })
      return
    }
    const policy = await tokenLoopGuard.setPolicy(req.params.tokenId!, parsed.data)
    sendRedactedJson(res, 200, { ok: true, policy })
  })

  app.post('/api/operator/loop-guard/:tokenId/evaluate', requireScope('admin'), requireOperatorRole, async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    const schema = z.object({
      tool: z.string().min(1).max(160),
      args: z.unknown().optional(),
      recordOutcome: z.enum(['ok', 'error']).optional(),
    })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, { ok: false, error: 'invalid-loop-guard-evaluate-request' })
      return
    }
    const decision =
      parsed.data.recordOutcome !== undefined
        ? await tokenLoopGuard.recordCallResult({
            tokenId: req.params.tokenId!,
            tool: parsed.data.tool,
            args: parsed.data.args,
            ok: parsed.data.recordOutcome === 'ok',
          })
        : await tokenLoopGuard.checkBeforeCall({
            tokenId: req.params.tokenId!,
            tool: parsed.data.tool,
            args: parsed.data.args,
            dryRun: true,
          })
    sendRedactedJson(res, 200, { ok: true, decision })
  })

  app.get('/api/operator/output-guardrail', requireScope('traces:read'), requireAdminScope, async (_req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    sendRedactedJson(res, 200, { ok: true, ...(await outputGuardrailStore.snapshot()) })
  })

  app.put('/api/operator/output-guardrail', requireScope('admin'), requireOperatorRole, async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    const schema = z.object({
      enabled: z.boolean().optional(),
      mode: z.enum(['observe', 'sanitize', 'block']).optional(),
      blockOnSeverity: z.enum(['high', 'medium']).optional(),
      redactSecrets: z.boolean().optional(),
      redactPii: z.boolean().optional(),
      neutralizeBeacons: z.boolean().optional(),
      neutralizeInjections: z.boolean().optional(),
      wrapUntrustedOutput: z.boolean().optional(),
      maxScanChars: z.number().int().min(1000).max(1_000_000).optional(),
    })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, { ok: false, error: 'invalid-output-guardrail-policy' })
      return
    }
    const policy = await outputGuardrailStore.updatePolicy(parsed.data)
    sendRedactedJson(res, 200, { ok: true, policy })
  })

  app.post('/api/operator/output-guardrail/inspect', requireScope('admin'), requireOperatorRole, async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    const schema = z.object({
      text: z.string().max(250_000),
      sourceName: z.string().max(160).optional(),
      mode: z.enum(['observe', 'sanitize', 'block']).optional(),
      blockOnSeverity: z.enum(['high', 'medium']).optional(),
      wrapUntrustedOutput: z.boolean().optional(),
    })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, { ok: false, error: 'invalid-output-guardrail-inspect-request' })
      return
    }
    const basePolicy = await outputGuardrailStore.getPolicy()
    const policy = {
      ...basePolicy,
      ...(parsed.data.mode ? { mode: parsed.data.mode } : {}),
      ...(parsed.data.blockOnSeverity ? { blockOnSeverity: parsed.data.blockOnSeverity } : {}),
      ...(parsed.data.wrapUntrustedOutput !== undefined
        ? { wrapUntrustedOutput: parsed.data.wrapUntrustedOutput }
        : {}),
    }
    const extraSecrets = await stores.secrets.rawValues().catch(() => [])
    const result = inspectToolOutput({
      text: parsed.data.text,
      sourceName: parsed.data.sourceName?.trim() || 'operator-inspect',
      policy,
      extraSecrets,
    })
    sendRedactedJson(res, 200, { ok: true, result })
  })

  app.get('/api/operator/anomalies', requireScope('traces:read'), requireAdminScope, async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    const numParam = (raw: unknown, fallback: number, min: number, max: number): number => {
      if (typeof raw !== 'string' || !raw.trim()) return fallback
      const n = Number(raw)
      if (!Number.isFinite(n)) return fallback
      return Math.max(min, Math.min(max, Math.round(n)))
    }
    const recentMinutes = numParam(req.query.recentMinutes, 15, 1, 1440)
    const baselineMinutes = numParam(req.query.baselineMinutes, 105, 5, 10080)
    const limit = numParam(req.query.limit, 2000, 50, 5000)
    const tokenId = typeof req.query.tokenId === 'string' && req.query.tokenId.trim() ? req.query.tokenId.trim() : null
    const tool = typeof req.query.tool === 'string' && req.query.tool.trim() ? req.query.tool.trim() : null
    const events = await stores.traces.read({ limit })
    const report = analyzeTraceAnomalies(events, {
      recentWindowMs: recentMinutes * 60_000,
      baselineWindowMs: baselineMinutes * 60_000,
      tokenId,
      tool,
    })
    sendRedactedJson(res, 200, { ok: true, report })
  })

  app.get('/api/operator/gateway-cache', requireScope('traces:read'), requireAdminScope, async (_req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    sendRedactedJson(res, 200, { ok: true, ...(await stores.gatewayCache.snapshot()) })
  })

  app.put('/api/operator/gateway-cache', requireScope('admin'), requireOperatorRole, async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    const schema = z.object({
      enabled: z.boolean().optional(),
      defaultTtlMs: z.number().int().min(1000).max(3_600_000).optional(),
      maxEntries: z.number().int().min(10).max(10_000).optional(),
      maxEntryBytes: z.number().int().min(1024).max(2_097_152).optional(),
      toolTtlOverrides: z.record(z.string().min(1).max(160), z.number().int().min(0).max(3_600_000)).optional(),
    })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, { ok: false, error: 'invalid-gateway-cache-policy' })
      return
    }
    const policy = await stores.gatewayCache.updatePolicy(parsed.data)
    sendRedactedJson(res, 200, { ok: true, policy })
  })

  app.post('/api/operator/gateway-cache/purge', requireScope('admin'), requireOperatorRole, async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    const schema = z.object({
      domain: z.string().max(80).nullable().optional(),
      callerIdentity: z.string().max(160).nullable().optional(),
    })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, { ok: false, error: 'invalid-gateway-cache-purge-request' })
      return
    }
    const removed = stores.gatewayCache.purge({
      domain: parsed.data.domain ?? null,
      callerIdentity: parsed.data.callerIdentity ?? null,
    })
    sendRedactedJson(res, 200, { ok: true, removed })
  })

  app.get('/api/operator/security-posture', requireScope('traces:read'), requireAdminScope, async (_req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    const [
      bridgeList,
      outputGuardrail,
      loopGuardSnap,
      trustedKeys,
      drift,
      memGovSnap,
      recentTraces,
      gatewayCachePolicy,
    ] = await Promise.all([
      stores.bridge.list(),
      stores.outputGuardrailStore.getPolicy(),
      stores.tokenLoopGuard.snapshot(),
      skillProvenanceStore.listTrustedKeys(),
      skillProvenanceStore.checkInstalledDrift(stores.skills),
      teamMemoryGovernanceStore.snapshot(),
      stores.traces.read({ limit: 1000 }),
      stores.gatewayCache.getPolicy(),
    ])
    const bridgedServers = await Promise.all(
      bridgeList.map(async (srv) => {
        const policy = await bridgePolicyStore.getPolicy(srv.id)
        return {
          id: srv.id,
          name: srv.name,
          enabled: srv.enabled,
          exposeNativeTools: Boolean(srv.exposeNativeTools),
          pinStatus: srv.pinStatus ?? null,
          policy: {
            allowedTools: policy.allowedTools,
            allowedEgressFields: policy.allowedEgressFields,
            maxCallsPerWindow: policy.maxCallsPerWindow,
          },
        }
      }),
    )
    const traceAnomalies = analyzeTraceAnomalies(recentTraces)
    const report = evaluateSecurityPosture({
      bridgedServers,
      outputGuardrail,
      loopGuard: {
        trackedTokens: loopGuardSnap.trackedTokens,
        trippedTokens: loopGuardSnap.trippedTokens,
      },
      skillProvenance: {
        trustedKeyCount: trustedKeys.filter((k) => !k.revokedAt).length,
        drift,
      },
      memoryGovernance: {
        rules: memGovSnap.rules,
        pendingProposals: memGovSnap.counts.pending,
      },
      traceAnomalies,
      gatewayCache: {
        enabled: gatewayCachePolicy.enabled,
        maxEntries: gatewayCachePolicy.maxEntries,
      },
    })
    sendRedactedJson(res, 200, { ok: true, report })
  })

  app.post('/api/operator/loop-guard/:tokenId/reset', requireScope('admin'), requireOperatorRole, async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    const status = await tokenLoopGuard.resetToken(req.params.tokenId!)
    sendRedactedJson(res, 200, { ok: true, status })
  })

  app.get('/api/hooks', requireScope('memory:read'), async (_req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    const rules = await toolHookStore.list()
    sendRedactedJson(res, 200, { ok: true, count: rules.length, rules })
  })

  app.put('/api/hooks', requireScope('admin'), requireOperatorRole, async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    const schema = z.object({
      id: z.string().min(1).max(80).optional(),
      name: z.string().min(1).max(120),
      phase: z.enum(['pre_tool_call', 'post_tool_call']),
      enabled: z.boolean().optional(),
      when: z.object({
        tool: z.string().max(80).optional(),
        group: z.string().max(60).optional(),
        argPattern: z.string().max(120).optional(),
      }),
      action: z.enum(['observe', 'block']),
      reason: z.string().min(1).max(240),
    })
    const parsed = schema.safeParse(req.body)
    if (!parsed.success) {
      sendRedactedJson(res, 400, { ok: false, error: 'invalid-hook-rule' })
      return
    }
    try {
      const rule = await toolHookStore.upsert(parsed.data)
      sendRedactedJson(res, 200, { ok: true, rule })
    } catch (error) {
      sendRedactedJson(res, 400, { ok: false, error: describeError(error) })
    }
  })

  app.delete('/api/hooks/:id', requireScope('admin'), requireOperatorRole, async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    const removed = await toolHookStore.remove(req.params.id!)
    sendRedactedJson(res, removed ? 200 : 404, { ok: removed, removed })
  })

  // --- Multi-Machine Fleet Coordinator (E1) ---
  const fleetCoordinatorStore = new FleetCoordinatorStore(stores.config.home)

  app.get('/api/fleet/coordinator', requireScope('traces:read'), requireAdminScope, async (_req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    sendRedactedJson(res, 200, { ok: true, ...(await fleetCoordinatorStore.snapshot()) })
  })

  app.post('/api/fleet/coordinator/machines', requireScope('admin'), requireOperatorRole, async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    const schema = z.object({
      machineId: z.string().min(1).max(80),
      hostname: z.string().min(1).max(160),
      capabilities: z.array(z.string().min(1).max(60)).max(32).optional(),
      maxConcurrent: z.number().int().min(1).max(64).optional(),
      heartbeatTimeoutMs: z.number().int().min(1000).max(600_000).optional(),
    })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, { ok: false, error: 'invalid-fleet-machine-request' })
      return
    }
    const machine = await fleetCoordinatorStore.registerMachine(parsed.data)
    sendRedactedJson(res, 201, { ok: true, machine })
  })

  app.post('/api/fleet/coordinator/machines/:machineId/heartbeat', requireScope('admin'), requireOperatorRole, async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    const schema = z.object({
      load: z.number().finite().min(0).max(1000).nullable().optional(),
    })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, { ok: false, error: 'invalid-fleet-heartbeat-request' })
      return
    }
    const machine = await fleetCoordinatorStore.heartbeat({
      machineId: req.params.machineId!,
      load: parsed.data.load,
    })
    if (!machine) {
      sendRedactedJson(res, 404, { ok: false, error: 'fleet-machine-not-found' })
      return
    }
    sendRedactedJson(res, 200, { ok: true, machine })
  })

  app.post('/api/fleet/coordinator/tasks', requireScope('admin'), requireOperatorRole, async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    const schema = z.object({
      id: z.string().min(1).max(80).optional(),
      title: z.string().min(1).max(200),
      paths: z.array(z.string().min(1).max(240)).min(1).max(50),
      requiredCapabilities: z.array(z.string().min(1).max(60)).max(16).optional(),
      priority: z.number().int().min(-100).max(100).optional(),
      maxAttempts: z.number().int().min(1).max(20).optional(),
    })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, { ok: false, error: 'invalid-fleet-task-request' })
      return
    }
    try {
      const task = await fleetCoordinatorStore.enqueueTask(parsed.data)
      sendRedactedJson(res, 201, { ok: true, task })
    } catch (error) {
      sendRedactedJson(res, 400, { ok: false, error: describeError(error) })
    }
  })

  app.post('/api/fleet/coordinator/tasks/claim', requireScope('admin'), requireOperatorRole, async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    const schema = z.object({
      machineId: z.string().min(1).max(80),
      leaseTtlMs: z.number().int().min(5000).max(3_600_000).optional(),
    })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, { ok: false, error: 'invalid-fleet-claim-request' })
      return
    }
    const result = await fleetCoordinatorStore.claimNextTask(parsed.data)
    sendRedactedJson(res, result.statusCode, result)
  })

  app.post('/api/fleet/coordinator/tasks/:taskId/complete', requireScope('admin'), requireOperatorRole, async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    const schema = z.object({
      machineId: z.string().min(1).max(80),
      status: z.enum(['completed', 'failed']),
      summary: z.string().max(1000).optional(),
    })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, { ok: false, error: 'invalid-fleet-complete-request' })
      return
    }
    const result = await fleetCoordinatorStore.completeTask({
      taskId: req.params.taskId!,
      ...parsed.data,
    })
    sendRedactedJson(res, result.statusCode, result)
  })

  // --- Reproducible Model Benchmark Leaderboard (E5) ---
  const modelBenchmarkStore = new ModelBenchmarkStore(stores.config.home)

  app.get('/api/benchmarks/models', requireAnyScope(['skills:read', 'memory:read']), async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    const month = typeof req.query.month === 'string' ? req.query.month.trim() : null
    const suiteId = typeof req.query.suiteId === 'string' ? req.query.suiteId.trim() : null
    const minTasksRaw = typeof req.query.minTasks === 'string' ? Number(req.query.minTasks) : 1
    const minTasks = Number.isFinite(minTasksRaw) ? Math.max(1, Math.round(minTasksRaw)) : 1
    const report = await modelBenchmarkStore.buildLeaderboard({ month, suiteId, minTasks })
    if (req.query.format === 'markdown') {
      res.setHeader('Content-Type', 'text/markdown; charset=utf-8')
      res.status(200).send(renderLeaderboardMarkdown(report))
      return
    }
    sendRedactedJson(res, 200, { ok: true, report })
  })

  app.post('/api/benchmarks/models/runs', requireScope('admin'), requireOperatorRole, async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    const schema = z.object({
      month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/),
      suiteId: z.string().min(1).max(120),
      suiteDigestSha256: z.string().regex(/^[a-f0-9]{16,64}$/i),
      modelId: z.string().min(1).max(120),
      provider: z.string().min(1).max(80),
      taskCount: z.number().int().min(1).max(100_000),
      passedCount: z.number().int().min(0).max(100_000),
      medianLatencyMs: z.number().finite().min(0).max(3_600_000),
      p95LatencyMs: z.number().finite().min(0).max(3_600_000),
      totalInputTokens: z.number().finite().min(0),
      totalOutputTokens: z.number().finite().min(0),
      totalCostUsd: z.number().finite().min(0),
      notes: z.string().max(1000).nullable().optional(),
    })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, { ok: false, error: 'invalid-model-benchmark-run' })
      return
    }
    try {
      const caller = (req as Request & { caller?: AuthenticatedCaller }).caller
      const run = await modelBenchmarkStore.recordRun({
        ...parsed.data,
        recordedBy: caller?.label ?? 'operator',
      })
      sendRedactedJson(res, 201, { ok: true, run })
    } catch (error) {
      sendRedactedJson(res, 400, { ok: false, error: describeError(error) })
    }
  })

  const evalReceiptStore = new EvalReceiptStore(stores.config.home)

  app.get('/api/evaluations/v1/tasks', requireAnyScope(['skills:read', 'memory:read']), async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    const groupFilter = typeof req.query.group === 'string' ? req.query.group.trim().toLowerCase() : ''
    const langFilter = typeof req.query.lang === 'string' ? req.query.lang.trim().toLowerCase() : ''
    const includeVerify = req.query.includeVerify === 'true' || req.query.includeVerify === '1'
    try {
      const allTasks = await loadEvalV1Tasks()
      const filtered = allTasks.filter((t) => {
        if (groupFilter && t.group !== groupFilter) return false
        if (langFilter && t.lang !== langFilter) return false
        return true
      })
      const items = filtered.map((t) =>
        includeVerify
          ? t
          : {
              id: t.id,
              group: t.group,
              lang: t.lang,
              allowed: t.allowed,
              prompt: t.prompt,
              isDenial: t.isDenial,
            },
      )
      sendRedactedJson(res, 200, {
        ok: true,
        total: allTasks.length,
        filtered: items.length,
        groups: EVAL_V1_GROUPS,
        tasks: items,
      })
    } catch (error) {
      sendRedactedJson(res, 500, { ok: false, error: describeError(error) })
    }
  })

  app.post('/api/evaluations/v1/score', requireScope('traces:read'), async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    const schema = z.object({
      results: z.array(
        z.object({
          client: z.enum(['claude', 'codex']),
          id: z.string().min(1).max(40),
          status: z.enum(['pass', 'fail', 'blocked', 'incident']),
          ms: z.number().int().min(0),
          cost_microusd: z.number().int().min(0),
          interventions: z.number().int().min(0),
        }),
      ),
      evidence: z.record(z.string(), z.string()).optional(),
      requireEvidence: z.boolean().optional().default(true),
    })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, {
        ok: false,
        code: 'invalid_row',
        error: 'invalid-eval-v1-score-request',
      })
      return
    }
    try {
      const tasks = await loadEvalV1Tasks()
      const report = scoreEvalV1Results({
        tasks,
        results: parsed.data.results,
        evidence: parsed.data.evidence,
        requireEvidence: parsed.data.requireEvidence,
      })
      sendRedactedJson(res, report.ok ? 200 : report.statusCode, report)
    } catch (error) {
      sendRedactedJson(res, 500, { ok: false, error: describeError(error) })
    }
  })

  app.post('/api/evaluations/:runId/receipt', requireScope('memory:write'), requireOperatorRole, async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    const runId = req.params.runId!
    const existing = await evalReceiptStore.get(runId)
    if (existing) {
      sendRedactedJson(res, 200, {
        ok: true,
        cached: true,
        receipt: existing,
        verification: verifyEvalReceipt(existing),
      })
      return
    }
    const results = await stores.evals.listResults({ limit: 500 })
    const run = results.find((r) => r.id === runId || r.runId === runId)
    if (!run) {
      sendRedactedJson(res, 404, { ok: false, error: 'eval-run-not-found' })
      return
    }
    let skillVersion = run.skillVersion ?? null
    if (!skillVersion && run.skillSlug) {
      const skill = await stores.skills.read(run.skillSlug, true)
      skillVersion = skill?.latestVersion ?? 'v1'
    }
    const receipt = await issueEvalReceipt(run, stores.snapshots, { skillVersion })
    await evalReceiptStore.save(receipt)
    sendRedactedJson(res, 201, {
      ok: true,
      cached: false,
      receipt,
      verification: verifyEvalReceipt(receipt),
    })
  })

  app.get('/api/evaluations/:runId/receipt', requireScope('memory:read'), async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    const receipt = await evalReceiptStore.get(req.params.runId!)
    if (!receipt) {
      sendRedactedJson(res, 404, { ok: false, error: 'eval-receipt-not-found' })
      return
    }
    sendRedactedJson(res, 200, {
      ok: true,
      receipt,
      verification: verifyEvalReceipt(receipt),
    })
  })

  app.post('/api/evaluations/receipt/verify', requireScope('memory:read'), (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    const raw = req.body && typeof req.body === 'object' && 'receipt' in req.body
      ? (req.body as { receipt: unknown }).receipt
      : req.body
    const verification = verifyEvalReceipt(raw)
    sendRedactedJson(res, 200, verification)
  })

  app.get('/api/mcp-catalog', requireAnyScope(['skills:read', 'memory:read']), (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    const query = typeof req.query.q === 'string' ? req.query.q : undefined
    const category = typeof req.query.category === 'string' ? req.query.category : undefined
    const transport = typeof req.query.transport === 'string' ? req.query.transport : undefined
    const parsedLimit = typeof req.query.limit === 'string' ? Number.parseInt(req.query.limit, 10) : 50
    const limit = Number.isFinite(parsedLimit) ? Math.max(1, Math.min(parsedLimit, 100)) : 50
    sendRedactedJson(res, 200, { ok: true, ...searchMcpCatalog({ query, category, transport, limit }) })
  })

  app.post('/api/mcp-catalog/recommend', requireAnyScope(['skills:read', 'memory:read']), async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    const schema = z.object({
      task: z.string().min(1).max(1000),
      connectedServers: z
        .array(
          z.union([
            z.string().min(1).max(120),
            z.object({
              id: z.string().max(120).optional(),
              name: z.string().min(1).max(120),
              enabled: z.boolean().optional(),
              url: z.string().max(300).nullable().optional(),
              command: z.string().max(120).nullable().optional(),
            }),
          ]),
        )
        .max(100)
        .optional(),
      limit: z.number().int().min(1).max(20).optional(),
    })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, { ok: false, error: 'invalid-mcp-catalog-recommend-request' })
      return
    }
    const caller = (req as Request & { caller?: AuthenticatedCaller }).caller
    let connectedServers: Array<string | { id?: string; name: string; enabled?: boolean; url?: string | null; command?: string | null }> | undefined =
      parsed.data.connectedServers
    let inventorySource: 'caller_supplied' | 'bridge_store' | 'not_provided' = 'not_provided'
    if (connectedServers !== undefined) {
      inventorySource = 'caller_supplied'
    } else if (caller && hasScope(caller, 'admin')) {
      const bridgeList = await stores.bridge.list()
      connectedServers = bridgeList.map((srv) => ({
        id: srv.id,
        name: srv.name,
        enabled: srv.enabled,
        url: srv.url,
        command: srv.command,
      }))
      inventorySource = 'bridge_store'
    }
    const result = await recommendMcpPresetsForTask({
      task: parsed.data.task,
      connectedServers,
      inventorySource,
      secrets: stores.secrets,
      limit: parsed.data.limit,
    })
    sendRedactedJson(res, 200, { ok: true, ...result })
  })

  app.get('/api/mcp-catalog/:presetId', requireAnyScope(['skills:read', 'memory:read']), async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    const preset = getMcpPreset(req.params.presetId!)
    if (!preset) {
      sendRedactedJson(res, 404, { ok: false, error: 'mcp-preset-not-found' })
      return
    }
    const secretStatus = await inspectPresetSecrets(preset, stores.secrets)
    sendRedactedJson(res, 200, { ok: true, preset, secretStatus })
  })

  app.post('/api/mcp-catalog/:presetId/install', requireScope('admin'), requireOperatorRole, async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    const schema = z.object({
      name: z.string().min(1).max(80).optional(),
      urlOverride: z.string().url().max(300).optional(),
      secretOverrides: z.record(z.string(), z.string()).optional(),
      argValues: z.record(z.string(), z.string().min(1).max(500)).optional(),
      dryRun: z.boolean().optional().default(true),
      enabled: z.boolean().optional().default(false),
    })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, { ok: false, error: 'invalid-mcp-preset-install-request' })
      return
    }
    const result = await prepareOrInstallPreset({
      presetId: req.params.presetId!,
      ...parsed.data,
      secrets: stores.secrets,
      bridge: stores.bridge,
    })
    if (!result.ok) {
      sendRedactedJson(res, result.statusCode, result)
      return
    }
    sendRedactedJson(res, result.dryRun ? 200 : 201, result)
  })

  const resumableRunStore = new ResumableRunStore(stores.config.home)

  app.get('/api/runs/resumable', requireScope('memory:read'), async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    const parsedLimit = typeof req.query.limit === 'string' ? Number.parseInt(req.query.limit, 10) : 50
    const limit = Number.isFinite(parsedLimit) ? Math.max(1, Math.min(parsedLimit, 200)) : 50
    const runs = await resumableRunStore.list(limit)
    sendRedactedJson(res, 200, { ok: true, count: runs.length, runs })
  })

  app.post('/api/runs/resumable', requireScope('memory:write'), async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    const schema = z.object({
      title: z.string().min(1).max(160),
      projectId: z.string().max(80).optional().nullable(),
      costBudgetMicroUsd: z.number().int().min(0).optional().nullable(),
      steps: z
        .array(
          z.object({
            id: z.string().min(1).max(60),
            title: z.string().min(1).max(160),
            domain: z.enum(['repo', 'test', 'file', 'browser', 'service']),
            required: z.boolean().optional(),
          }),
        )
        .min(1)
        .max(30),
    })
    const parsed = schema.safeParse(req.body)
    if (!parsed.success) {
      sendRedactedJson(res, 400, { ok: false, error: 'invalid-resumable-run-request' })
      return
    }
    try {
      const run = await resumableRunStore.create(parsed.data)
      sendRedactedJson(res, 201, { ok: true, run })
    } catch (error) {
      sendRedactedJson(res, 400, { ok: false, error: describeError(error) })
    }
  })

  app.post('/api/runs/resumable/:runId/checkpoint', requireScope('memory:write'), async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    const schema = z.object({
      stepId: z.string().min(1).max(60),
      status: z.enum(['not_run', 'running', 'passed', 'failed', 'skipped']),
      evidence: z.string().max(500).optional().nullable(),
      costDeltaMicroUsd: z.number().int().min(0).optional(),
      attemptKey: z.string().max(120).optional().nullable(),
    })
    const parsed = schema.safeParse(req.body)
    if (!parsed.success) {
      sendRedactedJson(res, 400, { ok: false, error: 'invalid-checkpoint-request' })
      return
    }
    try {
      const result = await resumableRunStore.checkpointStep({
        runId: req.params.runId!,
        ...parsed.data,
      })
      if (!result) {
        sendRedactedJson(res, 404, { ok: false, error: 'resumable-run-not-found' })
        return
      }
      sendRedactedJson(res, 200, { ok: true, ...result })
    } catch (error) {
      sendRedactedJson(res, 404, { ok: false, error: describeError(error) })
    }
  })

  app.get('/api/runs/resumable/:runId/resume', requireScope('memory:read'), async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    const plan = await resumableRunStore.getResumePlan(req.params.runId!)
    if (!plan) {
      sendRedactedJson(res, 404, { ok: false, error: 'resumable-run-not-found' })
      return
    }
    sendRedactedJson(res, 200, { ok: true, ...plan })
  })

  registerConsolidatedRoutes(app, { stores, requireScope, requireOperatorRole, sendRedactedJson })

  app.all('/mcp/*', (_req, res) => {
    res.setHeader('Link', AGENT_FEEDBACK_LINK)
    res.setHeader('Cache-Control', 'no-store')
    res.sendStatus(404)
  })

  app.all('/api/*', (req, res) => {
    res.setHeader('Link', AGENT_FEEDBACK_LINK)
    res.status(404).json({ error: localizeServerText('Nieznany endpoint API.', resolveServerLang(req.query.lang, req.header('accept-language'))) })
  })

  const stopBackground = async () => {
    autoUpdate.stop()
    skillSync.stop()
    if (slaWatchTimer) clearInterval(slaWatchTimer)
    slaWatchTimer = null
    // A closing app must not write a task another instance now owns.
    stores.taskJobs.dispose()
    await stores.webhooks.stop()
    if (schedulerTimer) clearInterval(schedulerTimer)
    if (goldenEvalTimer) clearInterval(goldenEvalTimer)
    if (complianceAuditorTimer) clearInterval(complianceAuditorTimer)
    if (agentBehaviorAuditTimer) clearInterval(agentBehaviorAuditTimer)
    if (sloAlertTimer) clearInterval(sloAlertTimer)
    clearInterval(legacyMcpCleanupTimer)
    for (const sessionId of [...legacySessions.keys()]) closeLegacySession(sessionId)
    legacyEventBuffer.clear()
    legacyInFlight.clear()
    dojoSchedulerService.stop()
    await Promise.all([
      runner.stopAll(),
      batchRunner.stopAll(),
      stores.browserSessions.closeAll(),
      stores.processes.stopAll(),
      stores.usageLearning.close(),
    ])
    await stores.traces.waitForPending()
  }

  // Every failure leaves as JSON. Express would otherwise answer an oversized or
  // malformed body with an HTML page that carries the stack trace.
  app.use((error: unknown, req: Request, res: Response, next: NextFunction) => {
    if (res.headersSent) {
      next(error)
      return
    }
    const readStatus = (value: unknown): number | null => {
      if (!value || typeof value !== 'object') return null
      const candidates = ['status', 'statusCode'] as const
      for (const key of candidates) {
        const raw = (value as Record<string, unknown>)[key]
        if (typeof raw === 'number' && raw >= 400 && raw <= 599) return raw
      }
      return null
    }
    const status = readStatus(error) ?? (error instanceof URIError ? 400 : 500)
    const code =
      status === 413
        ? 'REQUEST_BODY_TOO_LARGE'
        : status === 431
          ? 'HEADERS_TOO_LARGE'
          : status === 408
            ? 'REQUEST_TIMEOUT'
            : status === 415
              ? 'UNSUPPORTED_MEDIA_TYPE'
              : status === 400
                ? error instanceof SyntaxError
                  ? 'INVALID_JSON'
                  : 'BAD_REQUEST'
                : 'INTERNAL_ERROR'
    const message =
      status === 413
        ? 'Ciało żądania jest za duże.'
        : status === 400
          ? error instanceof SyntaxError
            ? 'Nieprawidłowy JSON w żądaniu.'
            : 'Nieprawidłowe żądanie.'
          : status === 431
            ? 'Request headers are too large.'
            : status === 408
              ? 'Request timed out.'
              : status === 415
                ? 'Unsupported Media Type.'
                : 'Wewnętrzny błąd serwera.'
    sendRedactedJson(res, status, { error: message, code })
  })

  // R527: start automatic skill sync and the SLA watch once the server listens.
  const startBackgroundTasks = (): void => {
    skillSync.start()
    const runSlaWatch = (): void => {
      void evaluateTaskSlaWatch().catch((error: unknown) => logSafeError('[sla-watch] failed', error))
    }
    runSlaWatch()
    slaWatchTimer = setInterval(runSlaWatch, Math.max(10, stores.config.slaWatchIntervalMs))
    slaWatchTimer.unref?.()
  }

  return {
    app,
    requestLimits,
    stores,
    startBackgroundTasks,
    runner,
    batchRunner,
    trainingSessions,
    latencyMonitor,
    dojoReplayStore,
    memoryFusionStore,
    tracePromptOptimizer,
    resourceGovernor,
    dojoSchedulerService,
    hub,
    autoUpdate,
    stopBackground,
  }
}

/**
 * R475: apply HTTP server door limits. maxHeaderSize is passed to
 * createHttpServer; this installs the JSON clientError answer, the header
 * count bypass and Node's fallback timeouts. The Express guard owns the
 * per-request JSON 408/431 answers.
 */
export function applyHttpServerRequestLimits(
  httpServer: ReturnType<typeof createHttpServer>,
  limits: RequestLimits = resolveRequestLimits(),
): void {
  httpServer.maxHeadersCount = 0
  httpServer.headersTimeout = Math.min(limits.requestTimeoutMs, limits.slowBodyTimeoutMs)
  // The Express request timer answers 408 JSON first; Node's server timeout is
  // a backup for requests that never reach Express (for example slow headers).
  httpServer.requestTimeout = limits.requestTimeoutMs + 1000
  httpServer.keepAliveTimeout = Math.min(5000, limits.requestTimeoutMs)
  httpServer.on('clientError', (error, socket) => {
    if (!socket.writable || socket.destroyed) return
    const errno = (error as NodeJS.ErrnoException).code ?? ''
    const status = errno === 'HPE_HEADER_OVERFLOW' ? 431 : errno === 'ERR_HTTP_REQUEST_TIMEOUT' ? 408 : 400
    const code = status === 431 ? 'HEADERS_TOO_LARGE' : status === 408 ? 'REQUEST_TIMEOUT' : 'MALFORMED_HTTP_REQUEST'
    const message =
      status === 431
        ? 'Request headers are too large.'
        : status === 408
          ? 'Request timed out.'
          : 'Malformed HTTP request.'
    const hint =
      status === 431
        ? `Send request headers of at most ${formatByteLimit(limits.maxHeaderBytes)}.`
        : status === 408
          ? 'Retry the request.'
          : 'Send a valid HTTP request.'
    const body = JSON.stringify({
      error: message,
      code,
      hint,
      ...(status === 431 ? { limitBytes: limits.maxHeaderBytes } : {}),
      ...(status === 408 ? { timeoutMs: limits.requestTimeoutMs } : {}),
    })
    const reason =
      status === 431 ? 'Request Header Fields Too Large' : status === 408 ? 'Request Timeout' : 'Bad Request'
    try {
      socket.end(
        `HTTP/1.1 ${status} ${reason}\r\nContent-Type: application/json; charset=utf-8\r\n` +
          `Content-Length: ${Buffer.byteLength(body)}\r\nCache-Control: no-store\r\nConnection: close\r\n\r\n${body}`,
      )
    } catch {
      socket.destroy()
    }
  })
}

/**
 * T121 / R378: bind the post-listen upstream reprobe to the real listen path.
 * The callback and health endpoint never wait for the background probe.
 */
export function listenWithUpstreamReprobe(
  httpServer: ReturnType<typeof createHttpServer>,
  port: number,
  bindHost: string,
  upstreams: { reprobeEnabled: () => Promise<void> },
  onListening?: () => void,
): ReturnType<typeof createHttpServer> {
  httpServer.listen(port, bindHost, () => {
    onListening?.()
    void upstreams.reprobeEnabled().catch(() => console.warn('[federation] unable to load upstream records'))
  })
  return httpServer
}

export function consoleBindHost(env: NodeJS.ProcessEnv): string {
  return env.AGENT_ENV_BIND_HOST?.trim() || '0.0.0.0'
}

export function serveConsoleClient(
  app: express.Express,
  distPath: string,
  options?: { autoUpdateDir?: string; previousSha?: string | null },
): void {
  app.use(gzipAssets(distPath))
  app.use(express.static(distPath))
  if (options?.autoUpdateDir) {
    app.use('/assets', previousAssets(options.autoUpdateDir, options.previousSha ?? null))
  }
  app.use('/assets', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    res.sendStatus(404)
  })
  app.get('*', (req, res) => {
    res.vary('Accept')
    if (extname(req.path) || !req.accepts('html')) {
      res.setHeader('Cache-Control', 'no-store')
      res.sendStatus(404)
      return
    }
    res.sendFile(join(distPath, 'index.html'))
  })
}

async function startServer() {
  const startupPhase = startupTiming()
  startupPhase('modules')
  startupDiag('server-start')
  // R180: a rejected promise in a background consumer must not stop the
  // process. Log it and keep serving the console behind the proxy.
  process.on('unhandledRejection', (reason) => {
    logSafeError('[unhandled-rejection]', reason, { includeMessage: true })
  })
  const { app, requestLimits, stores, autoUpdate, stopBackground, startBackgroundTasks } = await createMcpAioApp(undefined, { startupPhase })
  startupPhase('routes')
  startupDiag('app-ready')
  const port = Number.parseInt(process.env.PORT ?? '3000', 10) || 3000
  const httpServer = createHttpServer({ maxHeaderSize: requestLimits.maxHeaderBytes }, app)
  applyHttpServerRequestLimits(httpServer, requestLimits)

  // R148: graceful restart after a verified auto-update. Let in-flight
  // requests finish, close the listener, then either ask the entrypoint to
  // spawn the new `current` version (exit 75) or re-exec it directly.
  autoUpdate.setRestartHandler(async ({ versionDir }) => {
    await new Promise<void>((resolve) => {
      const timer = setTimeout(() => {
        httpServer.closeAllConnections?.()
        resolve()
      }, 10_000)
      timer.unref?.()
      httpServer.close(() => {
        clearTimeout(timer)
        resolve()
      })
      httpServer.closeIdleConnections?.()
    })
    try {
      await stopBackground()
    } catch {
      // A failed cleanup must not keep the old process alive forever.
    }
    if (process.env.MCP_AIO_ENTRYPOINT === '1') {
      process.exit(75)
    }
    const entry = join(versionDir, 'console', 'dist-server', 'server.mjs')
    const child = spawn(process.execPath, ['--enable-source-maps', '--max-old-space-size=192', '--max-semi-space-size=4', entry], {
      cwd: join(versionDir, 'console'),
      env: { ...process.env, PORT: String(port) },
      stdio: 'inherit',
    })
    child.unref()
    process.exit(0)
  })

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite')
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        allowedHosts: true,
        ws: { server: httpServer },
      },
      appType: 'spa',
    })
    app.use(vite.middlewares)
  } else {
    const distPath = resolve(consoleRoot(), 'dist')
    if (existsSync(distPath)) {
      const previous = autoUpdate.config.enabled ? (await autoUpdate.loadState()).previousSha : null
      serveConsoleClient(app, distPath, {
        autoUpdateDir: autoUpdate.config.enabled ? autoUpdate.config.dir : undefined,
        previousSha: previous,
      })
    }
  }

  const bindHost = consoleBindHost(process.env)
  listenWithUpstreamReprobe(httpServer, port, bindHost, stores.upstreams, () => {
    startupPhase('listen')
    startupDiag('listening')
    // R317: NODE_COMPILE_CACHE is off by default. When an operator opts in by
    // setting that environment variable, persist the V8 compile cache after the
    // startup modules are compiled; a long-running server does not exit on
    // SIGTERM, so Node would otherwise never write the cache to disk. Older
    // Node versions may lack these helpers, so load them through require and
    // check at runtime.
    if (process.env.NODE_COMPILE_CACHE) {
      const nodeModule = createRequire(import.meta.url)('node:module') as {
        getCompileCacheDir?: () => string | undefined
        flushCompileCache?: () => void
      }
      if (typeof nodeModule.getCompileCacheDir === 'function' && nodeModule.getCompileCacheDir()) {
        try {
          nodeModule.flushCompileCache?.()
        } catch {
          // A read-only or full cache directory must not stop the server.
        }
        startupDiag('compile-cache-flush')
      }
    }
    startBackgroundTasks()
    process.stdout.write(`MCP-AIO server listening on http://${bindHost.includes(':') ? '[' + bindHost + ']' : bindHost}:${port} (MCP HTTP: /mcp)\n`)
    void autoUpdate.markBooted().catch((error) => {
      logSafeError('[auto-update] boot mark failed', error)
    })
    autoUpdate.start()
  })
}

const isDirectExecution =
  process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)

if (isDirectExecution) {
  startServer().catch((err) => {
    logSafeError('Failed to start MCP-AIO server', err, { includeMessage: true })
    process.exit(1)
  })
}
