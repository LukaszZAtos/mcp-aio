import type { DiagnosticsTool } from './agent-env-mcp-server/src/lib/code-diagnostics.js'
import type { SafeDelivery } from './src/server/event-deliveries.js'
import type { CostForecastBudgetInput } from './agent-env-mcp-server/src/lib/cost-forecast.js'
import 'dotenv/config'
import { indentCompactJson } from './agent-env-mcp-server/src/store/context-guard.js'
import { isLegacySwarmSimulation } from './agent-env-mcp-server/src/store/runs.js'
import { AsyncLocalStorage } from 'node:async_hooks'
import { spawn } from 'node:child_process'
import { createHash, createHmac, randomBytes, randomUUID, scryptSync, timingSafeEqual } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { appendFile, lstat, readFile, readdir, realpath, stat, unlink } from 'node:fs/promises'
import { createServer as createHttpServer } from 'node:http'
import { isIP } from 'node:net'
import { basename, dirname, extname, isAbsolute, join, relative, resolve } from 'node:path'
import { parse as parseQueryString } from 'node:querystring'
import { fileURLToPath } from 'node:url'
import { createBrotliDecompress, createGunzip, createInflate, deflateRawSync, gzipSync, type BrotliDecompress, type Gunzip, type Inflate } from 'node:zlib'
import { createRequire } from 'node:module'
import { workspaceProbe } from './src/server/workspace-probe.js'
import { createCatalogCache } from './src/server/catalog-cache.js'
import { installAsyncRouteErrorForwarding } from './src/server/async-route-errors.js'
import type { Client } from '@modelcontextprotocol/client'
import { createMcpHandler, InMemoryServerEventBus, InMemoryTransport, WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/server'
import express, { type NextFunction, type Request, type Response } from 'express'
import { z } from 'zod'

import type { fetchProviderModels, runInferenceChatTurn, testInferenceProvider } from './agent-env-mcp-server/src/ai/router.js'
import { config as defaultConfig, type Config } from './agent-env-mcp-server/src/config.js'
import type { ResumableRunStore } from './agent-env-mcp-server/src/lib/resumable-run.js'
import { ToolHookStore } from './agent-env-mcp-server/src/lib/tool-hooks.js'
import {
  EvalReceiptStore,
  issueEvalReceipt,
  verifyEvalReceipt,
} from './agent-env-mcp-server/src/lib/eval-receipt.js'
import type { applyRepoSkillCandidate, evaluateRepoSkillCandidates, repoSkillSlug, scanSkillInstructions } from './agent-env-mcp-server/src/lib/skill-repo-preview.js'
import {
  SkillProvenanceStore,
  verifySkillManifest,
} from './agent-env-mcp-server/src/lib/skill-provenance.js'
import {
  filterVisibleMemoryRecords,
  isValidTeamMemoryRole,
  type TeamMemoryProposalStatus,
  type TeamMemoryRole,
} from './agent-env-mcp-server/src/lib/team-memory-policy.js'
import type { FleetCoordinatorStore } from './agent-env-mcp-server/src/lib/fleet-coordinator.js'
import {
  type ModelBenchmarkStore,
} from './agent-env-mcp-server/src/lib/model-benchmark.js'
import {
  inspectToolOutput,
} from './agent-env-mcp-server/src/lib/output-guardrail.js'
import { analyzeTraceAnomalies } from './agent-env-mcp-server/src/lib/trace-anomaly.js'
import { buildToolObservability, toolGroupFor, type ToolObservabilityRow } from './agent-env-mcp-server/src/lib/tool-observability.js'
import { EFFECT_STATUSES } from './agent-env-mcp-server/src/lib/observability-effect.js'
import type { SlaDeliveryService } from './agent-env-mcp-server/src/lib/sla-delivery.js'
import { SLA_DELIVERY_MAX_RECORDS, SLA_QUEUE_HISTORY_MAX, SLA_QUEUE_MAX_JOBS, SLA_DEAD_LETTER_MAX, SLA_DEAD_LETTER_MAX_AGE_MS, SLA_DELIVERY_DEDUPE_TTL_MS, defaultSlaTemplate } from './agent-env-mcp-server/src/lib/sla-delivery-constants.js'
import { SLA_EXPORT_CHAIN_MAX_ENTRIES, SLA_EXPORT_CHAIN_MAX_AGE_MS, SLA_EXPORT_DIR_MAX_BYTES, SLA_EXPORT_FILE_MAX_COUNT } from './agent-env-mcp-server/src/lib/sla-metrics-export-limits.js'
import type { SlaMetricsFormat } from './agent-env-mcp-server/src/lib/sla-metrics-export.js'
// R565: SLA metrics export helpers are route-only; load them on first use so
// cold start does not parse or execute the signing, hashing and rendering code.
const loadSlaMetricsExport = () => import('./src/server/route-helpers-r566.js')
const loadSkillSemantic = () => import('./src/server/route-helpers-r566.js')
import { resolveSlaRoute } from './agent-env-mcp-server/src/lib/sla-routing.js'
import { buildOsirisFeedbackReadModel, buildOsirisTaskLoop } from './agent-env-mcp-server/src/lib/osiris-feedback.js'
import {
  buildOsirisLoopReadModel,
  isOsirisLoopEnvelope,
  parseOsirisLoopFeedback,
} from './agent-env-mcp-server/src/lib/osiris-loop.js'
import { resolveRequestUserLanguage } from './agent-env-mcp-server/src/lib/user-language.js'
import { writeLog as writeStructuredLog } from './agent-env-mcp-server/src/lib/structured-log.js'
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
import type { listTaskArchiveFiles, readTaskArchiveAnchorFile, readTaskArchiveKeyRing, readTaskArchiveEntries, rotateTaskArchiveSigningKey, resignTaskArchiveManifest, TaskArchiveIntegrityError } from './agent-env-mcp-server/src/lib/task-archive.js'
import { compareRetentionAuditNewer, encodeRetentionAuditCursor, parseRetentionAuditCursor, retentionAuditFilterContext } from './agent-env-mcp-server/src/lib/retention-audit-cursor.js'
import { TASK_MAX_AGE_DAYS, TASK_MAX_STORED } from './agent-env-mcp-server/src/store/observability-task-constants.js'
import type { pruneObservabilityTasks, validateTaskEvidence, ObservabilityTask, TaskQueueInput, TaskRegressionInput, TaskSurfacePin } from './agent-env-mcp-server/src/store/observability-tasks.js'
import type { fetchPrivateRepoSkillText, validateRepoUrlNoEmbeddedCredentials } from './agent-env-mcp-server/src/lib/private-repo-auth.js'
import type { previewSkillUpdateDiff, searchUnifiedCatalog, CatalogProvider, UnifiedCatalogInput } from './agent-env-mcp-server/src/lib/unified-catalog.js'
import { probeHostCli } from './agent-env-mcp-server/src/lib/host-cli-probe.js'
import { HostCliOpError, HostCliOpLedger } from './agent-env-mcp-server/src/lib/host-cli-ops.js'
import { previewCronSchedule } from './agent-env-mcp-server/src/lib/schedule-preview.js'
import type { lookupLibraryDocs } from './agent-env-mcp-server/src/lib/docs-lookup.js'
import type { queryForgeApi } from './agent-env-mcp-server/src/lib/forge-api.js'
import type { inspectNetworkTarget } from './agent-env-mcp-server/src/lib/net-inspect.js'
import type { fetchWebIntel } from './agent-env-mcp-server/src/lib/research-feeds.js'
import type { discoverMcpRegistryServers } from './agent-env-mcp-server/src/lib/registry-discover.js'
import type { runWebSearch, WebSearchProvider } from './agent-env-mcp-server/src/lib/web-search.js'
import { checkToolchain } from './agent-env-mcp-server/src/env/toolchain.js'
import { runDueGoldenEvaluations } from './agent-env-mcp-server/src/eval/nightly.js'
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
import { encodeEventCursor } from './agent-env-mcp-server/src/store/events.js'
import { webhooksEnabled } from './agent-env-mcp-server/src/store/webhooks.js'
import type { OAuthResult, OAuthSession } from './src/server/oauth.js'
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
import type { collectProductReport } from './agent-env-mcp-server/src/product/metrics.js'
import type { evaluateSloAlertChanges } from './agent-env-mcp-server/src/product/slo-alerts.js'
import { localizeSeed } from './agent-env-mcp-server/src/lib/seed-lang.js'
import { resolveMcpLang, resolveServerLang, st } from './src/server/i18n-server.js'
import { isProbeLang } from './src/lib/tool-search-probe.js'
import { computeBudgetHistoryForecast, summarizeBudgetRange } from './src/lib/budget-history.js'
import { localizeServerErrorPayload, localizeServerText } from './src/server/error-i18n.js'
import { extendedBrowserEnabled, extendedReportsEnabled, extendedVerifyEnabled, extendedWorkflowsEnabled } from './src/server/consolidated-features.js'
import { previousAssets } from './src/server/previous-assets.js'
import { storagePressure } from './src/server/storage-pressure.js'
import { startupTiming } from './src/server/startup-timing.js'
import { observeDashboardRead } from './src/server/dashboard-read.js'
import type { AutoUpdateManager, AutoUpdateDeps } from './src/server/auto-update.js'
import { readAutoUpdateConfig, type AutoUpdateConfig } from './src/server/auto-update-config.js'
import { buildMcpServerInstance, createLazyServiceProxy, createUnifiedStores, resetLazyToolCaches, runWithMcpRequestState, type UnifiedStores } from './agent-env-mcp-server/src/runtime.js'
import { ClientRootsRegistry } from './agent-env-mcp-server/src/lib/client-roots.js'
import { consoleRoot, shippedAsset, stdioEntry } from './agent-env-mcp-server/src/lib/asset-paths.js'
import { readSurfacePin } from './agent-env-mcp-server/src/lib/surface-pin.js'
import { surfaceDigestEntry } from './agent-env-mcp-server/src/lib/surface-manifest.js'
import { neutralizeDiscoveryValue } from './agent-env-mcp-server/src/lib/discovery-neutralize.js'
import { bridgeServersForOperator } from './agent-env-mcp-server/src/store/bridge.js'
import { clientDeclaresMcpApps } from './agent-env-mcp-server/src/mcp-apps/spec.js'
import { createDemoGitService } from './src/server/demo-git.js'
import type { GitService } from './agent-env-mcp-server/src/git/service.js'
import { CODE_HEALTH_ACTIONS, CODE_HEALTH_MAX_FINDINGS } from './agent-env-mcp-server/src/lib/code-health-constants.js'
import type { analyzeCodeHealth } from './agent-env-mcp-server/src/lib/code-health.js'
import type { parseUnifiedDiff } from './agent-env-mcp-server/src/lib/code-intel.js'
import { GroundedReflectionStore } from './agent-env-mcp-server/src/store/grounded-reflections.js'
import { OutcomeStore } from './agent-env-mcp-server/src/store/outcomes.js'
import type { buildCycleProposals, renderContinuousImprovementReport, IMPROVEMENT_CATEGORIES, IMPROVEMENT_DECISIONS, ImprovementCategory, ImprovementDecision } from './agent-env-mcp-server/src/store/continuous-improvement.js'
import type { collectCycleInput, collectKpiReport, ContinuousImprovementDeps } from './agent-env-mcp-server/src/tools/continuous-improvement.js'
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
import type { resolvePromptSkill } from './agent-env-mcp-server/src/lib/prompt-skill.js'
import { approvedVersion } from './agent-env-mcp-server/src/lib/skill-approval.js'
import type { catalogSchedule, loadCatalog } from './agent-env-mcp-server/src/sources/catalog.js'
import { SKILL_SYNC_MAX_RUNS, SKILL_SYNC_MAX_BACKOFFS, SKILL_SYNC_MAX_STATE_BYTES } from './agent-env-mcp-server/src/sources/sync-constants.js'
import { SkillSyncService } from './agent-env-mcp-server/src/sources/sync.js'
import type { importFromSource } from './agent-env-mcp-server/src/sources/import.js'
import type { previewRepoSkills } from './agent-env-mcp-server/src/sources/repo.js'
import {
  buildAgentExecutiveSummary,
  type DojoTemplateCategory,
} from './agent-env-mcp-server/src/store/dojo-templates-executive.js'
import type { CronJobRecord, WebhookRecord } from './agent-env-mcp-server/src/store/automations.js'
import type { GOAL_CRITERION_KINDS, GOAL_PRIORITIES, GOAL_STATUSES } from './agent-env-mcp-server/src/store/goals.js'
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
  resolveTokenBudgetConfig,
  tokenBudgetWindow,
} from './agent-env-mcp-server/src/lib/token-period-budget.js'
import {
  configAuditSigningMetadata,
  envHasConfigAuditKeyring,
  resolveConfigAuditKeyring,
  signConfigAuditBody,
  verifyConfigAuditSignature,
} from './agent-env-mcp-server/src/lib/config-audit-signing.js'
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
import { buildUsageBudget, newSessionId } from './agent-env-mcp-server/src/lib/usage-budget.js'
import type { executeWorkflowDefinition } from './agent-env-mcp-server/src/tools/workflows.js'
import type { AgentRunnerManager, evaluateRunAgainstSuite, generateSessionReflectionWithGemini, indexEntityEmbedding, isGeminiConfigured, querySemanticEmbeddings, ServerEventHub } from './src/server/ai-engine.js'
import type { BatchRunnerManager } from './src/server/batch-runner.js'
import type { CollaborationRunnerManager } from './src/server/collab-runner.js'
import type { InferenceLatencyMonitorStore } from './src/server/latency-monitor.js'
import { seedInitialWorkspaceIfEmpty } from './src/server/seed.js'
import type { DojoReplayStore } from './src/server/timeline-debugger.js'
import type { MemoryFusionStore } from './src/server/memory-fusion.js'
import type { TracePromptOptimizerStore } from './src/server/trace-prompt-optimizer.js'
import type { TrainingSessionStore } from './src/server/training-sessions.js'
import { GlobalResourceGovernorService } from './src/server/resource-governor.js'
import { DojoTaskSchedulerService } from './src/server/dojo-scheduler.js'
import { ALL_AUTO_MILESTONES } from './agent-env-mcp-server/src/store/snapshots.js'
const __lazy568e_0 = () => import('./agent-env-mcp-server/src/lib/code-health.js')
const __lazy568c_0 = () => import('./agent-env-mcp-server/src/lib/prompt-skill.js')
const __lazy568b_0 = () => import('./agent-env-mcp-server/src/lib/skill-repo-preview.js')
const __lazy568b_1 = () => import('./agent-env-mcp-server/src/sources/catalog.js')
const __lazy568_0 = () => import('./agent-env-mcp-server/src/ai/router.js')
const __lazy568_1 = () => import('./agent-env-mcp-server/src/lib/private-repo-auth.js')
const __lazy568_2 = () => import('./agent-env-mcp-server/src/lib/unified-catalog.js')
const __lazy568_3 = () => import('./agent-env-mcp-server/src/lib/docs-lookup.js')
const __lazy568_4 = () => import('./agent-env-mcp-server/src/lib/forge-api.js')
const __lazy568_5 = () => import('./agent-env-mcp-server/src/lib/net-inspect.js')
const __lazy568_6 = () => import('./agent-env-mcp-server/src/lib/research-feeds.js')
const __lazy568_7 = () => import('./agent-env-mcp-server/src/lib/registry-discover.js')
const __lazy568_8 = () => import('./agent-env-mcp-server/src/lib/web-search.js')
const __lazy568_9 = () => import('./agent-env-mcp-server/src/product/metrics.js')
const __lazy568_10 = () => import('./agent-env-mcp-server/src/product/slo-alerts.js')
const __lazy568_11 = () => import('./agent-env-mcp-server/src/lib/code-intel.js')
const __lazy568_12 = () => import('./agent-env-mcp-server/src/sources/import.js')
const __lazy568_13 = () => import('./agent-env-mcp-server/src/sources/repo.js')
const __lazy568_14 = () => import('./agent-env-mcp-server/src/tools/workflows.js')
const __lazy_0 = () => import('./agent-env-mcp-server/src/lib/task-archive.js')
const __lazy_1 = () => import('./agent-env-mcp-server/src/store/observability-tasks.js')
const __lazy_2 = () => import('./agent-env-mcp-server/src/store/continuous-improvement.js')
const __lazy_3 = () => import('./agent-env-mcp-server/src/tools/continuous-improvement.js')
const __lazy_4 = () => import('./agent-env-mcp-server/src/store/goals.js')
const __lazy_5 = () => import('./src/server/ai-engine.js')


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

export interface AuthenticatedCaller {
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

export interface McpExchangeState {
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

export interface LegacyMcpSession {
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

export interface LegacyInFlightEntry {
  key: string
  sessionId: string
  ownerKey: string
  requestId: string | number
  method: string
  controller: AbortController
  startedAt: number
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

function constantTimeMatch(a: string, b: string): boolean {
  const bufA = Buffer.from(a)
  const bufB = Buffer.from(b)
  if (bufA.length !== bufB.length) return false
  return timingSafeEqual(bufA, bufB)
}

function hashPasscode(passcode: string, saltHex: string): string {
  return scryptSync(passcode, Buffer.from(saltHex, 'hex'), 64).toString('hex')
}

import {
  REQUEST_BODY_FORM_LIMIT_BYTES,
  REQUEST_BODY_JSON_LIMIT_BYTES,
  SUPPORTED_REQUEST_ENCODINGS,
  createRequestBodyParser,
  createRequestGuard,
  gzipAssets,
  startupDiag,
} from './src/server/request-middleware.js'
export {
  REQUEST_BODY_FORM_LIMIT_BYTES,
  REQUEST_BODY_JSON_LIMIT_BYTES,
  SUPPORTED_REQUEST_ENCODINGS,
  startupDiag,
} from './src/server/request-middleware.js'
import {
  changedFilesForHealthRef,
  createMcpClient,
  isValidChangedSinceRef,
  markFeedbackEntryForRead,
  readProfileTokenCostArtifact,
  unavailableCodeHealthActions,
} from './src/server/health-helpers.js'
import { createObservabilityHelpers } from './src/server/observability-helpers.js'
import { OSIRIS_STALL_ALERTS_MAX, OSIRIS_STALL_DAILY_KEY_MAX_AGE_MS, OSIRIS_STALL_WATCH_MAX_TASKS, createTaskStallHelpers } from './src/server/task-stall-helpers.js'
import { createSlaMetricsHelpers } from './src/server/sla-metrics-helpers.js'
import type { SlaMetricsChainState } from './src/server/sla-metrics-helpers.js'
import { createTaskSlaHelpers } from './src/server/task-sla-helpers.js'
import { createRetentionHelpers } from './src/server/retention-helpers.js'
import type { RetentionStateName, RetentionScheduleWindow, RetentionScheduleMaintenanceWindow, RetentionScheduleQuietWindow, RetentionScheduleTemplateRule, RetentionStateLimits, RetentionScheduleConfig, RetentionRuntimeState } from './src/server/retention-helpers.js'
import {
  applyHttpServerRequestLimits,
  consoleBindHost,
  listenWithUpstreamReprobe,
  serveConsoleClient,
} from './src/server/http-lifecycle.js'
export {
  applyHttpServerRequestLimits,
  consoleBindHost,
  listenWithUpstreamReprobe,
  serveConsoleClient,
} from './src/server/http-lifecycle.js'

startupDiag('modules-loaded')

installStderrRedaction()

interface RetentionPruneRunInput {
  actor: string
  actorTokenId: string | null
  trigger: 'operator' | 'schedule'
  manual?: boolean
  dryRunOverride?: boolean
  simulateError?: boolean
}

export interface ScopeElevation {
  callerKey: string
  tokenId: string | null
  label: string
  role: string
  scope: 'mcp:write'
  grantedAt: string
  expiresAt: number
  ttlSeconds: number
  source: string
}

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
  const slaDelivery = createLazyServiceProxy<SlaDeliveryService>('slaDelivery', async () => {
    const mod = await import('./agent-env-mcp-server/src/lib/sla-delivery.js')
    return new mod.SlaDeliveryService(join(stores.config.home, 'sla-deliveries.json'))
  })
  const skillSync = new SkillSyncService(stores.sources, stores.config, {
    skills: stores.skills,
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
  const retentionRuntime: RetentionRuntimeState = {
    retentionPruneTimer: null,
    retentionPruneNextRunAt: null,
    retentionScheduleStartedAt: null,
    retentionScheduleRuntime: null,
  }
  // R562: safe auto-update facade; the 68 KB manager module loads on first use
  // and config access stays in the tiny auto-update-config module.
  const autoUpdateConfig: AutoUpdateConfig = {
    ...readAutoUpdateConfig(options?.autoUpdate?.env ?? process.env, baseConfig.home),
    ...(options?.autoUpdate?.config ?? {}),
  }
  let autoUpdateManagerPromise: Promise<AutoUpdateManager> | null = null
  let pendingRestartHandler: Parameters<AutoUpdateManager['setRestartHandler']>[0] | null = null
  const loadAutoUpdateManager = (): Promise<AutoUpdateManager> => {
    if (!autoUpdateManagerPromise) {
      autoUpdateManagerPromise = import('./src/server/route-helpers-r566.js').then((mod) => {
        const instance = new mod.AutoUpdateManager(baseConfig.home, options?.autoUpdate)
        if (pendingRestartHandler) instance.setRestartHandler(pendingRestartHandler)
        return instance
      })
    }
    return autoUpdateManagerPromise
  }
  const autoUpdate = {
    config: autoUpdateConfig,
    setRestartHandler(handler: Parameters<AutoUpdateManager['setRestartHandler']>[0]): void {
      pendingRestartHandler = handler
      if (autoUpdateManagerPromise) {
        void autoUpdateManagerPromise.then((instance) => instance.setRestartHandler(handler)).catch((error) => {
          logSafeError('[auto-update] restart handler failed', error)
        })
      }
    },
    async loadState() {
      return (await loadAutoUpdateManager()).loadState()
    },
    async snapshot() {
      return (await loadAutoUpdateManager()).snapshot()
    },
    async markBooted(): Promise<void> {
      if (!autoUpdateConfig.enabled) return
      await (await loadAutoUpdateManager()).markBooted()
    },
    async start(): Promise<void> {
      if (!autoUpdateConfig.enabled) return
      await (await loadAutoUpdateManager()).start()
    },
    async stop(): Promise<void> {
      if (!autoUpdateManagerPromise) return
      await (await autoUpdateManagerPromise).stop()
    },
  }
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

  const hub = new ((await __lazy_5()).ServerEventHub)()
  const runner = new ((await __lazy_5()).AgentRunnerManager)(stores, hub)
  const collabStore = stores.collaborations
  // R559: batch, collaboration and training route-only managers load on first use.
  const batchRunner = createLazyServiceProxy<BatchRunnerManager>(
    'batchRunner',
    async () => {
      const mod = await import('./src/server/batch-runner.js')
      return new mod.BatchRunnerManager(stores, runner, hub)
    },
    { skipWhenUnloaded: ['stopAll'] },
  )
  const collabRunner = createLazyServiceProxy<CollaborationRunnerManager>('collabRunner', async () => {
    const mod = await import('./src/server/collab-runner.js')
    return new mod.CollaborationRunnerManager(stores, collabStore, hub)
  })
  const trainingSessions = createLazyServiceProxy<TrainingSessionStore>('trainingSessions', async () => {
    const mod = await import('./src/server/training-sessions.js')
    return new mod.TrainingSessionStore(stores)
  })
  const latencyMonitor = createLazyServiceProxy<InferenceLatencyMonitorStore>('latencyMonitor', async () => {
    const mod = await import('./src/server/latency-monitor.js')
    return new mod.InferenceLatencyMonitorStore(stores)
  })
  // R560: timeline debugger, memory fusion and trace prompt optimizer load on first route use.
  let timelineDebuggerModulePromise: Promise<typeof import('./src/server/timeline-debugger.js')> | null = null
  const loadTimelineDebugger = (): Promise<typeof import('./src/server/timeline-debugger.js')> =>
    (timelineDebuggerModulePromise ??= import('./src/server/timeline-debugger.js'))
  const dojoReplayStore = createLazyServiceProxy<DojoReplayStore>('dojoReplayStore', async () => {
    const mod = await loadTimelineDebugger()
    const instance = new mod.DojoReplayStore(stores.config.home)
    await instance.init()
    return instance
  })
  const memoryFusionStore = createLazyServiceProxy<MemoryFusionStore>('memoryFusionStore', async () => {
    const mod = await import('./src/server/memory-fusion.js')
    const instance = new mod.MemoryFusionStore(stores.config.home)
    await instance.init(stores)
    return instance
  })
  const tracePromptOptimizer = createLazyServiceProxy<TracePromptOptimizerStore>('tracePromptOptimizer', async () => {
    const mod = await import('./src/server/trace-prompt-optimizer.js')
    const instance = new mod.TracePromptOptimizerStore(stores.config.home)
    await instance.init()
    return instance
  })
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

  interface HeaderCompatibilityClient {
    client: string
    requests: number
    withHeaders: number
    headerless: number
    mismatches: number
    methodMismatches: number
    nameMismatches: number
    logOnlyAllowed: number
    rejected: number
    lastSeenAt: string
    lastMismatchAt: string | null
  }
  interface HeaderCompatibilityBreakdown {
    requests: number
    withHeaders: number
    headerless: number
    mismatches: number
    methodMismatches: number
    nameMismatches: number
    logOnlyAllowed: number
    rejected: number
    lastSeenAt: string
    lastMismatchAt: string | null
  }
  interface HeaderCompatibilityMethod extends HeaderCompatibilityBreakdown {
    method: string
  }
  interface HeaderCompatibilityTool extends HeaderCompatibilityBreakdown {
    tool: string
  }
  interface HeaderCompatibilityTrendBucket {
    bucketStart: string
    requests: number
    mismatches: number
  }
  interface HeaderCompatibilityMethodBucket extends HeaderCompatibilityBreakdown {
    method: string
    bucketStart: string
  }
  const headerCompatibilityMetrics = {
    startedAt: new Date().toISOString(),
    requests: 0,
    withHeaders: 0,
    headerless: 0,
    mismatches: 0,
    methodMismatches: 0,
    nameMismatches: 0,
    logOnlyAllowed: 0,
    rejected: 0,
    clients: new Map<string, HeaderCompatibilityClient>(),
    methods: new Map<string, HeaderCompatibilityMethod>(),
    tools: new Map<string, HeaderCompatibilityTool>(),
    trend: new Map<string, HeaderCompatibilityTrendBucket>(),
    methodBuckets: new Map<string, HeaderCompatibilityMethodBucket>(),
    toolBuckets: new Map<string, { tool: string; bucketStart: string; requests: number; mismatches: number }>(),
    clientBuckets: new Map<string, { client: string; bucketStart: string; requests: number; mismatches: number }>(),
    mismatchAlertedClients: new Set<string>(),
    clientAlerts: [] as Array<{ at: string; client: string; method: string | null; tool: string | null; mismatches?: number; threshold?: number; message: string }>,
  }
  function applyBreakdown(delta: {
    label: string
    map: Map<string, HeaderCompatibilityBreakdown>
    labelField: 'method' | 'tool'
    cap: number
    input: {
      hasHeaders: boolean
      mismatch: boolean
      methodMismatch?: boolean
      nameMismatch?: boolean
      logOnlyAllowed?: boolean
      rejected?: boolean
    }
    nowIso: string
  }): void {
    const { map, label, input, nowIso } = delta
    let row = map.get(label) as (HeaderCompatibilityBreakdown & Record<string, unknown>) | undefined
    if (!row) {
      if (map.size >= delta.cap) return
      row = {
        requests: 0,
        withHeaders: 0,
        headerless: 0,
        mismatches: 0,
        methodMismatches: 0,
        nameMismatches: 0,
        logOnlyAllowed: 0,
        rejected: 0,
        lastSeenAt: nowIso,
        lastMismatchAt: null,
        [delta.labelField]: label,
      }
      map.set(label, row)
    }
    row.requests += 1
    if (input.hasHeaders) row.withHeaders += 1
    else row.headerless += 1
    row.lastSeenAt = nowIso
    if (input.mismatch) {
      row.mismatches += 1
      if (input.methodMismatch) row.methodMismatches += 1
      if (input.nameMismatch) row.nameMismatches += 1
      if (input.logOnlyAllowed) row.logOnlyAllowed += 1
      if (input.rejected) row.rejected += 1
      row.lastMismatchAt = nowIso
    }
  }
  function recordHeaderCompatibility(input: {
    client: string
    hasHeaders: boolean
    mismatch: boolean
    method?: string | null
    tool?: string | null
    methodMismatch?: boolean
    nameMismatch?: boolean
    logOnlyAllowed?: boolean
    rejected?: boolean
  }): void {
    const nowMs = Date.now()
    const nowIso = new Date(nowMs).toISOString()
    const bucketStart = new Date(Math.floor(nowMs / 60_000) * 60_000).toISOString()
    headerCompatibilityMetrics.requests += 1
    if (input.hasHeaders) headerCompatibilityMetrics.withHeaders += 1
    else headerCompatibilityMetrics.headerless += 1
    if (input.mismatch) {
      headerCompatibilityMetrics.mismatches += 1
      if (input.methodMismatch) headerCompatibilityMetrics.methodMismatches += 1
      if (input.nameMismatch) headerCompatibilityMetrics.nameMismatches += 1
      if (input.logOnlyAllowed) headerCompatibilityMetrics.logOnlyAllowed += 1
      if (input.rejected) headerCompatibilityMetrics.rejected += 1
    }
    const name = (input.client || 'unknown').slice(0, 120)
    let client = headerCompatibilityMetrics.clients.get(name)
    if (!client) {
      if (headerCompatibilityMetrics.clients.size < 200) {
        client = {
          client: name,
          requests: 0,
          withHeaders: 0,
          headerless: 0,
          mismatches: 0,
          methodMismatches: 0,
          nameMismatches: 0,
          logOnlyAllowed: 0,
          rejected: 0,
          lastSeenAt: nowIso,
          lastMismatchAt: null,
        }
        headerCompatibilityMetrics.clients.set(name, client)
      }
    }
    if (client) {
      client.requests += 1
      if (input.hasHeaders) client.withHeaders += 1
      else client.headerless += 1
      client.lastSeenAt = nowIso
      if (input.mismatch) {
        client.mismatches += 1
        if (input.methodMismatch) client.methodMismatches += 1
        if (input.nameMismatch) client.nameMismatches += 1
        if (input.logOnlyAllowed) client.logOnlyAllowed += 1
        if (input.rejected) client.rejected += 1
        client.lastMismatchAt = nowIso
      }
    }
    const method = (input.method ?? 'unknown').trim().slice(0, 120) || 'unknown'
    applyBreakdown({
      label: method,
      map: headerCompatibilityMetrics.methods as unknown as Map<string, HeaderCompatibilityBreakdown>,
      labelField: 'method',
      cap: 100,
      input,
      nowIso,
    })
    if (input.tool && input.tool.trim()) {
      applyBreakdown({
        label: input.tool.trim().slice(0, 200),
        map: headerCompatibilityMetrics.tools as unknown as Map<string, HeaderCompatibilityBreakdown>,
        labelField: 'tool',
        cap: 200,
        input,
        nowIso,
      })
    }
    // R563: per-minute tool/client buckets feed compliance trend rows.
    if (input.tool && input.tool.trim()) {
      const toolName = input.tool.trim().slice(0, 200)
      const toolBucketKey = `${bucketStart}|${toolName}`
      let toolBucket = headerCompatibilityMetrics.toolBuckets.get(toolBucketKey)
      if (!toolBucket) {
        if (headerCompatibilityMetrics.toolBuckets.size >= 20000) {
          const oldestKeys = [...headerCompatibilityMetrics.toolBuckets.keys()].sort().slice(0, 5000)
          for (const key of oldestKeys) headerCompatibilityMetrics.toolBuckets.delete(key)
        }
        toolBucket = { tool: toolName, bucketStart, requests: 0, mismatches: 0 }
        headerCompatibilityMetrics.toolBuckets.set(toolBucketKey, toolBucket)
      }
      toolBucket.requests += 1
      if (input.mismatch) toolBucket.mismatches += 1
    }
    const clientBucketKey = `${bucketStart}|${name}`
    let clientBucket = headerCompatibilityMetrics.clientBuckets.get(clientBucketKey)
    if (!clientBucket) {
      if (headerCompatibilityMetrics.clientBuckets.size >= 20000) {
        const oldestKeys = [...headerCompatibilityMetrics.clientBuckets.keys()].sort().slice(0, 5000)
        for (const key of oldestKeys) headerCompatibilityMetrics.clientBuckets.delete(key)
      }
      clientBucket = { client: name, bucketStart, requests: 0, mismatches: 0 }
      headerCompatibilityMetrics.clientBuckets.set(clientBucketKey, clientBucket)
    }
    clientBucket.requests += 1
    if (input.mismatch) clientBucket.mismatches += 1
    // R558: per-minute method buckets keep the mode=methods CSV time filter exact.
    const methodBucketKey = `${bucketStart}|${method}`
    let methodBucket = headerCompatibilityMetrics.methodBuckets.get(methodBucketKey)
    if (!methodBucket) {
      if (headerCompatibilityMetrics.methodBuckets.size >= 20000) {
        const oldestKeys = [...headerCompatibilityMetrics.methodBuckets.keys()].sort().slice(0, 5000)
        for (const key of oldestKeys) headerCompatibilityMetrics.methodBuckets.delete(key)
      }
      methodBucket = {
        method,
        bucketStart,
        requests: 0,
        withHeaders: 0,
        headerless: 0,
        mismatches: 0,
        methodMismatches: 0,
        nameMismatches: 0,
        logOnlyAllowed: 0,
        rejected: 0,
        lastSeenAt: nowIso,
        lastMismatchAt: null,
      }
      headerCompatibilityMetrics.methodBuckets.set(methodBucketKey, methodBucket)
    }
    methodBucket.requests += 1
    if (input.hasHeaders) methodBucket.withHeaders += 1
    else methodBucket.headerless += 1
    methodBucket.lastSeenAt = nowIso
    if (input.mismatch) {
      methodBucket.mismatches += 1
      if (input.methodMismatch) methodBucket.methodMismatches += 1
      if (input.nameMismatch) methodBucket.nameMismatches += 1
      if (input.logOnlyAllowed) methodBucket.logOnlyAllowed += 1
      if (input.rejected) methodBucket.rejected += 1
      methodBucket.lastMismatchAt = nowIso
    }
    let trend = headerCompatibilityMetrics.trend.get(bucketStart)
    if (!trend) {
      trend = { bucketStart, requests: 0, mismatches: 0 }
      headerCompatibilityMetrics.trend.set(bucketStart, trend)
      if (headerCompatibilityMetrics.trend.size > 1440) {
        const oldest = [...headerCompatibilityMetrics.trend.keys()].sort()[0]
        if (oldest) headerCompatibilityMetrics.trend.delete(oldest)
      }
    }
    trend.requests += 1
    if (input.mismatch) trend.mismatches += 1
    const discrepancyThreshold = stores.runtimeSettings.getState().mcpNewClientDiscrepancyThreshold ?? 3
    if (
      input.mismatch &&
      client &&
      client.mismatches >= discrepancyThreshold &&
      !headerCompatibilityMetrics.mismatchAlertedClients.has(name)
    ) {
      headerCompatibilityMetrics.mismatchAlertedClients.add(name)
      const alert = {
        at: nowIso,
        client: name,
        method: input.method ?? null,
        tool: input.tool ?? null,
        mismatches: client.mismatches,
        threshold: discrepancyThreshold,
        message: `new client ${name} reached ${client.mismatches} header/body mismatch(es) (threshold ${discrepancyThreshold}) on ${input.method ?? 'unknown'}${input.tool ? ` (${input.tool})` : ''}`,
      }
      headerCompatibilityMetrics.clientAlerts.push(alert)
      if (headerCompatibilityMetrics.clientAlerts.length > 100) headerCompatibilityMetrics.clientAlerts.splice(0, headerCompatibilityMetrics.clientAlerts.length - 100)
      writeStructuredLog({
        level: 'warning',
        msg: `mcp header mismatch: new client alert client=${name} mismatches=${client.mismatches} threshold=${discrepancyThreshold} method=${input.method ?? 'unknown'} tool=${input.tool ?? 'none'} methodMismatch=${input.methodMismatch === true} nameMismatch=${input.nameMismatch === true}`,
        method: 'mcp',
      })
    }
  }
  function headerCompatibilitySnapshot(
    alertThresholdPct = 5,
    mode: 'error' | 'log-only' = 'error',
    newClientDiscrepancyThreshold = 3,
    trendMinutes = 60,
    methodAlertThresholds: Record<string, number> = {},
    methodMaxMismatchThresholds: Record<string, number> = {},
  ): Record<string, unknown> {
    const trendCutoff = Date.now() - trendMinutes * 60_000
    const rate = (part: number, whole: number): number => (whole > 0 ? Math.round((part / whole) * 10000) / 100 : 0)
    const mismatchRatePct = rate(headerCompatibilityMetrics.mismatches, headerCompatibilityMetrics.requests)
    const hasRealMismatches = headerCompatibilityMetrics.mismatches > 0 && headerCompatibilityMetrics.requests > 0
    const methodAlerts = [...headerCompatibilityMetrics.methods.values()]
      .filter((entry) => entry.requests > 0)
      .map((entry) => {
        const thresholdPct = methodAlertThresholds[entry.method] ?? alertThresholdPct
        const maxMismatches = methodMaxMismatchThresholds[entry.method] ?? null
        const ratePct = rate(entry.mismatches, entry.requests)
        const pctOverride = Object.prototype.hasOwnProperty.call(methodAlertThresholds, entry.method)
        const maxOverride = Object.prototype.hasOwnProperty.call(methodMaxMismatchThresholds, entry.method)
        return {
          method: entry.method,
          thresholdPct,
          thresholdPctOverride: pctOverride,
          maxMismatches,
          override: pctOverride || maxOverride,
          mismatchRatePct: ratePct,
          mismatches: entry.mismatches,
          requests: entry.requests,
          active:
            entry.mismatches > 0 &&
            ((pctOverride && ratePct >= thresholdPct) || (maxOverride && maxMismatches !== null && entry.mismatches >= maxMismatches)),
        }
      })
      .filter((entry) => entry.active)
      .sort((a, b) => b.mismatchRatePct - a.mismatchRatePct || a.method.localeCompare(b.method))
    const globalAlertActive = hasRealMismatches && mismatchRatePct >= alertThresholdPct
    const alertActive = globalAlertActive || methodAlerts.length > 0
    const methodAlertText = methodAlerts
      .map((entry) => {
        const parts: string[] = []
        if (entry.thresholdPctOverride || entry.mismatchRatePct >= entry.thresholdPct) parts.push(`${entry.method} ${entry.mismatchRatePct}% >= ${entry.thresholdPct}%`)
        if (entry.maxMismatches !== null && entry.mismatches >= entry.maxMismatches) parts.push(`${entry.method} ${entry.mismatches} mismatches >= max ${entry.maxMismatches}`)
        return parts.length > 0 ? parts.join(' ') : `${entry.method} ${entry.mismatchRatePct}% >= ${entry.thresholdPct}%`
      })
      .join(', ')
    const affectedMethods = [...headerCompatibilityMetrics.methods.values()]
      .filter((entry) => entry.mismatches > 0)
      .sort((a, b) => b.mismatches - a.mismatches || b.requests - a.requests || a.method.localeCompare(b.method))
      .map((entry) => ({ method: entry.method, mismatches: entry.mismatches, requests: entry.requests }))
    const methodTrendByMethod = new Map<string, Array<{ bucketStart: string; requests: number; mismatches: number }>>()
    for (const bucket of headerCompatibilityMetrics.methodBuckets.values()) {
      const bucketMs = Date.parse(bucket.bucketStart)
      if (!Number.isFinite(bucketMs) || bucketMs < trendCutoff) continue
      const list = methodTrendByMethod.get(bucket.method) ?? []
      list.push({ bucketStart: bucket.bucketStart, requests: bucket.requests, mismatches: bucket.mismatches })
      methodTrendByMethod.set(bucket.method, list)
    }
    for (const list of methodTrendByMethod.values()) list.sort((a, b) => a.bucketStart.localeCompare(b.bucketStart))
    const toolTrendByTool = new Map<string, Array<{ bucketStart: string; requests: number; mismatches: number }>>()
    for (const bucket of headerCompatibilityMetrics.toolBuckets.values()) {
      const bucketMs = Date.parse(bucket.bucketStart)
      if (!Number.isFinite(bucketMs) || bucketMs < trendCutoff) continue
      const list = toolTrendByTool.get(bucket.tool) ?? []
      list.push({ bucketStart: bucket.bucketStart, requests: bucket.requests, mismatches: bucket.mismatches })
      toolTrendByTool.set(bucket.tool, list)
    }
    for (const list of toolTrendByTool.values()) list.sort((a, b) => a.bucketStart.localeCompare(b.bucketStart))
    const clientTrendByClient = new Map<string, Array<{ bucketStart: string; requests: number; mismatches: number }>>()
    for (const bucket of headerCompatibilityMetrics.clientBuckets.values()) {
      const bucketMs = Date.parse(bucket.bucketStart)
      if (!Number.isFinite(bucketMs) || bucketMs < trendCutoff) continue
      const list = clientTrendByClient.get(bucket.client) ?? []
      list.push({ bucketStart: bucket.bucketStart, requests: bucket.requests, mismatches: bucket.mismatches })
      clientTrendByClient.set(bucket.client, list)
    }
    for (const list of clientTrendByClient.values()) list.sort((a, b) => a.bucketStart.localeCompare(b.bucketStart))
    const reason = globalAlertActive
      ? `${headerCompatibilityMetrics.mismatches} mismatch(es) in ${headerCompatibilityMetrics.requests} request(s) (${mismatchRatePct}% >= ${alertThresholdPct}% threshold)${methodAlertText ? `; method alerts: ${methodAlertText}` : ''}`
      : methodAlerts.length > 0
        ? `Method alert: ${methodAlertText} (${headerCompatibilityMetrics.mismatches} mismatch(es) in ${headerCompatibilityMetrics.requests} request(s), global rate ${mismatchRatePct}% below ${alertThresholdPct}% threshold)`
        : hasRealMismatches
          ? `${headerCompatibilityMetrics.mismatches} mismatch(es) in ${headerCompatibilityMetrics.requests} request(s) (${mismatchRatePct}% below ${alertThresholdPct}% threshold)`
          : 'No header/body mismatches recorded.'
    return {
      startedAt: headerCompatibilityMetrics.startedAt,
      trackedSessions: externalMcpSessions.size,
      requests: headerCompatibilityMetrics.requests,
      withHeaders: headerCompatibilityMetrics.withHeaders,
      headerless: headerCompatibilityMetrics.headerless,
      mismatches: headerCompatibilityMetrics.mismatches,
      methodMismatches: headerCompatibilityMetrics.methodMismatches,
      nameMismatches: headerCompatibilityMetrics.nameMismatches,
      logOnlyAllowed: headerCompatibilityMetrics.logOnlyAllowed,
      rejected: headerCompatibilityMetrics.rejected,
      mismatchRatePct,
      headerlessRatePct: rate(headerCompatibilityMetrics.headerless, headerCompatibilityMetrics.requests),
      alertThresholdPct,
      newClientDiscrepancyThreshold,
      methodAlertThresholds,
      methodMaxMismatchThresholds,
      trendRangeMinutes: trendMinutes,
      alert: {
        active: alertActive,
        thresholdPct: alertThresholdPct,
        mismatchRatePct,
        mismatches: headerCompatibilityMetrics.mismatches,
        requests: headerCompatibilityMetrics.requests,
        reason,
        methodAlerts,
      },
      suggestion:
        alertActive
          ? {
              switchToLogOnly: mode !== 'log-only',
              recommendedMode: 'log-only',
              reason: `Real mismatches: ${headerCompatibilityMetrics.mismatches} of ${headerCompatibilityMetrics.requests} requests (${mismatchRatePct}%) exceed the ${alertThresholdPct}% threshold${methodAlerts.length ? `; method alerts: ${methodAlertText}` : ''}${affectedMethods.length ? `; affected methods: ${affectedMethods.map((item) => `${item.method} (${item.mismatches})`).join(', ')}` : ''}. Review clients before switching; mode is not changed automatically.`,
              thresholdPct: alertThresholdPct,
              mismatchRatePct,
              mismatches: headerCompatibilityMetrics.mismatches,
              requests: headerCompatibilityMetrics.requests,
              affectedMethods,
            }
          : null,
      clients: [...headerCompatibilityMetrics.clients.values()]
        .map((client) => ({
          ...client,
          mismatchRatePct: rate(client.mismatches, client.requests),
          trend: clientTrendByClient.get(client.client) ?? [],
        }))
        .sort((a, b) => b.mismatches - a.mismatches || b.requests - a.requests || a.client.localeCompare(b.client))
        .slice(0, 50),
      byMethod: [...headerCompatibilityMetrics.methods.values()]
        .map((entry) => ({
          ...entry,
          mismatchRatePct: rate(entry.mismatches, entry.requests),
          alertThresholdPct: methodAlertThresholds[entry.method] ?? alertThresholdPct,
          alertMaxMismatches: methodMaxMismatchThresholds[entry.method] ?? null,
          trend: methodTrendByMethod.get(entry.method) ?? [],
        }))
        .sort((a, b) => b.mismatches - a.mismatches || b.requests - a.requests || a.method.localeCompare(b.method)),
      byTool: [...headerCompatibilityMetrics.tools.values()]
        .map((entry) => ({
          ...entry,
          mismatchRatePct: rate(entry.mismatches, entry.requests),
          trend: toolTrendByTool.get(entry.tool) ?? [],
        }))
        .sort((a, b) => b.mismatches - a.mismatches || b.requests - a.requests || a.tool.localeCompare(b.tool))
        .slice(0, 100),
      trend: [...headerCompatibilityMetrics.trend.values()]
        .filter((bucket) => {
          const ms = Date.parse(bucket.bucketStart)
          return Number.isFinite(ms) && ms >= trendCutoff
        })
        .sort((a, b) => a.bucketStart.localeCompare(b.bucketStart)),
      clientAlerts: headerCompatibilityMetrics.clientAlerts.slice(-50),
      alertedClients: [...headerCompatibilityMetrics.mismatchAlertedClients],
    }
  }
  function headerMethodRowsInRange(fromMs: number | null, toMs: number | null): Array<Record<string, unknown>> {
    const rows = new Map<
      string,
      HeaderCompatibilityBreakdown & { method: string; trend: Array<{ bucketStart: string; requests: number; mismatches: number }> }
    >()
    for (const bucket of headerCompatibilityMetrics.methodBuckets.values()) {
      const bucketMs = Date.parse(bucket.bucketStart)
      if (!Number.isFinite(bucketMs)) continue
      // Minute buckets overlap the range when any part of the minute is inside it.
      if (fromMs !== null && bucketMs + 60_000 <= fromMs) continue
      if (toMs !== null && bucketMs > toMs) continue
      let row = rows.get(bucket.method)
      if (!row) {
        row = {
          method: bucket.method,
          requests: 0,
          withHeaders: 0,
          headerless: 0,
          mismatches: 0,
          methodMismatches: 0,
          nameMismatches: 0,
          logOnlyAllowed: 0,
          rejected: 0,
          lastSeenAt: bucket.lastSeenAt,
          lastMismatchAt: bucket.lastMismatchAt,
          trend: [],
        }
        rows.set(bucket.method, row)
      }
      row.trend.push({ bucketStart: bucket.bucketStart, requests: bucket.requests, mismatches: bucket.mismatches })
      row.requests += bucket.requests
      row.withHeaders += bucket.withHeaders
      row.headerless += bucket.headerless
      row.mismatches += bucket.mismatches
      row.methodMismatches += bucket.methodMismatches
      row.nameMismatches += bucket.nameMismatches
      row.logOnlyAllowed += bucket.logOnlyAllowed
      row.rejected += bucket.rejected
      if (bucket.lastSeenAt > row.lastSeenAt) row.lastSeenAt = bucket.lastSeenAt
      if (bucket.lastMismatchAt && (!row.lastMismatchAt || bucket.lastMismatchAt > row.lastMismatchAt)) {
        row.lastMismatchAt = bucket.lastMismatchAt
      }
    }
    const rate = (part: number, whole: number): number => (whole > 0 ? Math.round((part / whole) * 10000) / 100 : 0)
    return [...rows.values()]
      .map((entry) => ({
        ...entry,
        trend: [...entry.trend].sort((a, b) => a.bucketStart.localeCompare(b.bucketStart)),
        mismatchRatePct: rate(entry.mismatches, entry.requests),
      }))
      .sort((a, b) => b.mismatches - a.mismatches || b.requests - a.requests || a.method.localeCompare(b.method))
  }
  function headerToolRowsInRange(fromMs: number | null, toMs: number | null): Array<Record<string, unknown>> {
    const rows = new Map<string, { tool: string; trend: Array<{ bucketStart: string; requests: number; mismatches: number }> }>()
    for (const bucket of headerCompatibilityMetrics.toolBuckets.values()) {
      const bucketMs = Date.parse(bucket.bucketStart)
      if (!Number.isFinite(bucketMs)) continue
      if (fromMs !== null && bucketMs + 60_000 <= fromMs) continue
      if (toMs !== null && bucketMs > toMs) continue
      let row = rows.get(bucket.tool)
      if (!row) {
        row = { tool: bucket.tool, trend: [] }
        rows.set(bucket.tool, row)
      }
      row.trend.push({ bucketStart: bucket.bucketStart, requests: bucket.requests, mismatches: bucket.mismatches })
    }
    return [...rows.values()].map((row) => ({ ...row, trend: [...row.trend].sort((a, b) => a.bucketStart.localeCompare(b.bucketStart)) }))
  }
  function headerClientRowsInRange(fromMs: number | null, toMs: number | null): Array<Record<string, unknown>> {
    const rows = new Map<string, { client: string; trend: Array<{ bucketStart: string; requests: number; mismatches: number }> }>()
    for (const bucket of headerCompatibilityMetrics.clientBuckets.values()) {
      const bucketMs = Date.parse(bucket.bucketStart)
      if (!Number.isFinite(bucketMs)) continue
      if (fromMs !== null && bucketMs + 60_000 <= fromMs) continue
      if (toMs !== null && bucketMs > toMs) continue
      let row = rows.get(bucket.client)
      if (!row) {
        row = { client: bucket.client, trend: [] }
        rows.set(bucket.client, row)
      }
      row.trend.push({ bucketStart: bucket.bucketStart, requests: bucket.requests, mismatches: bucket.mismatches })
    }
    return [...rows.values()].map((row) => ({ ...row, trend: [...row.trend].sort((a, b) => a.bucketStart.localeCompare(b.bucketStart)) }))
  }
  function envHeaderMismatchModeValue(): 'error' | 'log-only' | null {
    const raw = (process.env.MCP_HEADER_MISMATCH_MODE ?? process.env.AGENT_ENV_MCP_HEADER_MISMATCH_MODE ?? '').trim()
    if (!raw) return null
    const normalized = raw.toLowerCase().replace(/_/g, '-')
    return normalized === 'log-only' || normalized === 'log' || normalized === 'observe' ? 'log-only' : 'error'
  }
  function envLogOnlyUntilValue(): string | null | 'invalid' {
    const raw = (
      process.env.AGENT_ENV_MCP_HEADER_MISMATCH_LOG_ONLY_UNTIL ??
      process.env.MCP_HEADER_MISMATCH_LOG_ONLY_UNTIL ??
      ''
    ).trim()
    if (!raw) return null
    const parsed = Date.parse(raw)
    return Number.isFinite(parsed) ? new Date(parsed).toISOString() : 'invalid'
  }
  async function resolveHeaderMismatchRuntime(nowMs = Date.now()): Promise<{
    mode: 'error' | 'log-only'
    baseMode: 'error' | 'log-only'
    logOnlyUntil: string | null
    envOverride: 'error' | 'log-only' | null
    expired: boolean
    invalidEnvUntil: boolean
  }> {
    const envMode = envHeaderMismatchModeValue()
    const state = stores.runtimeSettings.getState()
    const baseMode = envMode ?? state.mcpHeaderMismatchMode ?? 'error'
    const envUntil = envLogOnlyUntilValue()
    if (envUntil === 'invalid') {
      return { mode: 'error', baseMode, logOnlyUntil: null, envOverride: envMode, expired: false, invalidEnvUntil: true }
    }
    const until = envUntil ?? state.mcpHeaderMismatchLogOnlyUntil
    if (baseMode === 'log-only' && until && nowMs >= Date.parse(until)) {
      const expired = await stores.runtimeSettings
        .expireHeaderMismatchWindow(until, 'system:header-mismatch-window')
        .catch(() => null)
      if (expired?.audited) {
        await stores.configAudit
          .record({
            actor: 'system:header-mismatch-window',
            actorRole: 'system',
            category: 'flag',
            action: 'auto_expire',
            target: 'mcp-headers.mode',
            before: { mode: 'log-only', logOnlyUntil: expired.previousUntil ?? until },
            after: { mode: 'error', logOnlyUntil: null, reason: 'log-only window expired' },
            note: `log-only window ${until} expired`,
          })
          .catch(() => undefined)
        writeStructuredLog({
          level: 'warning',
          msg: `mcp header mismatch mode: log-only window expired until=${until} mode=error`,
          method: 'mcp',
        })
      }
      return { mode: 'error', baseMode, logOnlyUntil: null, envOverride: envMode, expired: true, invalidEnvUntil: false }
    }
    return {
      mode: baseMode,
      baseMode,
      logOnlyUntil: until,
      envOverride: envMode,
      expired: false,
      invalidEnvUntil: false,
    }
  }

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
      const { dpopRequestUrl } = await import('./src/server/route-helpers-r567.js')
      const result = await (await getOAuthService()).verifyDpopForResource({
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
    return (await getOAuthService()).sessionFromToken(token)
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
  let oauthServicePromise: Promise<import('./src/server/oauth.js').OAuthService> | null = null
  const getOAuthService = () => {
    if (!oauthServicePromise) {
      oauthServicePromise = import('./src/server/oauth.js').then(({ OAuthService }) => new OAuthService({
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
  }))
    }
    return oauthServicePromise
  }

  const app = express()
  const requestLimits = resolveRequestLimits()
  // R455: rejected promises from async routes must reach the JSON error middleware.
  installAsyncRouteErrorForwarding(app)

  // Security headers for every response: no MIME sniffing, no framing, no
  // referrer leak, and a CSP that allows only this origin's own code.
  await (await import('./src/server/routes/r569-routes-2706.js')).register(app, { __lazy_5, app, createRequestBodyParser, createRequestGuard, requestLimits, requestLimitsHealthSummary, sendRedactedJson, stores })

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
      geminiConfigured: ((await __lazy_5()).isGeminiConfigured)(),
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
        if (grant.tokenId) await (await getOAuthService()).revokeByAccessTokenId(grant.tokenId).catch(() => null)
      } else {
        const caller = await authenticateTokenString(raw).catch(() => null)
        if (caller?.tokenId) await (await getOAuthService()).revokeByAccessTokenId(caller.tokenId).catch(() => null)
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
  await (await import('./src/server/routes/r569-routes-3262.js')).register(app, { AI_CATALOG_MEDIA_TYPE, AI_CATALOG_PATH, MCP_SETUP_MEDIA_TYPE, MCP_SETUP_PATH, SERVER_CARD_MEDIA_TYPE, SERVER_CARD_PATH, app, buildAiCatalog, buildMcpSetup, buildServerCard, describeError, firstHeaderValue, getOAuthService, manifestSigningEnabled, oauthClientKey, oauthFormBody, oauthSessionFromCookie, requestBaseUrl, sendDiscoveryDocument, sendManifestSigningError, sendOAuthResult, sendWellKnown, signedManifest, wellKnownVersion })
  app.options([SERVER_CARD_PATH, AI_CATALOG_PATH, MCP_SETUP_PATH], (_req, res) => {
    setDiscoveryCors(res)
    res.status(204).end()
  })
  await (await import('./src/server/routes/r569-routes-3407.js')).register(app, { MCP_PROFILE_IDS, AGENT_FEEDBACK_LINK, AGENT_FEEDBACK_MEDIA_TYPE, AGENT_ID_PATTERNS, APPROVAL_ID_HEADER, CODE_HEALTH_ACTIONS, CODE_HEALTH_MAX_FINDINGS, CURSOR_TOOL_LIMIT, ESTIMATED_TOKENS_PER_TOOL_SCHEMA, FEEDBACK_MAX_MESSAGE_CHARS, FEEDBACK_MAX_PER_HOUR, FEEDBACK_TYPES, InMemoryTransport, LIST_CACHE_HINTS, LIST_PAGE_SIZE, MCP_AUTH, MCP_CLIENT_PROFILES, MCP_ENDPOINT, MCP_PROTOCOL_ERAS, MCP_REGISTRY_NAME, MCP_SERVER_NAME, MCP_TRANSPORT, NEXT_STEP_GATEWAY, RunAdmissionError, TOOL_GROUPS, UNKNOWN_PROFILE_MESSAGE, WRITE_SCOPE, WebStandardStreamableHTTPServerTransport, __lazy568c_0, __lazy568e_0, __lazy_5, activeElevation, agentFeedbackDiscovery, app, artifactAccessFor, authDenial, batchRunner, bearerHash, buildMcpServerInstance, changedFilesForHealthRef, checkToolchain, clientDeclaresMcpApps, clientRootsRegistry, closeLegacySession, createMcpClient, createMcpHandler, describeError, dojoReplayStore, dpopChallenge, elevationLog, enforceTokenMcpPolicy, engineInfo, externalMcpSessions, extractCallerResult, firstHeaderValue, getResilienceService, guardHostAndOrigin, hasPostBody, hasScope, hasSeedRows, hasStandingWriteGrant, hub, indentCompactJson, internalErrorResponse, isExpectedParamHeaderRecovery, isLegacySwarmSimulation, isValidChangedSinceRef, legacyEventBuffer, legacyInFlight, legacyInFlightKey, legacyLimits, legacySessions, localizeServerText, logServerWarning, makeAuthorizationDenial, manifestSigningEnabled, mcpExchangeStorage, modernBusFor, newCorrelationId, newSessionId, notifyAlertResourceUpdated, notifyToolsListChanged, observeDashboardRead, ownerAccessFor, protectedResourceMetadataUrl, pruneLegacySessions, randomBytes, readProfileTokenCostArtifact, recordConfigAudit, recordHeaderCompatibility, redactText, redactTextKeepingFreshToken, requestBaseUrl, requestLimits, requireAdminScope, requireOperatorRole, requireScope, reserveScopeElevation, resolveHeaderMismatchRuntime, resolveMcpLang, resolveMcpProfileSelection, resolveRequestUserLanguage, resolveServerLang, runWithMcpRequestState, runner, sanitizeAgentLabel, sanitizeSessionId, scopeElevations, sendConsoleMcpError, sendDiscoveryDocument, sendManifestSigningError, sendRedactedJson, sendWellKnown, signedManifest, st, stdioEntry, stores, trackLegacyInFlight, unavailableCodeHealthActions, wellKnownVersion, writeStructuredLog, z })

  const catalogDefinitions = createCatalogCache()
  await (await import('./src/server/routes/r569-routes-5613.js')).register(app, { InMemoryTransport, MCP_CLIENT_PROFILES, TOOL_GROUPS, app, bridgeServersForOperator, buildMcpServerInstance, catalogDefinitions, createMcpClient, describeError, neutralizeDiscoveryValue, ownerAccessFor, requireScope, resolveMcpProfileSelection, sendRedactedJson, stores })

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

  await (await import('./src/server/routes/r569-routes-5802.js')).register(app, { app, artifactAccessFor, describeError, hub, neutralizeDiscoveryValue, recordConfigAudit, requireAdminScope, requireOperatorRole, requireScope, resetLazyToolCaches, sendConsoleMcpError, sendRedactedJson, stores, withInMemoryMcpClient, z })

  // --- Optimization Journal & Agent Insight Engine ---
  // D6: the product view and the product_metrics tool answer from the same module,
  // so the screen cannot show a number the files do not hold.
  // R223 (G4): one helper for the route, the tool path and the background
  // timer: compute the product report and emit aggregated SLO alert changes.
  const sloAlertStateFile = join(stores.config.home, 'slo-alert-state.json')
  async function collectProductReportWithAlerts(lang: 'pl' | 'en'): Promise<Awaited<ReturnType<typeof collectProductReport>>> {
    const outcomes = new OutcomeStore(stores.config.outcomesFile)
    const report = await ((await __lazy568_9()).collectProductReport)({
      traces: stores.traces,
      outcomes,
      receipts: new ReceiptStore(stores.config.receiptsFile),
      policies: stores.policies,
      reflections: new GroundedReflectionStore(stores.config.groundedReflectionsFile, outcomes, stores.traces),
      promotions: new PromotionStore(stores.config.promotionsFile),
    }, new Date(), lang)
    const evaluation = await ((await __lazy568_10()).evaluateSloAlertChanges)({
      report,
      stateFile: sloAlertStateFile,
      events: stores.events,
    }).catch(() => null)
    if (evaluation?.emitted) await notifyAlertResourceUpdated().catch(() => undefined)
    return report
  }

  await (await import('./src/server/routes/r569-routes-6037.js')).register(app, { app, collectProductReportWithAlerts, describeError, hub, requireAdminScope, requireOperatorRole, requireScope, sendRedactedJson, shippedAsset, stores })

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

  await (await import('./src/server/routes/r569-routes-6095.js')).register(app, { InMemoryTransport, OobApprovalStore, __lazy_2, __lazy_3, app, approvalsOutOfBandEnabled, buildMcpServerInstance, consentDenial, continuousImprovementDeps, createMcpClient, describeError, hub, newSessionId, notifyToolsListChanged, oobApprovalsFileFor, recordConfigAudit, requireAdminScope, requireOperatorRole, requireScope, sendRedactedJson, stores, z })

  // R550: server configuration audit trail and tool description approval gate.
  async function recordConfigAudit(
    req: Request,
    input: {
      category: 'key' | 'policy' | 'flag' | 'limit' | 'trusted_description' | 'other'
      action: string
      target: string
      before: unknown
      after: unknown
      note?: string | null
    },
  ): Promise<void> {
    const caller = (req as Request & { caller?: AuthenticatedCaller }).caller
    await stores.configAudit
      .record({
        actor: caller?.label ?? 'operator',
        actorRole: caller?.role ?? null,
        category: input.category,
        action: input.action,
        target: input.target,
        before: input.before ?? null,
        after: input.after ?? null,
        note: input.note ?? null,
      })
      .catch(() => undefined)
  }

  async function reconcileGateExpiry(): Promise<Array<{ subjectKind?: 'tool' | 'resource' | 'prompt' | 'skill'; subject?: string; tool: string; hash: string; description: string; source: string; approvedAt: string; approvedBy: string; expiresAt?: string | null }>> {
    const expired = stores.toolDescriptionGate.takeExpiredEvents(Date.now())
    for (const item of expired) {
      const kind = item.subjectKind ?? 'tool'
      const subject = item.subject ?? item.tool
      await stores.configAudit
        .record({
          actor: 'system:tool-description-expiry',
          actorRole: 'system',
          category: 'trusted_description',
          action: 'expire',
          target: kind !== 'tool' ? `${kind}:${subject}` : subject,
          before: {
            hash: item.hash,
            description: item.description,
            source: item.source,
            subjectKind: kind,
            approvedAt: item.approvedAt,
            approvedBy: item.approvedBy,
            expiresAt: item.expiresAt ?? null,
          },
          after: {
            approved: false,
            pendingKind: 'changed',
            expiresAt: item.expiresAt ?? null,
            expiredAt: new Date().toISOString(),
          },
          note: `approval expired at ${item.expiresAt ?? 'unknown'}`,
        })
        .catch(() => undefined)
    }
    const expiring = stores.toolDescriptionGate.takeExpiringApprovalEvents(Date.now())
    for (const item of expiring) {
      await stores.events
        .record({
          name: 'approval.expiring',
          ownerId: null,
          data: {
            tool: item.tool,
            subject: item.subject,
            subjectKind: item.subjectKind,
            hash: item.hash,
            expiresAt: item.expiresAt,
            msRemaining: item.msRemaining,
          },
        })
        .catch(() => undefined)
    }
    return expired
  }

  async function reconcileOldKeyExpiry(): Promise<void> {
    if (envHasConfigAuditKeyring()) return
    try {
      const result = await stores.configAuditKeyring.auditOldKeyExpiry(Date.now(), 'system:config-audit-keyring')
      if (!result.expired) return
      await stores.configAudit
        .record({
          actor: 'system:config-audit-keyring',
          actorRole: 'system',
          category: 'key',
          action: 'expire_old_keys',
          target: 'config-audit.signing-key',
          before: {
            activeKeyId: result.activeKeyId,
            oldKeyIds: result.oldKeyIds,
            transitionUntil: result.transitionUntil,
          },
          after: {
            activeKeyId: result.activeKeyId,
            expiredKeyIds: result.oldKeyIds,
            transitionUntil: result.transitionUntil,
            transitionExpired: true,
          },
          note: `old signing keys expired after ${result.transitionUntil}`,
        })
        .catch(() => undefined)
      writeStructuredLog({
        level: 'warning',
        msg: `config audit: old signing keys expired transitionUntil=${result.transitionUntil} active=${result.activeKeyId ?? 'none'} expiredKeys=${result.oldKeyIds.join(',')}`,
        method: 'config-audit',
      })
    } catch {
      // Keyring expiry audit must never block reads or exports.
    }
  }

  await (await import('./src/server/routes/r569-routes-6660.js')).register(app, { app, buildRetentionAuditXlsx, configAuditSigningMetadata, createHash, createHmac, describeError, envLogOnlyUntilValue, headerClientRowsInRange, headerCompatibilitySnapshot, headerMethodRowsInRange, headerToolRowsInRange, reconcileGateExpiry, reconcileOldKeyExpiry, recordConfigAudit, redactText, requireAdminScope, requireOperatorRole, requireScope, resolveConfigAuditKeyring, resolveHeaderMismatchRuntime, sendRedactedJson, signConfigAuditBody, stores, z })

  interface AnchorVerificationResult {
    ok: true
    status: 'ok' | 'mismatch'
    verified: boolean
    reason: string | null
    failedIndex: number | null
    anchorCount: number
    chainCount: number
    chainValid: boolean
    head: string | null
    checkedAt: string
  }
  let lastAutoAnchorMismatchFingerprint: string | null = null
  // Excludes chain count/head because recording the alert audit row changes those values.
  const anchorMismatchFingerprint = (verification: AnchorVerificationResult): string =>
    `${verification.reason ?? 'mismatch'}|${verification.chainValid}|${verification.anchorCount}|${verification.failedIndex ?? 'none'}`
  const verifyAnchorState = async (): Promise<AnchorVerificationResult> => {
    const checkedAt = new Date().toISOString()
    const chain = await stores.configAudit.verifyChain()
    const entries = await stores.configAudit.exportEntries({ limit: 100000 })
    const anchors = await stores.configAudit.readAnchorHistory()
    const keyring = stores.configAuditKeyring.snapshot()
    let reason: string | null = chain.valid ? null : `chain-invalid:${chain.reason ?? 'invalid'}`
    let failedIndex: number | null = null
    if (reason === null) {
      for (let index = 0; index < anchors.length; index += 1) {
        const entry = anchors[index]!
        const signature = verifyConfigAuditSignature({
          body: JSON.stringify(entry.anchor),
          signature: entry.signature,
          keyId: entry.keyId,
          persisted: keyring,
        })
        if (!signature.valid) {
          reason = 'anchor-signature-invalid'
          failedIndex = index
          break
        }
        const expectedPrev =
          index === 0
            ? null
            : createHash('sha256').update(JSON.stringify(anchors[index - 1]!.anchor)).digest('hex')
        if ((entry.anchor.prevAnchorHash ?? null) !== expectedPrev) {
          reason = 'anchor-chain-link'
          failedIndex = index
          break
        }
        if (entry.anchor.count < 0 || entry.anchor.count > entries.length) {
          reason = 'anchor-count-mismatch'
          failedIndex = index
          break
        }
        const prefixHead = entry.anchor.count === 0 ? null : entries[entry.anchor.count - 1]?.hash ?? null
        if (prefixHead !== (entry.anchor.head ?? null)) {
          reason = 'anchor-head-mismatch'
          failedIndex = index
          break
        }
      }
    }
    const rawLatest = await readFile(stores.configAudit.anchorPath, 'utf8').catch(() => null)
    if (reason === null && rawLatest) {
      type LatestAnchor = { anchor?: { count?: number; head?: string | null }; signature?: string; keyId?: string | null }
      let parsedLatest: LatestAnchor | null = null
      try {
        parsedLatest = JSON.parse(rawLatest) as LatestAnchor
      } catch {
        parsedLatest = null
      }
      const latestAnchor = parsedLatest?.anchor
      if (!latestAnchor || typeof latestAnchor.count !== 'number') {
        reason = 'anchor-file-invalid'
      } else {
        const sig = verifyConfigAuditSignature({
          body: JSON.stringify(latestAnchor),
          signature: parsedLatest?.signature ?? '',
          keyId: parsedLatest?.keyId ?? null,
          persisted: keyring,
        })
        if (!sig.valid) reason = 'anchor-file-signature-invalid'
        else if (anchors.length > 0) {
          const last = anchors[anchors.length - 1]!.anchor
          if (last.count !== latestAnchor.count || (last.head ?? null) !== (latestAnchor.head ?? null)) {
            reason = 'anchor-file-mismatch'
          }
        } else if (latestAnchor.count > entries.length) {
          reason = 'anchor-count-mismatch'
        } else {
          const prefixHead = latestAnchor.count === 0 ? null : entries[latestAnchor.count - 1]?.hash ?? null
          if (prefixHead !== (latestAnchor.head ?? null)) reason = 'anchor-head-mismatch'
        }
      }
    }
    const status = reason === null ? 'ok' : 'mismatch'
    return {
      ok: true,
      status,
      verified: status === 'ok',
      reason,
      failedIndex,
      anchorCount: anchors.length,
      chainCount: entries.length,
      chainValid: chain.valid,
      head: entries[entries.length - 1]?.hash ?? null,
      checkedAt,
    }
  }
  const auditAutomaticAnchorMismatch = async (
    req: Request,
    verification: AnchorVerificationResult,
    source: 'anchors' | 'manifest',
  ): Promise<boolean> => {
    if (verification.status === 'ok') {
      lastAutoAnchorMismatchFingerprint = null
      return false
    }
    const fingerprint = anchorMismatchFingerprint(verification)
    if (lastAutoAnchorMismatchFingerprint === fingerprint) return false
    lastAutoAnchorMismatchFingerprint = fingerprint
    await recordConfigAudit(req, {
      category: 'other',
      action: 'anchor_mismatch_alert',
      target: 'config-audit.anchor',
      before: {
        anchorCount: verification.anchorCount,
        chainCount: verification.chainCount,
        chainValid: verification.chainValid,
        head: verification.head,
      },
      after: {
        status: 'mismatch',
        reason: verification.reason,
        failedIndex: verification.failedIndex,
        source: `auto-${source}`,
        checkedAt: verification.checkedAt,
      },
      note: `automatic anchor verification mismatch (${source}): ${verification.reason ?? 'mismatch'}`,
    }).catch(() => undefined)
    return true
  }
  const anchorAlert = (verification: AnchorVerificationResult): { active: boolean; reason: string | null } => ({
    active: verification.status === 'mismatch',
    reason: verification.reason,
  })

  app.get('/api/config-audit/anchors', requireScope('traces:read'), requireAdminScope, async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    try {
      const anchors = await stores.configAudit.readAnchorHistory()
      const verification = await verifyAnchorState()
      await auditAutomaticAnchorMismatch(req, verification, 'anchors')
      sendRedactedJson(res, 200, {
        ok: true,
        count: anchors.length,
        anchors,
        verification,
        alert: anchorAlert(verification),
      })
    } catch (error) {
      sendRedactedJson(res, 500, { ok: false, error: describeError(error) })
    }
  })

  app.get('/api/config-audit/anchor/manifest', requireScope('traces:read'), requireAdminScope, async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    try {
      const anchors = await stores.configAudit.readAnchorHistory()
      if (anchors.length === 0) {
        sendRedactedJson(res, 404, { ok: false, error: 'anchor-missing' })
        return
      }
      const publicAnchors = anchors.map((entry) => ({
        anchor: entry.anchor,
        signature: entry.signature,
        keyId: entry.keyId,
      }))
      const anchorsDigest = createHash('sha256').update(JSON.stringify(publicAnchors)).digest('hex')
      const chain = await stores.configAudit.verifyChain()
      const verification = await verifyAnchorState()
      const alertAudited = await auditAutomaticAnchorMismatch(req, verification, 'manifest')
      const manifest = {
        version: 1,
        generatedAt: new Date().toISOString(),
        anchorCount: publicAnchors.length,
        anchorsDigest,
        anchors: publicAnchors,
        chain: { valid: chain.valid, count: chain.count, head: chain.head, reason: chain.reason },
        verification: {
          status: verification.status,
          verified: verification.verified,
          reason: verification.reason,
          failedIndex: verification.failedIndex,
          checkedAt: verification.checkedAt,
        },
      }
      const sig = signConfigAuditBody(JSON.stringify(manifest), Date.now(), stores.configAuditKeyring.snapshot())
      sendRedactedJson(res, 200, {
        ok: true,
        manifest,
        signature: sig.signature,
        algorithm: sig.algorithm,
        keyId: sig.keyId,
        verification,
        alert: { ...anchorAlert(verification), auditRecorded: alertAudited },
      })
    } catch (error) {
      sendRedactedJson(res, 500, { ok: false, error: describeError(error) })
    }
  })

  app.get('/api/config-audit/signing-keys/history', requireScope('traces:read'), requireAdminScope, async (_req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    try {
      const state = stores.configAuditKeyring.getState()
      sendRedactedJson(res, 200, {
        ok: true,
        activeKeyId: state.activeKeyId,
        keyIds: state.keyIds,
        transitionUntil: state.transitionUntil,
        history: state.history,
        updatedAt: state.updatedAt,
        updatedBy: state.updatedBy,
      })
    } catch (error) {
      sendRedactedJson(res, 500, { ok: false, error: describeError(error) })
    }
  })

  app.post('/api/config-audit/anchor', requireScope('admin'), requireOperatorRole, async (_req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    try {
      await reconcileOldKeyExpiry()
      const chain = await stores.configAudit.verifyChain()
      if (!chain.valid) {
        sendRedactedJson(res, 409, { ok: false, error: 'chain-invalid', chain })
        return
      }
      const history = await stores.configAudit.readAnchorHistory()
      const previousAnchor = history[history.length - 1]
      const prevAnchorHash = previousAnchor
        ? createHash('sha256').update(JSON.stringify(previousAnchor.anchor)).digest('hex')
        : null
      const anchor = {
        version: 1 as const,
        count: chain.count,
        head: chain.head,
        at: new Date().toISOString(),
        prevAnchorHash,
      }
      const sig = signConfigAuditBody(JSON.stringify(anchor), Date.now(), stores.configAuditKeyring.snapshot())
      const entry = { anchor, signature: sig.signature, keyId: sig.keyId, algorithm: sig.algorithm }
      await writeFileAtomic(
        stores.configAudit.anchorPath,
        `${JSON.stringify(entry, null, 2)}\n`,
        { mode: 0o600 },
      )
      history.push(entry)
      await stores.configAudit.writeAnchorHistory(history)
      sendRedactedJson(res, 200, {
        ok: true,
        anchor,
        signature: sig.signature,
        keyId: sig.keyId,
        algorithm: sig.algorithm,
        anchorCount: history.length,
        previousAnchorHash: prevAnchorHash,
      })
    } catch (error) {
      sendRedactedJson(res, 500, { ok: false, error: describeError(error) })
    }
  })

  app.get('/api/config-audit/anchor/verify', requireScope('traces:read'), requireAdminScope, async (_req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    try {
      const raw = await readFile(stores.configAudit.anchorPath, 'utf8').catch(() => null)
      if (!raw) {
        sendRedactedJson(res, 404, { ok: false, error: 'anchor-missing' })
        return
      }
      type AnchorFileShape = { anchor?: { version?: number; count?: number; head?: string | null; at?: string }; signature?: string; keyId?: string | null }
      let parsed: AnchorFileShape | null = null
      try {
        parsed = JSON.parse(raw) as AnchorFileShape
      } catch {
        parsed = null
      }
      const anchor = parsed?.anchor
      if (!anchor || typeof anchor.count !== 'number' || typeof anchor.head !== 'string') {
        sendRedactedJson(res, 422, { ok: true, valid: false, reason: 'anchor-invalid' })
        return
      }
      const sig = verifyConfigAuditSignature({
        body: JSON.stringify(anchor),
        signature: parsed?.signature ?? '',
        keyId: parsed?.keyId ?? null,
        persisted: stores.configAuditKeyring.snapshot(),
      })
      if (!sig.valid) {
        sendRedactedJson(res, 200, { ok: true, valid: false, reason: 'signature-invalid', signature: sig })
        return
      }
      const chain = await stores.configAudit.verifyChain()
      const entries = await stores.configAudit.exportEntries({ limit: 100000 })
      const currentHead = entries[entries.length - 1]?.hash ?? null
      const base = {
        ok: true,
        anchor,
        chain,
        current: { count: entries.length, head: currentHead },
        keyId: sig.keyId,
        acceptedOldKey: sig.acceptedOldKey,
      }
      if (!chain.valid) {
        sendRedactedJson(res, 200, { ...base, valid: false, reason: 'chain-invalid' })
        return
      }
      if (entries.length < anchor.count) {
        sendRedactedJson(res, 200, { ...base, valid: false, reason: 'anchor-count-mismatch' })
        return
      }
      const prefixHead = anchor.count === 0 ? null : entries[anchor.count - 1]?.hash ?? null
      if (prefixHead !== anchor.head) {
        sendRedactedJson(res, 200, { ...base, valid: false, reason: 'anchor-head-mismatch' })
        return
      }
      sendRedactedJson(res, 200, { ...base, valid: true, reason: null })
    } catch (error) {
      sendRedactedJson(res, 500, { ok: false, error: describeError(error) })
    }
  })

  app.post('/api/config-audit/anchor/verify', requireScope('admin'), requireOperatorRole, async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    try {
      const verification = await verifyAnchorState()
      if (verification.status === 'ok') lastAutoAnchorMismatchFingerprint = null
      else lastAutoAnchorMismatchFingerprint = anchorMismatchFingerprint(verification)
      await recordConfigAudit(req, {
        category: 'other',
        action: 'verify_anchor',
        target: 'config-audit.anchor',
        before: {
          anchorCount: verification.anchorCount,
          chainCount: verification.chainCount,
          chainValid: verification.chainValid,
          head: verification.head,
        },
        after: {
          status: verification.status,
          reason: verification.reason,
          failedIndex: verification.failedIndex,
          checkedAt: verification.checkedAt,
        },
        note:
          verification.reason === null
            ? 'anchor and chain verification ok'
            : `anchor and chain verification mismatch: ${verification.reason}`,
      })
      sendRedactedJson(res, 200, verification)
    } catch (error) {
      sendRedactedJson(res, 500, { ok: false, error: describeError(error) })
    }
  })

  app.post('/api/config-audit/rotate-key', requireScope('admin'), requireOperatorRole, async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    const schema = z.object({
      newKeyId: z.string().min(1).max(64),
      newSecret: z.string().min(16).max(512).optional(),
      transitionUntil: z.string().max(64).nullable().optional(),
      removeOldKeys: z.boolean().optional(),
      confirm: z.boolean().optional(),
    })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, {
        ok: false,
        error: 'invalid-key-rotation-request',
        message: 'newKeyId is required; newSecret must be 16-512 characters when provided.',
      })
      return
    }
    if (parsed.data.removeOldKeys === true && parsed.data.confirm !== true) {
      sendRedactedJson(res, 400, {
        ok: false,
        error: 'confirmation-required',
        message: 'removeOldKeys requires confirm: true.',
      })
      return
    }
    if (envHasConfigAuditKeyring()) {
      sendRedactedJson(res, 409, {
        ok: false,
        error: 'signing-key-env-override',
        message: 'Signing keys are managed by environment variables; rotate them in the deployment environment.',
      })
      return
    }
    const caller = (req as Request & { caller?: AuthenticatedCaller }).caller
    try {
      const before = configAuditSigningMetadata(Date.now(), stores.configAuditKeyring.snapshot())
      const result = await stores.configAuditKeyring.rotate(
        {
          newKeyId: parsed.data.newKeyId,
          ...(parsed.data.newSecret !== undefined ? { newSecret: parsed.data.newSecret } : {}),
          ...(parsed.data.transitionUntil !== undefined ? { transitionUntil: parsed.data.transitionUntil } : {}),
        },
        caller?.label ?? 'operator',
      )
      let removedKeyIds: string[] = []
      if (parsed.data.removeOldKeys === true) {
        const removed = await stores.configAuditKeyring.removeOldKeys(caller?.label ?? 'operator')
        removedKeyIds = removed.removedKeyIds
      }
      const after = configAuditSigningMetadata(Date.now(), stores.configAuditKeyring.snapshot())
      await recordConfigAudit(req, {
        category: 'key',
        action: 'rotate',
        target: 'config-audit.signing-key',
        before: {
          activeKeyId: before.activeKeyId,
          keyIds: before.keyIds,
          transitionUntil: before.transitionUntil,
        },
        after: {
          activeKeyId: after.activeKeyId,
          keyIds: after.keyIds,
          transitionUntil: after.transitionUntil,
        },
        note: parsed.data.newKeyId,
      })
      sendRedactedJson(res, 200, {
        ok: true,
        ...after,
        removedKeyIds,
        ...(result.generatedSecret ? { generatedSecret: result.generatedSecret } : {}),
      })
    } catch (error) {
      sendRedactedJson(res, 400, {
        ok: false,
        error: 'invalid-key-rotation-request',
        message: describeError(error),
      })
    }
  })

  app.post('/api/config-audit/verify', requireScope('traces:read'), requireAdminScope, requireOperatorRole, async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    const schema = z.object({
      body: z.string().max(5_000_000),
      signature: z.string().min(1).max(300),
      keyId: z.string().max(64).nullable().optional(),
    })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, { ok: false, valid: false, error: 'invalid-config-audit-verify-request' })
      return
    }
    try {
      await reconcileOldKeyExpiry()
      const result = verifyConfigAuditSignature({
        body: parsed.data.body,
        signature: parsed.data.signature,
        keyId: parsed.data.keyId ?? null,
        persisted: stores.configAuditKeyring.snapshot(),
      })
      sendRedactedJson(res, 200, result)
    } catch (error) {
      sendRedactedJson(res, 500, { ok: false, valid: false, error: describeError(error) })
    }
  })

  app.get('/api/tool-description-gate', requireScope('traces:read'), requireAdminScope, async (_req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    try {
      await reconcileGateExpiry().catch(() => undefined)
      sendRedactedJson(res, 200, await stores.toolDescriptionGate.status())
    } catch (error) {
      sendRedactedJson(res, 500, { ok: false, error: describeError(error) })
    }
  })

  app.post('/api/tool-description-gate/approve', requireScope('admin'), requireOperatorRole, async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    const schema = z.object({
      tool: z.string().min(1).max(300),
      kind: z.enum(['tool', 'resource', 'prompt', 'skill']).optional(),
      note: z.string().max(500).nullable().optional(),
      expiresAt: z.string().max(64).nullable().optional(),
    })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, { ok: false, error: 'invalid-tool-description-approval-request' })
      return
    }
    let expiresAt: string | null | undefined
    if (parsed.data.expiresAt === undefined) {
      expiresAt = undefined
    } else if (parsed.data.expiresAt === null || parsed.data.expiresAt.trim() === '') {
      expiresAt = null
    } else {
      const expiryMs = Date.parse(parsed.data.expiresAt)
      if (!Number.isFinite(expiryMs) || expiryMs <= Date.now()) {
        sendRedactedJson(res, 400, {
          ok: false,
          error: 'invalid-tool-description-expires-at',
          message: 'expiresAt must be a valid future ISO timestamp.',
        })
        return
      }
      expiresAt = new Date(expiryMs).toISOString()
    }
    await reconcileGateExpiry().catch(() => undefined)
    const caller = (req as Request & { caller?: AuthenticatedCaller }).caller
    const statusBefore = await stores.toolDescriptionGate.status()
    const before = statusBefore.pending.find((item) =>
      (item.subject ?? item.tool) === parsed.data.tool && (!parsed.data.kind || (item.subjectKind ?? 'tool') === parsed.data.kind),
    ) ?? null
    const result = await stores.toolDescriptionGate.approve(
      parsed.data.tool,
      caller?.label ?? 'operator',
      parsed.data.note ?? null,
      parsed.data.kind,
      expiresAt,
    )
    if (!result.ok) {
      sendRedactedJson(res, result.error === 'invalid-expires-at' ? 400 : 404, { ok: false, error: result.error })
      return
    }
    await recordConfigAudit(req, {
      category: 'trusted_description',
      action: 'approve',
      target: parsed.data.kind && parsed.data.kind !== 'tool' ? `${parsed.data.kind}:${parsed.data.tool}` : parsed.data.tool,
      before: before ? { hash: before.hash, previousHash: before.previousHash, description: before.description, kind: before.kind, subjectKind: before.subjectKind ?? 'tool', findings: before.findings } : null,
      after: { hash: result.approved?.hash, description: result.approved?.description, source: result.approved?.source, subjectKind: result.approved?.subjectKind ?? parsed.data.kind ?? 'tool', expiresAt: result.approved?.expiresAt ?? null },
      note: parsed.data.note ?? null,
    })
    sendRedactedJson(res, 200, { ok: true, tool: parsed.data.tool, kind: parsed.data.kind ?? result.approved?.subjectKind ?? 'tool', approved: result.approved, status: await stores.toolDescriptionGate.status() })
  })

  app.get('/api/tool-description-gate/approved', requireScope('traces:read'), requireAdminScope, async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    try {
      await reconcileGateExpiry().catch(() => undefined)
      const filterParam = typeof req.query.filter === 'string' ? req.query.filter.trim().toLowerCase() : ''
      const expiringRaw = req.query.expiringSoon
      const expiringRequested =
        filterParam === 'expiringsoon' ||
        filterParam === 'expiring' ||
        expiringRaw === '1' ||
        expiringRaw === 'true' ||
        (typeof expiringRaw === 'string' && /^\d+$/.test(expiringRaw.trim()))
      let windowDays = 7
      const rawDays =
        req.query.days !== undefined
          ? req.query.days
          : req.query.windowDays !== undefined
            ? req.query.windowDays
            : req.query.expiringSoonDays !== undefined
              ? req.query.expiringSoonDays
              : typeof expiringRaw === 'string' && /^\d+$/.test(expiringRaw.trim())
                ? expiringRaw
                : undefined
      if (rawDays !== undefined) {
        const parsed = typeof rawDays === 'string' && /^\d+$/.test(rawDays.trim()) ? Number(rawDays.trim()) : Number.NaN
        if (!Number.isFinite(parsed) || parsed < 1 || parsed > 3650) {
          sendRedactedJson(res, 400, {
            ok: false,
            error: 'invalid-expiry-window-days',
            message: 'days must be an integer between 1 and 3650.',
          })
          return
        }
        windowDays = parsed
      }
      let approved = stores.toolDescriptionGate.approvedList()
      if (expiringRequested) {
        const horizon = Date.now() + windowDays * 24 * 60 * 60 * 1000
        approved = approved.filter((item) => {
          if (!item.expiresAt) return false
          const ms = Date.parse(item.expiresAt)
          return Number.isFinite(ms) && ms <= horizon
        })
      }
      sendRedactedJson(res, 200, {
        ok: true,
        filter: expiringRequested ? 'expiringSoon' : 'all',
        windowDays,
        count: approved.length,
        approved,
      })
    } catch (error) {
      sendRedactedJson(res, 500, { ok: false, error: describeError(error) })
    }
  })

  app.post('/api/tool-description-gate/unapprove-batch', requireScope('admin'), requireOperatorRole, async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    const schema = z.object({
      items: z.array(z.object({
        tool: z.string().min(1).max(300),
        kind: z.enum(['tool', 'resource', 'prompt', 'skill']).optional(),
      })).min(1).max(500),
      note: z.string().max(500).nullable().optional(),
    })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, { ok: false, error: 'invalid-tool-description-bulk-unapproval-request' })
      return
    }
    const caller = (req as Request & { caller?: AuthenticatedCaller }).caller
    const result = await stores.toolDescriptionGate.unapproveMany(
      parsed.data.items,
      caller?.label ?? 'operator',
      parsed.data.note ?? null,
    )
    await recordConfigAudit(req, {
      category: 'trusted_description',
      action: 'unapprove_batch',
      target: 'tool-description-gate.approved',
      before: {
        selectedCount: parsed.data.items.length,
        items: parsed.data.items.map((item) => ({ tool: item.tool, kind: item.kind ?? null })),
      },
      after: {
        unapprovedCount: result.unapprovedCount,
        skippedCount: result.skippedCount,
        unapproved: result.unapproved,
        skipped: result.skipped,
      },
      note: parsed.data.note ?? null,
    })
    sendRedactedJson(res, 200, {
      ok: true,
      unapprovedCount: result.unapprovedCount,
      skippedCount: result.skippedCount,
      unapproved: result.unapproved,
      skipped: result.skipped,
      status: await stores.toolDescriptionGate.status(),
    })
  })

  app.post('/api/tool-description-gate/unapprove', requireScope('admin'), requireOperatorRole, async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    const schema = z.object({
      tool: z.string().min(1).max(300),
      kind: z.enum(['tool', 'resource', 'prompt', 'skill']).optional(),
      note: z.string().max(500).nullable().optional(),
    })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, { ok: false, error: 'invalid-tool-description-unapproval-request' })
      return
    }
    const caller = (req as Request & { caller?: AuthenticatedCaller }).caller
    const result = await stores.toolDescriptionGate.unapprove(
      parsed.data.tool,
      caller?.label ?? 'operator',
      parsed.data.note ?? null,
      parsed.data.kind,
    )
    if (!result.ok) {
      sendRedactedJson(res, 404, { ok: false, error: result.error })
      return
    }
    const approvedKind = result.removed?.subjectKind ?? parsed.data.kind ?? 'tool'
    await recordConfigAudit(req, {
      category: 'trusted_description',
      action: 'unapprove',
      target: approvedKind !== 'tool' ? `${approvedKind}:${parsed.data.tool}` : parsed.data.tool,
      before: result.removed
        ? {
            hash: result.removed.hash,
            description: result.removed.description,
            source: result.removed.source,
            subjectKind: approvedKind,
            approvedAt: result.removed.approvedAt,
            approvedBy: result.removed.approvedBy,
          }
        : null,
      after: {
        approved: false,
        pendingKind: result.pending?.kind ?? 'changed',
        subjectKind: approvedKind,
        subject: parsed.data.tool,
      },
      note: parsed.data.note ?? null,
    })
    sendRedactedJson(res, 200, {
      ok: true,
      tool: parsed.data.tool,
      kind: approvedKind,
      removed: result.removed,
      pending: result.pending,
      status: await stores.toolDescriptionGate.status(),
    })
  })

  const patchApprovalExpiryHandler = async (req: Request, res: Response): Promise<void> => {
    res.setHeader('Cache-Control', 'no-store')
    const schema = z.object({
      tool: z.string().min(1).max(300),
      kind: z.enum(['tool', 'resource', 'prompt', 'skill']).optional(),
      note: z.string().max(500).nullable().optional(),
      expiresAt: z.string().max(64).nullable(),
    })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, { ok: false, error: 'invalid-tool-description-expiry-request' })
      return
    }
    await reconcileGateExpiry().catch(() => undefined)
    const caller = (req as Request & { caller?: AuthenticatedCaller }).caller
    const result = await stores.toolDescriptionGate.updateApprovalExpiry(
      parsed.data.tool,
      caller?.label ?? 'operator',
      parsed.data.expiresAt,
      parsed.data.kind,
    )
    if (!result.ok) {
      sendRedactedJson(res, result.error === 'invalid-expires-at' ? 400 : 404, {
        ok: false,
        error: result.error === 'invalid-expires-at' ? 'invalid-tool-description-expires-at' : result.error,
        ...(result.error === 'invalid-expires-at' ? { message: 'expiresAt must be null or a valid future ISO timestamp.' } : {}),
      })
      return
    }
    const kind = result.approved?.subjectKind ?? parsed.data.kind ?? 'tool'
    await recordConfigAudit(req, {
      category: 'trusted_description',
      action: 'extend',
      target: kind !== 'tool' ? `${kind}:${parsed.data.tool}` : parsed.data.tool,
      before: { expiresAt: result.previousExpiresAt ?? null, state: 'approved', hash: result.approved?.hash },
      after: { expiresAt: result.approved?.expiresAt ?? null, state: 'approved', hash: result.approved?.hash, direction: result.direction },
      note: parsed.data.note ?? (result.direction ? `expiry ${result.direction}` : null),
    })
    sendRedactedJson(res, 200, {
      ok: true,
      tool: parsed.data.tool,
      kind,
      approved: result.approved,
      previousExpiresAt: result.previousExpiresAt ?? null,
      direction: result.direction,
      status: await stores.toolDescriptionGate.status(),
    })
  }
  await (await import('./src/server/routes/r569-routes-8199.js')).register(app, { TOOL_GROUPS, __lazy_5, app, approvedVersion, collabRunner, collabStore, describeError, dojoSchedulerService, hub, loadSkillSemantic, loadTimelineDebugger, localizeSeed, ownerAccessFor, patchApprovalExpiryHandler, reconcileGateExpiry, recordConfigAudit, requireAdminScope, requireOperatorRole, requireScope, resolveServerLang, runner, sendRedactedJson, stores, z, getActiveSseClients: () => activeSseClients })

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

    const { buildSkillTriggerManifest } = await import('./src/server/route-helpers-r567.js')
    return buildSkillTriggerManifest(skillInputs)
  }

  await (await import('./src/server/routes/r569-routes-9358.js')).register(app, { OutcomeStore, __lazy568_1, __lazy568_13, __lazy568b_0, app, describeError, loadCurrentTriggerManifest, ownerAccessFor, requireAnyScope, requireOperatorRole, requireScope, sendRedactedJson, stores, z })

  const skillProvenanceStore = new SkillProvenanceStore(stores.config.home)

  await (await import('./src/server/routes/r569-routes-9593.js')).register(app, { app, describeError, loadCurrentTriggerManifest, recordConfigAudit, requireAnyScope, requireOperatorRole, requireScope, sendRedactedJson, skillProvenanceStore, stores, verifySkillManifest, z })

  // R549: skill and template marketplace. Installed skills, playbooks, the
  // local catalog directory and cached repository/URL source catalogs in one
  // read-only list with versions, signature state and a deterministic score.
  const marketplaceDeps = () => ({
    skills: stores.skills,
    sources: stores.sources,
    provenance: skillProvenanceStore,
    homeDir: stores.config.home,
  })

  await (await import('./src/server/routes/r569-routes-9737.js')).register(app, { AGENT_ID_PATTERNS, __lazy568_2, __lazy_5, app, describeError, hub, localizeSeed, marketplaceDeps, ownerAccessFor, readTextFile, requireAnyScope, requireOperatorRole, requireScope, resolveInsideReal, resolveServerLang, runner, sendRedactedJson, stores, z })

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

  const osirisStallAlertFile = join(stores.config.home, 'osiris-stall-alerts.json')
  const MAX_HISTORY_FILE_BYTES = 1_000_000
  const {
    readSlaDigestHistory,
    saveSlaDigestHistory,
    readEffectivenessAlertHistory,
    maybeEmitEffectivenessAlert,
    maybeEmitSlaDigest,
  } = createObservabilityHelpers({ stores, slaDelivery, maxHistoryFileBytes: MAX_HISTORY_FILE_BYTES, listTasksWithTrends })
  const { readOsirisStallHistory, readOsirisStallHistoryMeta, maybeEmitOsirisStalled } = createTaskStallHelpers({
    stores,
    slaDelivery,
    maxHistoryFileBytes: MAX_HISTORY_FILE_BYTES,
    osirisStallAlertFile,
  })

  const { syncOsirisTasks, evaluateTaskSlaWatchUnlocked, evaluateTaskSlaWatch } = createTaskSlaHelpers({
    stores,
    slaDelivery,
    currentTaskSurfacePin,
    emitTaskOtel,
    maybeEmitSlaDigest,
    maybeEmitEffectivenessAlert,
    maybeEmitOsirisStalled,
  })

  // R532: Prometheus/JSON export and the signed audit-chain file for SLA queue
  // metrics. Each export is an Ed25519-signed file under sla-metrics-exports/
  // and one chain entry whose prevHash matches the previous entry hash.
  const slaMetricsExportsDir = join(stores.config.home, 'sla-metrics-exports')
  const slaMetricsChainFile = join(stores.config.home, 'sla-metrics-audit-chain.json')

  const { readSlaMetricsChainState, safeExportUnlink, pruneSlaExportFiles, exportSlaMetricsAudit } = createSlaMetricsHelpers({
    stores,
    slaDelivery,
    slaMetricsExportsDir,
    slaMetricsChainFile,
    maxHistoryFileBytes: MAX_HISTORY_FILE_BYTES,
    loadSlaMetricsExport,
  })


  const { OSIRIS_STALL_ALERT_MAX_AGE_DAYS, OSIRIS_STALL_DAILY_KEY_MAX_AGE_DAYS, SLA_DELIVERY_MAX_AGE_DAYS, SKILL_SYNC_RUN_MAX_AGE_DAYS, SKILL_SYNC_BACKOFF_MAX_AGE_DAYS, retentionPolicyPreview, timeBounds, statFileInfo, readTasksArchiveStatus, retentionHealthMetric, worstRetentionHealth, pruneOsirisStallAlerts, RETENTION_PRUNE_SCHEDULE_FILE, RETENTION_PRUNE_SCHEDULE_CONFIG_FILE, RETENTION_PRUNE_ALARM_STATE_FILE, TASK_ARCHIVE_RESIGN_STATE_FILE, RETENTION_SCHEDULE_MIN_ALARM_INTERVALS, RETENTION_SCHEDULE_MAX_ALARM_INTERVALS, RETENTION_SCHEDULE_MIN_INTERVAL_MS, RETENTION_SCHEDULE_MAX_INTERVAL_MS, RETENTION_SCHEDULE_MIN_ORPHAN_MS, RETENTION_SCHEDULE_MAX_ORPHAN_MS, RETENTION_STATE_NAMES, RETENTION_STATE_LIMIT_FIELDS, retentionTimezoneValid, retentionZonedParts, retentionZonedTimeToUtc, retentionWindowAt, retentionWindowOccurrences, normalizeRetentionQuietWindows, normalizeRetentionMaintenanceWindows, normalizeRetentionLevel3Routes, normalizeRetentionTemplateRules, retentionCanonicalJson, normalizeRetentionScheduleWindows, normalizeRetentionStateLimits, retentionExceptionWindowAt, retentionCurrentWindow, retentionScheduleWindowAllows, nextRetentionWindowStart, retentionMaintenanceWindowAt, retentionEscalationWindowAllows, retentionChannelQuiet, retentionTemplateFor, retentionMergeStateLimits, retentionScheduleConfigSnapshot, retentionScheduleDiff, retentionSchedulePreviewHash, validateRetentionSchedulePatch, defaultRetentionScheduleConfig, getRetentionScheduleConfig, retentionScheduleConfigView, readRetentionPruneScheduleState, buildRetentionScheduleAlarm, retentionForcedErrorEnv, retentionScheduleAlarmFingerprint, readRetentionAlarmState, retentionAlarmLevel2Due, retentionAlarmLevel3Due, deliverRetentionAlarmNotifications, recordRetentionAlarmAudit, syncRetentionScheduleAlarm, retentionPruneScheduleStatus, readRetentionStatus } = createRetentionHelpers({
    stores,
    slaDelivery,
    maxHistoryFileBytes: MAX_HISTORY_FILE_BYTES,
    osirisStallAlertFile,
    slaMetricsExportsDir,
    slaMetricsChainFile,
    readSlaMetricsChainState,
    readTaskArchiveResignState,
    retentionRuntime,
  })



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
  await (await import('./src/server/routes/r569-routes-13653.js')).register(app, { FEEDBACK_MAX_REPORT_BYTES, RECOMMENDATION_CSV_HEADER, RECOMMENDATION_CURSOR_CONTEXT_MESSAGE, RECOMMENDATION_EXPORT_MAX_PAGE_SIZE, TOKEN_BUDGET_DEFAULT_MODE, TOKEN_BUDGET_DEFAULT_WARNING_PCT, TOOL_LEARNING_FEEDBACK_FORMAT, app, buildFeedbackReadModel, buildOsirisLoopReadModel, buildRecommendationsCsvRows, buildTokenBudgetRows, buildToolObservability, buildToolRecommendations, createHash, describeError, emitTaskOtel, encodeRecommendationCursor, evaluateTaskSlaWatch, exportSlaMetricsAudit, getToolSchemaCatalog, isOsirisLoopEnvelope, listFeedbackReports, listTasksWithTrends, loadSlaMetricsExport, ownerAccessFor, parseAfterMinutes, parseOsirisLoopFeedback, parseRecommendationCursor, parseRecommendationFilterQuery, queueSummaryRows, readRetentionStatus, recommendationFilterContext, recommendationSortKey, renderTaskInvestigationMarkdown, requireOperatorRole, requireScope, sendRedactedJson, slaDelivery, sortTasksByRegression, stores, taskQueueSla, taskRegressionSummary, taskTrendRows, validateFeedbackReport, withTaskAge })

  async function performRetentionPrune(input: {
    dryRun: boolean
    actor: string
    actorTokenId: string | null
    nowMs: number
    trigger?: 'operator' | 'schedule'
    orphanMaxAgeMs?: number
  }): Promise<Record<string, unknown>> {
    const dryRun = input.dryRun
    const actor = input.actor
    const actorTokenId = input.actorTokenId
    const nowMs = input.nowMs
    const trigger = input.trigger ?? 'operator'
    const orphanMaxAgeMs = typeof input.orphanMaxAgeMs === 'number' && Number.isFinite(input.orphanMaxAgeMs)
      ? Math.max(0, Math.trunc(input.orphanMaxAgeMs))
      : stores.config.retentionPruneOrphanMaxAgeMs
    let integrityFailure: { message: string; codes: string[]; issues: Array<Record<string, unknown>> } | null = null
    const actions: Record<string, Record<string, unknown>> = {}
    try {
      const chainResult = await withLock(join(stores.config.home, '.locks'), 'sla-metrics-audit-chain', async () => {
        const chainState = await readSlaMetricsChainState()
        if (chainState.error) throw new Error(`SLA_EXPORT_CHAIN_${chainState.error.toUpperCase()}`)
        const chainEntries = chainState.entries as Array<Record<string, unknown> & { id: string; index: number; createdAt: string }>
        const { trimSlaMetricsChain } = await loadSlaMetricsExport()
        const trimmed = trimSlaMetricsChain(chainEntries, nowMs, {
          maxEntries: SLA_EXPORT_CHAIN_MAX_ENTRIES,
          maxAgeMs: SLA_EXPORT_CHAIN_MAX_AGE_MS,
        })
        const files = await pruneSlaExportFiles(trimmed.kept, nowMs, { apply: !dryRun, maxAgeMs: orphanMaxAgeMs })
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
          droppedFilesPlan: files.filesToDelete,
          filesToDelete: files.filesToDelete,
          plannedFiles: files.plannedFiles,
          plannedBytes: files.plannedBytes,
          bytesToDelete: files.bytesToDelete,
          orphanPlan: files.orphanPlan,
          blockedFiles: files.blockedFiles,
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
        filesToDelete: chainResult.filesToDelete,
        plannedFiles: chainResult.plannedFiles,
        plannedBytes: chainResult.plannedBytes,
        bytesToDelete: chainResult.bytesToDelete,
        orphanPlan: chainResult.orphanPlan,
        blockedFiles: chainResult.blockedFiles,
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
        archiveIntegrity: result.archiveIntegrity,
      }
    } catch (error) {
      if (error instanceof ((await __lazy_0()).TaskArchiveIntegrityError)) {
        integrityFailure = {
          message: error.message,
          codes: error.codes,
          issues: error.issues.map((issue) => ({ code: issue.code, reason: issue.reason, file: issue.file, ...(issue.detail ? { detail: issue.detail } : {}) })),
        }
        actions.tasks = {
          applied: !dryRun,
          changed: false,
          error: error.message,
          errorCode: error.code,
          errorCodes: error.codes,
          issues: integrityFailure.issues,
        }
      } else {
        actions.tasks = { applied: !dryRun, changed: false, error: describeError(error) }
      }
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
          trigger,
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
          archiveSigned: (actions.tasks?.archiveIntegrity as { signed?: boolean } | undefined)?.signed === true ? 'true' : 'false',
          archiveManifestHash: typeof (actions.tasks?.archiveIntegrity as { manifestHash?: unknown } | undefined)?.manifestHash === 'string'
            ? String((actions.tasks?.archiveIntegrity as { manifestHash?: string }).manifestHash)
            : 'none',
          archiveKeyId: typeof (actions.tasks?.archiveIntegrity as { keyId?: unknown } | undefined)?.keyId === 'string'
            ? String((actions.tasks?.archiveIntegrity as { keyId?: string }).keyId)
            : 'none',
          archiveErrorCodes: Array.isArray(actions.tasks?.errorCodes) ? (actions.tasks?.errorCodes as string[]).join(',') : 'none',
        },
      })
    } catch { event = null }
    if (integrityFailure) {
      try {
        await stores.events.record({
          name: 'observability.retention.archive.integrity',
          ownerId: null,
          ts: at,
          data: {
            actor,
            actorTokenId,
            dryRun,
            trigger,
            message: integrityFailure.message,
            codes: integrityFailure.codes.join(','),
            issues: JSON.stringify(integrityFailure.issues),
            pruneEventId: event?.id ?? '',
          },
        })
      } catch { /* audit failure must not hide the prune result */ }
    }

    return {
      ok: errors.length === 0,
      dryRun,
      trigger,
      archiveIntegrityFailure: integrityFailure,
      generatedAt: at,
      actor: { label: actor, tokenId: actorTokenId, role: 'admin' },
      actions,
      orphanPlan: (actions.exports as { orphanPlan?: unknown } | undefined)?.orphanPlan ?? null,
      orphans: (status.exports as { orphans?: unknown }).orphans ?? [],
      health: status.health,
      audit: {
        recorded: Boolean(event),
        eventId: event?.id ?? null,
        event: 'observability.retention.pruned',
        at,
        actor,
        dryRun,
        trigger,
        changedStates,
      },
      retention: status,
    }
  }

  // R540-R543: editable retention prune schedule configuration + audit of each change.
  async function handleRetentionScheduleUpdate(req: Request, res: Response): Promise<void> {
    try {
      const body = req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body as Record<string, unknown> : null
      if (!body) {
        sendRedactedJson(res, 400, { ok: false, code: 'INVALID_RETENTION_SCHEDULE_PAYLOAD', error: 'INVALID_RETENTION_SCHEDULE_PAYLOAD' })
        return
      }
      const fields = ['enabled', 'dryRun', 'intervalMs', 'intervalMinutes', 'orphanMaxAgeMs', 'orphanMaxAgeHours', 'alarmAfterIntervals', 'alertAfterIntervals', 'missedIntervalsThreshold', 'alarmIntervals', 'staleAfterIntervals', 'alarmEscalationIntervals', 'escalationIntervals', 'escalationAfterIntervals', 'alarmLevel3Intervals', 'alarmThirdLevelIntervals', 'level3EscalationIntervals', 'alarmLevel3AfterIntervals', 'alarmChannelTemplates', 'alarmEscalationWindows', 'alarmQuietWindows', 'alarmTemplateRules', 'alarmTemplateConditions', 'alarmMaintenanceWindows', 'alarmLevel3ExtraRoutes', 'alarmLevel3Routes', 'windows', 'exceptionWindows', 'holidayWindows', 'scheduleDualApproval', 'dualApproval', 'requireDualApproval', 'dualApprovalRequired', 'stateLimits', 'comment']
      if (!fields.some((key) => body[key] !== undefined)) {
        sendRedactedJson(res, 400, { ok: false, code: 'INVALID_RETENTION_SCHEDULE_PAYLOAD', error: 'INVALID_RETENTION_SCHEDULE_PAYLOAD' })
        return
      }
      const before = getRetentionScheduleConfig()
      const validated = validateRetentionSchedulePatch(before, body)
      if (!validated.ok) {
        sendRedactedJson(res, 400, { ok: false, code: validated.code, error: validated.error, ...(validated.conflicts ? { conflicts: validated.conflicts } : {}) })
        return
      }
      const next = validated.next
      const changed = validated.changed
      const comments = typeof body.comment === 'string' ? body.comment.trim() : ''
      const beforeSnapshot = retentionScheduleConfigSnapshot(before)
      const afterSnapshot = retentionScheduleConfigSnapshot(next)
      if (body.preview === true) {
        const diff = retentionScheduleDiff(before, next, changed)
        sendRedactedJson(res, 200, {
          ok: true, preview: true, saved: false, previewHash: retentionSchedulePreviewHash(before, next),
          changed, changes: diff, diff, requiresApproval: true,
          current: retentionScheduleConfigView(before), next: retentionScheduleConfigView(next),
        })
        return
      }
      const caller = (req as Request & { caller?: AuthenticatedCaller }).caller
      const actor = caller?.label ?? 'operator'
      const actorTokenId = caller?.tokenId ?? null
      const at = new Date().toISOString()
      let eventId: string | null = null
      if (changed.length > 0) {
        next.updatedAt = at
        next.updatedBy = actor
        retentionRuntime.retentionScheduleRuntime = next
        try {
          await writeFileAtomic(join(stores.config.home, RETENTION_PRUNE_SCHEDULE_CONFIG_FILE), `${JSON.stringify(next, null, 2)}\n`, { mode: 0o600 })
        } catch (error) {
          retentionRuntime.retentionScheduleRuntime = before
          throw error
        }
        if (changed.includes('enabled') || changed.includes('intervalMs')) startRetentionPruneSchedule()
        await recordConfigAudit(req, {
          category: 'policy',
          action: 'update',
          target: 'observability.retention-schedule.config',
          before: beforeSnapshot,
          after: afterSnapshot,
          note: comments || null,
        })
        try {
          const event = await stores.events.record({
            name: 'observability.retention.schedule.updated',
            ownerId: null,
            ts: at,
            data: {
              actor,
              actorTokenId,
              trigger: 'operator',
              changed: changed.join(','),
              comment: comments || undefined,
              before: JSON.stringify(beforeSnapshot),
              after: JSON.stringify(afterSnapshot),
              ...afterSnapshot,
            },
          })
          eventId = typeof event.id === 'string' ? event.id : null
          await saveRetentionScheduleSnapshot(eventId, beforeSnapshot, afterSnapshot, at, comments)
        } catch { /* schedule change succeeds even if audit storage fails */ }
      } else {
        retentionRuntime.retentionScheduleRuntime = next
      }
      await syncRetentionScheduleAlarm(Date.now()).catch(() => null)
      const schedule = await retentionPruneScheduleStatus()
      const history = await readRetentionScheduleHistory()
      sendRedactedJson(res, 200, {
        ok: true,
        updated: changed.length > 0,
        changed,
        at,
        actor,
        comment: comments || null,
        eventId,
        event: 'observability.retention.schedule.updated',
        config: retentionScheduleConfigView(getRetentionScheduleConfig()),
        schedule,
        history,
      })
    } catch (error) {
      sendRedactedJson(res, 500, { ok: false, error: describeError(error) })
    }
  }

  await (await import('./src/server/routes/r569-routes-14850.js')).register(app, { RETENTION_PRUNE_ALARM_STATE_FILE, RETENTION_STATE_LIMIT_FIELDS, RETENTION_STATE_NAMES, app, buildRetentionScheduleAlarm, defaultSlaTemplate, describeError, getRetentionScheduleConfig, join, readRetentionAlarmState, readRetentionPruneScheduleState, readRetentionScheduleHistory, requireOperatorRole, requireScope, retentionMergeStateLimits, retentionPolicyPreview, retentionPruneScheduleStatus, retentionScheduleAlarmFingerprint, retentionScheduleConfigView, retentionScheduleDiff, retentionSchedulePreviewHash, sendRedactedJson, slaDelivery, stores, syncRetentionScheduleAlarm, validateRetentionSchedulePatch, writeFileAtomic })
  // R544: two-person schedule approval requests (persisted, expiring, audited).
  const RETENTION_SCHEDULE_PENDING_FILE = 'retention-schedule-pending-approvals.json'
  interface RetentionSchedulePendingApproval { id: string; actor: string; actorTokenId: string | null; authorIdentity: string; patch: Record<string, unknown>; comment: string; previewHash: string; changed: string[]; createdAt: string; expiresAt: string; status: 'pending' | 'approved' | 'rejected'; }
  async function readRetentionSchedulePending(): Promise<{ version: number; requests: RetentionSchedulePendingApproval[] }> {
    try {
      const raw = JSON.parse(await readFile(join(stores.config.home, RETENTION_SCHEDULE_PENDING_FILE), 'utf8')) as Record<string, unknown>
      const requests = Array.isArray(raw.requests) ? raw.requests.filter((entry): entry is RetentionSchedulePendingApproval => Boolean(entry) && typeof entry === 'object' && typeof (entry as Record<string, unknown>).id === 'string') : []
      return { version: 1, requests }
    } catch { return { version: 1, requests: [] } }
  }
  async function writeRetentionSchedulePending(data: { version: number; requests: RetentionSchedulePendingApproval[] }): Promise<void> {
    await writeFileAtomic(join(stores.config.home, RETENTION_SCHEDULE_PENDING_FILE), `${JSON.stringify({ version: 1, requests: data.requests.slice(-100) }, null, 2)}\n`, { mode: 0o600 })
  }
  app.post('/api/observability/retention/schedule/apply', requireScope('traces:read'), requireOperatorRole, async (req, res) => {
    try {
      const body = req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body as Record<string, unknown> : null
      if (!body) {
        sendRedactedJson(res, 400, { ok: false, code: 'INVALID_RETENTION_SCHEDULE_PAYLOAD', error: 'INVALID_RETENTION_SCHEDULE_PAYLOAD' })
        return
      }
      if (body.reject === true) {
        sendRedactedJson(res, 200, { ok: true, rejected: true, applied: false, approval: false })
        return
      }
      if (body.confirm !== true || body.approved === false) {
        sendRedactedJson(res, 400, { ok: false, code: 'RETENTION_SCHEDULE_APPLY_CONFIRM_REQUIRED', error: 'RETENTION_SCHEDULE_APPLY_CONFIRM_REQUIRED' })
        return
      }
      const current = getRetentionScheduleConfig()
      const patchRaw = body.changes && typeof body.changes === 'object' && !Array.isArray(body.changes) ? body.changes as Record<string, unknown>
        : body.config && typeof body.config === 'object' && !Array.isArray(body.config) ? body.config as Record<string, unknown>
          : Object.fromEntries(Object.entries(body).filter(([key]) => !['confirm', 'approved', 'previewHash', 'reject'].includes(key)))
      if (body.comment !== undefined && (typeof body.comment !== 'string' || body.comment.length > 500 || /[\u0000-\u001f\u007f]/.test(body.comment))) {
        sendRedactedJson(res, 400, { ok: false, code: 'INVALID_RETENTION_SCHEDULE_COMMENT', error: 'INVALID_RETENTION_SCHEDULE_COMMENT' })
        return
      }
      const validated = validateRetentionSchedulePatch(current, patchRaw)
      if (!validated.ok) {
        sendRedactedJson(res, 400, { ok: false, code: validated.code, error: validated.error, ...(validated.conflicts ? { conflicts: validated.conflicts } : {}) })
        return
      }
      const currentPreviewHash = retentionSchedulePreviewHash(current, validated.next)
      if (typeof body.previewHash === 'string' && body.previewHash.trim() && body.previewHash.trim() !== currentPreviewHash) {
        sendRedactedJson(res, 409, { ok: false, code: 'RETENTION_SCHEDULE_PREVIEW_STALE', error: 'RETENTION_SCHEDULE_PREVIEW_STALE', previewHash: currentPreviewHash })
        return
      }
      if (validated.changed.length === 0) {
        sendRedactedJson(res, 200, { ok: true, applied: false, approved: true, changed: [], changes: [], previewHash: currentPreviewHash, config: retentionScheduleConfigView(current), schedule: await retentionPruneScheduleStatus() })
        return
      }
      const caller = (req as Request & { caller?: AuthenticatedCaller }).caller
      const actor = caller?.label ?? 'operator'
      const actorTokenId = caller?.tokenId ?? null
      const authorIdentity = actorTokenId ?? `actor:${actor}`
      const approvalComment = typeof patchRaw.comment === 'string' ? patchRaw.comment.trim() : typeof body.comment === 'string' ? body.comment.trim() : ''
      const dualRequired = body.dualApproval === false ? false : body.dualApproval === true || body.requireSecondApprover === true || current.scheduleDualApproval === true
      let secondApprover: { actor: string; actorTokenId: string | null } | null = null
      if (dualRequired) {
        if (typeof body.approverToken === 'string' && body.approverToken.trim()) {
          const approverRecord = await stores.tokens.verify(body.approverToken.trim())
          if (!approverRecord) {
            sendRedactedJson(res, 400, { ok: false, code: 'INVALID_RETENTION_SCHEDULE_APPROVER_TOKEN', error: 'INVALID_RETENTION_SCHEDULE_APPROVER_TOKEN' })
            return
          }
          if (approverRecord.id === authorIdentity) {
            sendRedactedJson(res, 403, { ok: false, code: 'RETENTION_SCHEDULE_DUAL_APPROVAL_SAME_OPERATOR', error: 'RETENTION_SCHEDULE_DUAL_APPROVAL_SAME_OPERATOR' })
            return
          }
          secondApprover = { actor: approverRecord.label, actorTokenId: approverRecord.id }
        } else {
          const atRequest = new Date()
          const requestId = `dual-${randomUUID().replace(/-/g, '').slice(0, 12)}`
          const expiresAt = new Date(atRequest.getTime() + 24 * 3600_000).toISOString()
          const pendingData = await readRetentionSchedulePending()
          const request: RetentionSchedulePendingApproval = { id: requestId, actor, actorTokenId, authorIdentity, patch: { ...patchRaw, ...(approvalComment ? { comment: approvalComment } : {}) }, comment: approvalComment, previewHash: currentPreviewHash, changed: validated.changed, createdAt: atRequest.toISOString(), expiresAt, status: 'pending' }
          pendingData.requests.push(request)
          await writeRetentionSchedulePending(pendingData)
          let requestEventId: string | null = null
          try {
            const event = await stores.events.record({
              name: 'observability.retention.schedule.dual_approval_requested', ownerId: null, ts: atRequest.toISOString(),
              data: { actor, actorTokenId: actorTokenId ?? 'none', trigger: 'operator', requestId, changed: validated.changed.join(','), previewHash: currentPreviewHash, expiresAt, comment: approvalComment || undefined },
            })
            requestEventId = typeof event.id === 'string' ? event.id : null
          } catch { /* request still recorded */ }
          const schedulePending = await retentionPruneScheduleStatus()
          sendRedactedJson(res, 202, { ok: true, pending: true, applied: false, approvalRequired: true, requestId, id: requestId, author: actor, authorTokenId: actorTokenId, changed: validated.changed, previewHash: currentPreviewHash, expiresAt, eventId: requestEventId, event: 'observability.retention.schedule.dual_approval_requested', config: retentionScheduleConfigView(current), schedule: schedulePending })
          return
        }
      }
      const at = new Date().toISOString()
      const next: RetentionScheduleConfig = { ...validated.next, updatedAt: at, updatedBy: actor }
      const beforeSnapshot = retentionScheduleConfigSnapshot(current)
      const afterSnapshot = retentionScheduleConfigSnapshot(next)
      const diff = retentionScheduleDiff(current, next, validated.changed)
      retentionRuntime.retentionScheduleRuntime = next
      try {
        await writeFileAtomic(join(stores.config.home, RETENTION_PRUNE_SCHEDULE_CONFIG_FILE), `${JSON.stringify(next, null, 2)}\n`, { mode: 0o600 })
      } catch (error) {
        retentionRuntime.retentionScheduleRuntime = current
        throw error
      }
      if (validated.changed.includes('enabled') || validated.changed.includes('intervalMs')) startRetentionPruneSchedule()
      let eventId: string | null = null
      try {
        const event = await stores.events.record({
          name: 'observability.retention.schedule.bulk_approved', ownerId: null, ts: at,
          data: {
            actor: secondApprover?.actor ?? actor, actorTokenId: secondApprover?.actorTokenId ?? actorTokenId, trigger: 'operator', approved: 'true', changed: validated.changed.join(','),
            requestedBy: secondApprover ? actor : undefined, dualApproval: secondApprover ? 'true' : 'false',
            comment: approvalComment || undefined, previewHash: currentPreviewHash, changeCount: validated.changed.length,
            before: JSON.stringify(beforeSnapshot), after: JSON.stringify(afterSnapshot),
            diff: JSON.stringify(diff.map((entry) => ({ field: entry.field, before: entry.before, after: entry.after }))),
            ...afterSnapshot,
          },
        })
        eventId = typeof event.id === 'string' ? event.id : null
        await saveRetentionScheduleSnapshot(eventId, beforeSnapshot, afterSnapshot, at, approvalComment)
      } catch { /* approval succeeds even if audit storage fails */ }
      await syncRetentionScheduleAlarm(Date.now()).catch(() => null)
      const schedule = await retentionPruneScheduleStatus()
      const history = await readRetentionScheduleHistory()
      sendRedactedJson(res, 200, {
        ok: true, applied: true, approved: true, changed: validated.changed, changes: diff, diff,
        previewHash: currentPreviewHash, at, actor: secondApprover?.actor ?? actor, requestedBy: secondApprover ? actor : null, secondApprover: secondApprover?.actor ?? null, comment: approvalComment || null, eventId, event: 'observability.retention.schedule.bulk_approved',
        config: retentionScheduleConfigView(getRetentionScheduleConfig()), schedule, history,
      })
    } catch (error) {
      sendRedactedJson(res, 500, { ok: false, error: describeError(error) })
    }
  })
  app.get('/api/observability/retention/schedule/approvals/pending', requireScope('traces:read'), requireOperatorRole, async (_req, res) => {
    try {
      const data = await readRetentionSchedulePending()
      const now = Date.now()
      const requests = data.requests.filter((entry) => entry.status === 'pending').map((entry) => ({ ...entry, expired: Date.parse(entry.expiresAt) <= now }))
      sendRedactedJson(res, 200, { ok: true, count: requests.length, requests })
    } catch (error) {
      sendRedactedJson(res, 500, { ok: false, error: describeError(error) })
    }
  })
  app.post('/api/observability/retention/schedule/apply/:requestId/approve', requireScope('traces:read'), requireOperatorRole, async (req, res) => {
    try {
      const requestId = typeof req.params.requestId === 'string' ? req.params.requestId.trim() : ''
      const body = req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body as Record<string, unknown> : {}
      const data = await readRetentionSchedulePending()
      const request = data.requests.find((entry) => entry.id === requestId)
      if (!request) {
        sendRedactedJson(res, 404, { ok: false, code: 'RETENTION_SCHEDULE_DUAL_APPROVAL_NOT_FOUND', error: 'RETENTION_SCHEDULE_DUAL_APPROVAL_NOT_FOUND' })
        return
      }
      if (request.status !== 'pending') {
        sendRedactedJson(res, 409, { ok: false, code: 'RETENTION_SCHEDULE_DUAL_APPROVAL_ALREADY_DECIDED', error: 'RETENTION_SCHEDULE_DUAL_APPROVAL_ALREADY_DECIDED' })
        return
      }
      const nowMs = Date.now()
      if (Date.parse(request.expiresAt) <= nowMs) {
        sendRedactedJson(res, 410, { ok: false, code: 'RETENTION_SCHEDULE_DUAL_APPROVAL_EXPIRED', error: 'RETENTION_SCHEDULE_DUAL_APPROVAL_EXPIRED' })
        return
      }
      const caller = (req as Request & { caller?: AuthenticatedCaller }).caller
      const actor = caller?.label ?? 'operator'
      const actorTokenId = caller?.tokenId ?? null
      const identity = actorTokenId ?? `actor:${actor}`
      if (identity === request.authorIdentity || identity === request.actor) {
        sendRedactedJson(res, 403, { ok: false, code: 'RETENTION_SCHEDULE_DUAL_APPROVAL_SAME_OPERATOR', error: 'RETENTION_SCHEDULE_DUAL_APPROVAL_SAME_OPERATOR' })
        return
      }
      if (body.reject === true) {
        request.status = 'rejected'
        await writeRetentionSchedulePending(data)
        let eventId: string | null = null
        try {
          const event = await stores.events.record({ name: 'observability.retention.schedule.dual_rejected', ownerId: null, ts: new Date(nowMs).toISOString(), data: { actor, actorTokenId: actorTokenId ?? 'none', trigger: 'operator', requestId, requestedBy: request.actor, note: typeof body.comment === 'string' ? body.comment.slice(0, 200) : undefined } })
          eventId = typeof event.id === 'string' ? event.id : null
        } catch { /* reject succeeds even if audit storage fails */ }
        sendRedactedJson(res, 200, { ok: true, rejected: true, applied: false, requestId, actor, eventId, event: 'observability.retention.schedule.dual_rejected' })
        return
      }
      const current = getRetentionScheduleConfig()
      const validated = validateRetentionSchedulePatch(current, request.patch)
      if (!validated.ok) {
        sendRedactedJson(res, 400, { ok: false, code: validated.code, error: validated.error })
        return
      }
      const currentPreviewHash = retentionSchedulePreviewHash(current, validated.next)
      if (currentPreviewHash !== request.previewHash) {
        sendRedactedJson(res, 409, { ok: false, code: 'RETENTION_SCHEDULE_PREVIEW_STALE', error: 'RETENTION_SCHEDULE_PREVIEW_STALE', previewHash: currentPreviewHash })
        return
      }
      const at = new Date(nowMs).toISOString()
      const next: RetentionScheduleConfig = { ...validated.next, updatedAt: at, updatedBy: actor }
      const beforeSnapshot = retentionScheduleConfigSnapshot(current)
      const afterSnapshot = retentionScheduleConfigSnapshot(next)
      const diff = retentionScheduleDiff(current, next, validated.changed)
      retentionRuntime.retentionScheduleRuntime = next
      try {
        await writeFileAtomic(join(stores.config.home, RETENTION_PRUNE_SCHEDULE_CONFIG_FILE), `${JSON.stringify(next, null, 2)}\n`, { mode: 0o600 })
      } catch (error) { retentionRuntime.retentionScheduleRuntime = current; throw error }
      if (validated.changed.includes('enabled') || validated.changed.includes('intervalMs')) startRetentionPruneSchedule()
      let eventId: string | null = null
      let dualEventId: string | null = null
      try {
        const event = await stores.events.record({
          name: 'observability.retention.schedule.bulk_approved', ownerId: null, ts: at,
          data: { actor, actorTokenId: actorTokenId ?? 'none', trigger: 'operator', approved: 'true', changed: validated.changed.join(','), requestedBy: request.actor, dualApproval: 'true', comment: request.comment || undefined, previewHash: currentPreviewHash, changeCount: validated.changed.length, before: JSON.stringify(beforeSnapshot), after: JSON.stringify(afterSnapshot), diff: JSON.stringify(diff.map((entry) => ({ field: entry.field, before: entry.before, after: entry.after }))), ...afterSnapshot },
        })
        eventId = typeof event.id === 'string' ? event.id : null
        const dualEvent = await stores.events.record({ name: 'observability.retention.schedule.dual_approved', ownerId: null, ts: at, data: { actor, actorTokenId: actorTokenId ?? 'none', trigger: 'operator', requestId, requestedBy: request.actor, changed: validated.changed.join(','), previewHash: currentPreviewHash } })
        dualEventId = typeof dualEvent.id === 'string' ? dualEvent.id : null
        await saveRetentionScheduleSnapshot(eventId, beforeSnapshot, afterSnapshot, at, request.comment)
      } catch { /* approval succeeds even if audit storage fails */ }
      request.status = 'approved'
      await writeRetentionSchedulePending(data)
      await syncRetentionScheduleAlarm(Date.now()).catch(() => null)
      const schedule = await retentionPruneScheduleStatus()
      const history = await readRetentionScheduleHistory()
      sendRedactedJson(res, 200, { ok: true, applied: true, approved: true, dualApproved: true, requestId, requestedBy: request.actor, approver: actor, changed: validated.changed, changes: diff, diff, previewHash: currentPreviewHash, at, actor, comment: request.comment || null, eventId, dualEventId, event: 'observability.retention.schedule.dual_approved', config: retentionScheduleConfigView(getRetentionScheduleConfig()), schedule, history })
    } catch (error) {
      sendRedactedJson(res, 500, { ok: false, error: describeError(error) })
    }
  })
  app.post('/api/observability/retention/schedule/apply/:requestId/reject', requireScope('traces:read'), requireOperatorRole, async (req, res) => {
    try {
      const requestId = typeof req.params.requestId === 'string' ? req.params.requestId.trim() : ''
      const body = req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body as Record<string, unknown> : {}
      const data = await readRetentionSchedulePending()
      const request = data.requests.find((entry) => entry.id === requestId)
      if (!request) {
        sendRedactedJson(res, 404, { ok: false, code: 'RETENTION_SCHEDULE_DUAL_APPROVAL_NOT_FOUND', error: 'RETENTION_SCHEDULE_DUAL_APPROVAL_NOT_FOUND' })
        return
      }
      if (request.status !== 'pending') {
        sendRedactedJson(res, 409, { ok: false, code: 'RETENTION_SCHEDULE_DUAL_APPROVAL_ALREADY_DECIDED', error: 'RETENTION_SCHEDULE_DUAL_APPROVAL_ALREADY_DECIDED' })
        return
      }
      const caller = (req as Request & { caller?: AuthenticatedCaller }).caller
      const actor = caller?.label ?? 'operator'
      const actorTokenId = caller?.tokenId ?? null
      const identity = actorTokenId ?? `actor:${actor}`
      if (identity === request.authorIdentity || identity === request.actor) {
        sendRedactedJson(res, 403, { ok: false, code: 'RETENTION_SCHEDULE_DUAL_APPROVAL_SAME_OPERATOR', error: 'RETENTION_SCHEDULE_DUAL_APPROVAL_SAME_OPERATOR' })
        return
      }
      request.status = 'rejected'
      await writeRetentionSchedulePending(data)
      let eventId: string | null = null
      try {
        const event = await stores.events.record({ name: 'observability.retention.schedule.dual_rejected', ownerId: null, ts: new Date().toISOString(), data: { actor, actorTokenId: actorTokenId ?? 'none', trigger: 'operator', requestId, requestedBy: request.actor, note: typeof body.comment === 'string' ? body.comment.slice(0, 200) : undefined } })
        eventId = typeof event.id === 'string' ? event.id : null
      } catch { /* reject succeeds even if audit storage fails */ }
      sendRedactedJson(res, 200, { ok: true, rejected: true, applied: false, requestId, actor, eventId, event: 'observability.retention.schedule.dual_rejected' })
    } catch (error) {
      sendRedactedJson(res, 500, { ok: false, error: describeError(error) })
    }
  })
  app.put('/api/observability/retention/schedule', requireScope('traces:read'), requireOperatorRole, handleRetentionScheduleUpdate)
  app.patch('/api/observability/retention/schedule', requireScope('traces:read'), requireOperatorRole, handleRetentionScheduleUpdate)
  app.post('/api/observability/retention/schedule', requireScope('traces:read'), requireOperatorRole, handleRetentionScheduleUpdate)
  app.put('/api/observability/retention/schedule/config', requireScope('traces:read'), requireOperatorRole, handleRetentionScheduleUpdate)
  app.patch('/api/observability/retention/schedule/config', requireScope('traces:read'), requireOperatorRole, handleRetentionScheduleUpdate)

  // R541: restore a previous schedule configuration from the audit history (one click, confirmed, audited).
  const handleRetentionScheduleRestore = async (req: Request, res: Response): Promise<void> => {
    try {
      const body = req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body as Record<string, unknown> : {}
      const rawEventId = typeof body.eventId === 'string' ? body.eventId.trim() : ''
      if (!rawEventId || !/^[A-Za-z0-9_.:-]{1,200}$/.test(rawEventId)) {
        sendRedactedJson(res, 400, { ok: false, code: 'INVALID_RETENTION_SCHEDULE_EVENT_ID', error: 'INVALID_RETENTION_SCHEDULE_EVENT_ID' })
        return
      }
      if (body.confirm !== true) {
        sendRedactedJson(res, 400, { ok: false, code: 'RETENTION_SCHEDULE_RESTORE_CONFIRM_REQUIRED', error: 'RETENTION_SCHEDULE_RESTORE_CONFIRM_REQUIRED' })
        return
      }
      const names = ['observability.retention.schedule.updated', 'observability.retention.schedule.restored', 'observability.retention.schedule.bulk_approved', 'observability.retention.schedule.dual_approved'] as const
      let source: { id: string; data: Record<string, unknown>; ts?: string } | null = null
      for (const name of names) {
        let scanCursor: string | undefined
        for (let pass = 0; pass < 20 && !source; pass += 1) {
          const page = await stores.events.list({
            access: { operator: true },
            name,
            since: '1970-01-01T00:00:00.000Z',
            cursor: pass === 0 ? undefined : scanCursor,
            limit: 100,
          })
          const found = page.events.find((event) => event.id === rawEventId)
          if (found) source = { id: found.id, data: found.data as Record<string, unknown>, ts: found.ts }
          if (!page.hasMore || !page.cursor || page.cursor === scanCursor) break
          scanCursor = page.cursor
        }
        if (source) break
      }
      if (!source) {
        sendRedactedJson(res, 404, { ok: false, code: 'RETENTION_SCHEDULE_EVENT_NOT_FOUND', error: 'RETENTION_SCHEDULE_EVENT_NOT_FOUND' })
        return
      }
      const sidecarSnapshots = await readRetentionScheduleSnapshots()
      const beforeSnapshot = sidecarSnapshots[source.id]?.before ?? parseRetentionScheduleSnapshot(source.data.before)
      if (!beforeSnapshot) {
        sendRedactedJson(res, 400, { ok: false, code: 'RETENTION_SCHEDULE_HISTORY_UNAVAILABLE', error: 'RETENTION_SCHEDULE_HISTORY_UNAVAILABLE' })
        return
      }
      const current = getRetentionScheduleConfig()
      const snapEnabled = beforeSnapshot.enabled
      const snapDryRun = beforeSnapshot.dryRun
      const snapInterval = beforeSnapshot.intervalMs
      const snapOrphan = beforeSnapshot.orphanMaxAgeMs
      const snapAlarmRaw = beforeSnapshot.alarmAfterIntervals ?? beforeSnapshot.alertAfterIntervals
      const snapEscalationRaw = beforeSnapshot.alarmEscalationIntervals ?? beforeSnapshot.escalationIntervals ?? beforeSnapshot.escalationAfterIntervals
      const snapTemplatesRaw = beforeSnapshot.alarmChannelTemplates && typeof beforeSnapshot.alarmChannelTemplates === 'object' && !Array.isArray(beforeSnapshot.alarmChannelTemplates)
        ? beforeSnapshot.alarmChannelTemplates as Record<string, unknown> : null
      const snapWindows = beforeSnapshot.windows !== undefined ? normalizeRetentionScheduleWindows(beforeSnapshot.windows) : null
      const snapLimits = beforeSnapshot.stateLimits !== undefined ? normalizeRetentionStateLimits(beforeSnapshot.stateLimits) : null
      if ((snapWindows && !snapWindows.ok) || (snapLimits && !snapLimits.ok) || typeof snapEnabled !== 'boolean' || typeof snapDryRun !== 'boolean' ||
        typeof snapInterval !== 'number' || !Number.isInteger(snapInterval) || snapInterval < RETENTION_SCHEDULE_MIN_INTERVAL_MS || snapInterval > RETENTION_SCHEDULE_MAX_INTERVAL_MS ||
        typeof snapOrphan !== 'number' || !Number.isInteger(snapOrphan) || snapOrphan < RETENTION_SCHEDULE_MIN_ORPHAN_MS || snapOrphan > RETENTION_SCHEDULE_MAX_ORPHAN_MS ||
        (snapAlarmRaw !== undefined && (typeof snapAlarmRaw !== 'number' || !Number.isInteger(snapAlarmRaw) ||
          snapAlarmRaw < RETENTION_SCHEDULE_MIN_ALARM_INTERVALS || snapAlarmRaw > RETENTION_SCHEDULE_MAX_ALARM_INTERVALS)) ||
        (snapEscalationRaw !== undefined && (typeof snapEscalationRaw !== 'number' || !Number.isInteger(snapEscalationRaw) ||
          snapEscalationRaw < RETENTION_SCHEDULE_MIN_ALARM_INTERVALS || snapEscalationRaw > RETENTION_SCHEDULE_MAX_ALARM_INTERVALS)) ||
        (snapTemplatesRaw !== null && Object.keys(snapTemplatesRaw).some((key) => key !== 'webhook' && key !== 'paging'))) {
        sendRedactedJson(res, 400, { ok: false, code: 'RETENTION_SCHEDULE_HISTORY_UNAVAILABLE', error: 'RETENTION_SCHEDULE_HISTORY_UNAVAILABLE' })
        return
      }
      const caller = (req as Request & { caller?: AuthenticatedCaller }).caller
      const actor = caller?.label ?? 'operator'
      const actorTokenId = caller?.tokenId ?? null
      const at = new Date().toISOString()
      const next: RetentionScheduleConfig = {
        ...current,
        enabled: snapEnabled,
        dryRun: snapDryRun,
        intervalMs: snapInterval,
        orphanMaxAgeMs: snapOrphan,
        alarmAfterIntervals: typeof snapAlarmRaw === 'number' ? snapAlarmRaw : current.alarmAfterIntervals,
        alarmEscalationIntervals: typeof snapEscalationRaw === 'number' ? snapEscalationRaw : current.alarmEscalationIntervals,
        alarmChannelTemplates: snapTemplatesRaw ? {
          webhook: typeof snapTemplatesRaw.webhook === 'string' ? snapTemplatesRaw.webhook : current.alarmChannelTemplates.webhook,
          paging: typeof snapTemplatesRaw.paging === 'string' ? snapTemplatesRaw.paging : current.alarmChannelTemplates.paging,
        } : current.alarmChannelTemplates,
        windows: snapWindows && snapWindows.ok ? snapWindows.windows : current.windows,
        stateLimits: snapLimits && snapLimits.ok ? snapLimits.stateLimits : current.stateLimits,
        updatedAt: at,
        updatedBy: actor,
      }
      const beforeSnap = retentionScheduleConfigSnapshot(current)
      const afterSnap = retentionScheduleConfigSnapshot(next)
      const changed: string[] = Object.keys(afterSnap).filter((field) => retentionCanonicalJson(beforeSnap[field] ?? null) !== retentionCanonicalJson(afterSnap[field] ?? null))
      retentionRuntime.retentionScheduleRuntime = next
      try {
        await writeFileAtomic(join(stores.config.home, RETENTION_PRUNE_SCHEDULE_CONFIG_FILE), `${JSON.stringify(next, null, 2)}\n`, { mode: 0o600 })
      } catch (error) {
        retentionRuntime.retentionScheduleRuntime = current
        throw error
      }
      if (changed.includes('enabled') || changed.includes('intervalMs')) startRetentionPruneSchedule()
      const beforeData = retentionScheduleConfigSnapshot(current)
      const afterData = retentionScheduleConfigSnapshot(next)
      let updateEventId: string | null = null
      let restoredEventId: string | null = null
      try {
        const updateEvent = await stores.events.record({
          name: 'observability.retention.schedule.updated',
          ownerId: null,
          ts: at,
          data: {
            actor, actorTokenId, trigger: 'operator', changed: changed.join(',') || 'none', restoredFromEventId: rawEventId,
            before: JSON.stringify(beforeData), after: JSON.stringify(afterData),
            ...afterData,
          },
        })
        updateEventId = typeof updateEvent.id === 'string' ? updateEvent.id : null
        const restoredEvent = await stores.events.record({
          name: 'observability.retention.schedule.restored',
          ownerId: null,
          ts: new Date().toISOString(),
          data: {
            actor, actorTokenId, trigger: 'operator', changed: changed.join(',') || 'none', sourceEventId: rawEventId, updateEventId: updateEventId ?? 'none',
            before: JSON.stringify(beforeData), after: JSON.stringify(afterData),
            ...afterData,
          },
        })
        restoredEventId = typeof restoredEvent.id === 'string' ? restoredEvent.id : null
        await saveRetentionScheduleSnapshot(updateEventId, beforeData, afterData, at)
        await saveRetentionScheduleSnapshot(restoredEventId, beforeData, afterData, at)
      } catch { /* restore succeeds even if audit storage fails */ }
      await syncRetentionScheduleAlarm(Date.now()).catch(() => null)
      const schedule = await retentionPruneScheduleStatus()
      const history = await readRetentionScheduleHistory()
      sendRedactedJson(res, 200, {
        ok: true,
        restored: true,
        restoredChanged: changed.length > 0,
        changed,
        at,
        actor,
        eventId: restoredEventId ?? updateEventId,
        restoredEventId,
        updateEventId,
        sourceEventId: rawEventId,
        event: 'observability.retention.schedule.restored',
        config: retentionScheduleConfigView(getRetentionScheduleConfig()),
        schedule,
        history,
      })
    } catch (error) {
      sendRedactedJson(res, 500, { ok: false, error: describeError(error) })
    }
  }
  await (await import('./src/server/routes/r569-routes-15547.js')).register(app, { app, describeError, handleRetentionScheduleRestore, readRetentionScheduleHistory, requireOperatorRole, requireScope, retentionPruneScheduleStatus, sendRedactedJson, executeRetentionPruneRun: (...args: [RetentionPruneRunInput]) => executeRetentionPruneRun(...args) })

  // R544: scheduled auto-rotation of the archive encryption trust store (with audit) and import progress inspection.
  const TASK_ARCHIVE_TRUST_STORE_FILE = 'task-archive-trust-store.json'
  function parseRetentionImportCheckpointProgress(raw: Record<string, unknown>, streamBytes: number, segmentsTotal = 0): Record<string, unknown> {
    const offset = Number(raw.offset ?? raw.bytesRead ?? 0)
    const safeOffset = Number.isFinite(offset) && offset >= 0 ? Math.trunc(offset) : 0
    const bytesRead = Number(raw.bytesRead ?? safeOffset)
    const totalBytes = Number.isFinite(streamBytes) && streamBytes > 0 ? streamBytes : safeOffset
    const percent = totalBytes > 0 ? Math.min(100, Math.round((Math.min(safeOffset, totalBytes) / totalBytes) * 10000) / 100) : 0
    const completed = Array.isArray(raw.completedSegments) ? raw.completedSegments.length : Number(raw.segmentsCompleted ?? 0)
    const segmentsCompleted = Number.isFinite(completed) ? completed : 0
    const total = segmentsTotal > 0 ? segmentsTotal : Number(raw.segmentsTotal ?? 0) || segmentsCompleted
    return { offset: safeOffset, bytesRead: Number.isFinite(bytesRead) ? Math.trunc(bytesRead) : safeOffset, streamBytes: totalBytes, percent, segmentsCompleted, segmentsTotal: total }
  }
  await (await import('./src/server/routes/r569-routes-15604.js')).register(app, { TASK_ARCHIVE_TRUST_STORE_FILE, __lazy_0, app, basename, describeError, dirname, isAbsolute, join, parseRetentionImportCheckpointProgress, performRetentionPrune, performTaskArchiveResign, readFile, readTaskArchiveResignState, readdir, requireOperatorRole, requireScope, sendRedactedJson, stat, stores, syncRetentionScheduleAlarm, writeFileAtomic })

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
  await (await import('./src/server/routes/r569-routes-15816.js')).register(app, { __lazy_0, app, describeError, join, parseRetentionTimeValue, requireOperatorRole, requireScope, sendRedactedJson, stores })

  // R537/R538: operator history of retention prune audit events. Newest first;
  // cursor `before`/`after` is bound to the normalized filter context, and
  // `format=csv|json` exports all matching events with readable columns.
  // R542: audit compare grouping, XLSX/JSON exports with per-actor changes and saved filter views.
  const RETENTION_AUDIT_VIEWS_FILE = 'retention-audit-views.json'
  const RETENTION_AUDIT_VIEWS_MAX = 50
  type RetentionAuditGroup = 'actor' | 'trigger' | 'token'
  interface RetentionAuditView {
    id: string
    name: string
    createdAt: string
    createdBy: string
    actorTokenId: string | null
    actor: string | null
    dryRun: boolean | null
    from: string | null
    to: string | null
    eventId: string | null
    minCount: number | null
    maxCount: number | null
    trigger: 'operator' | 'schedule' | null
    summary: string | null
    groupBy: RetentionAuditGroup | null
    compareFrom: string | null
    compareTo: string | null
    format: string | null
    shared?: boolean
    sharedWith?: string[] | null
    sharedAt?: string | null
    sharedBy?: string | null
    ownerTokenId?: string | null
  }
  function retentionAuditXlsxEscape(value: string): string {
    return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/\u0000-\u0008\u000b\u000c\u000e-\u001f/g, '')
  }
  function retentionAuditCrc32(input: Buffer): number {
    let crc = 0xffffffff
    for (let i = 0; i < input.length; i += 1) {
      crc ^= input[i]!
      for (let bit = 0; bit < 8; bit += 1) crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1))
    }
    return (crc ^ 0xffffffff) >>> 0
  }
  function retentionAuditXlsxColumn(index: number): string {
    let value = index + 1
    let out = ''
    while (value > 0) {
      const rem = (value - 1) % 26
      out = String.fromCharCode(65 + rem) + out
      value = Math.floor((value - 1) / 26)
    }
    return out
  }
  type RetentionAuditChart = { title: string; categories: string[]; series: Array<{ name: string; values: number[] }> }
  function retentionAuditXlsxSheetXml(rows: unknown[][], withDrawing = false): string {
    const body = rows.map((row, rowIndex) => {
      const cells = row.map((cell, colIndex) => {
        const ref = `${retentionAuditXlsxColumn(colIndex)}${rowIndex + 1}`
        if (typeof cell === 'number' && Number.isFinite(cell)) return `<c r="${ref}"><v>${cell}</v></c>`
        if (typeof cell === 'boolean') return `<c r="${ref}" t="b"><v>${cell ? 1 : 0}</v></c>`
        if (cell === null || cell === undefined) return ''
        const text = retentionAuditXlsxEscape(typeof cell === 'object' ? JSON.stringify(cell) : String(cell))
        return `<c r="${ref}" t="inlineStr"><is><t xml:space="preserve">${text}</t></is></c>`
      }).join('')
      return `<row r="${rowIndex + 1}">${cells}</row>`
    }).join('')
    const drawing = withDrawing ? '<drawing r:id="rId1"/>' : ''
    return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheetData>${body}</sheetData>${drawing}</worksheet>`
  }
  function retentionAuditXlsxChartXml(sheetName: string, chart: RetentionAuditChart): string {
    const count = chart.categories.length
    if (count === 0) return ''
    const quoted = `'${sheetName.replace(/'/g, "''")}'`
    const series = chart.series.map((serie, index) => {
      const col = retentionAuditXlsxColumn(index + 1)
      const range = `${quoted}!$${col}$2:$${col}$${count + 1}`
      const catRange = `${quoted}!$A$2:$A$${count + 1}`
      return `<c:ser><c:idx val="${index}"/><c:order val="${index}"/><c:tx><c:v>${retentionAuditXlsxEscape(serie.name)}</c:v></c:tx><c:cat><c:strRef><c:f>${retentionAuditXlsxEscape(catRange)}</c:f></c:strRef></c:cat><c:val><c:numRef><c:f>${retentionAuditXlsxEscape(range)}</c:f></c:numRef></c:val><c:smooth val="0"/></c:ser>`
    }).join('')
    return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><c:chartSpace xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><c:chart><c:title><c:tx><c:rich><a:bodyPr/><a:lstStyle/><a:p><a:r><a:t>${retentionAuditXlsxEscape(chart.title)}</a:t></a:r></a:p></c:rich></c:tx></c:title><c:autoTitleDeleted val="0"/><c:plotArea><c:layout/><c:lineChart><c:grouping val="standard"/><c:varyColors val="0"/>${series}<c:marker val="1"/><c:axId val="1"/><c:axId val="2"/></c:lineChart><c:catAx><c:axId val="1"/><c:scaling><c:orientation val="minMax"/></c:scaling><c:delete val="0"/><c:axPos val="b"/><c:crossAx val="2"/></c:catAx><c:valAx><c:axId val="2"/><c:scaling><c:orientation val="minMax"/></c:scaling><c:delete val="0"/><c:axPos val="l"/><c:crossAx val="1"/></c:valAx></c:plotArea><c:legend><c:legendPos val="b"/></c:legend><c:plotVisOnly val="1"/></c:chart></c:chartSpace>`
  }
  function buildRetentionAuditXlsx(sheets: Array<{ name: string; rows: unknown[][]; chart?: RetentionAuditChart }>): Buffer {
    const usedNames = new Set<string>()
    const safeSheets = sheets.slice(0, 12).map((sheet, index) => {
      let base = (sheet.name || `Sheet${index + 1}`).replace(/[\\/?*\[\]:]/g, ' ').trim().slice(0, 31) || `Sheet${index + 1}`
      let name = base
      let suffix = 2
      while (usedNames.has(name)) { base = base.slice(0, 29); name = `${base}-${suffix}`; suffix += 1 }
      usedNames.add(name)
      const hasChart = Boolean(sheet.chart && sheet.chart.categories.length > 0 && sheet.chart.series.length > 0)
      return { name, xml: retentionAuditXlsxSheetXml(sheet.rows, hasChart), chart: hasChart ? sheet.chart! : null }
    })
    const chartSheetIndex = safeSheets.findIndex((sheet) => sheet.chart !== null)
    const files: Array<{ path: string; content: Buffer }> = []
    const contentTypes = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${safeSheets.map((_, index) => `<Override PartName="/xl/worksheets/sheet${index + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')}${chartSheetIndex >= 0 ? '<Override PartName="/xl/drawings/drawing1.xml" ContentType="application/vnd.openxmlformats-officedocument.drawing+xml"/><Override PartName="/xl/charts/chart1.xml" ContentType="application/vnd.openxmlformats-officedocument.drawingml.chart+xml"/>' : ''}</Types>`
    const rels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`
    const workbook = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${safeSheets.map((sheet, index) => `<sheet name="${retentionAuditXlsxEscape(sheet.name)}" sheetId="${index + 1}" r:id="rId${index + 1}"/>`).join('')}</sheets></workbook>`
    const workbookRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${safeSheets.map((_, index) => `<Relationship Id="rId${index + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${index + 1}.xml"/>`).join('')}<Relationship Id="rId${safeSheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`
    const styles = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="1"><font><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/></cellXfs></styleSheet>`
    files.push({ path: '[Content_Types].xml', content: Buffer.from(contentTypes) })
    files.push({ path: '_rels/.rels', content: Buffer.from(rels) })
    files.push({ path: 'xl/workbook.xml', content: Buffer.from(workbook) })
    files.push({ path: 'xl/_rels/workbook.xml.rels', content: Buffer.from(workbookRels) })
    files.push({ path: 'xl/styles.xml', content: Buffer.from(styles) })
    safeSheets.forEach((sheet, index) => files.push({ path: `xl/worksheets/sheet${index + 1}.xml`, content: Buffer.from(sheet.xml) }))
    if (chartSheetIndex >= 0) {
      const chartSheet = safeSheets[chartSheetIndex]!
      const sheetRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/drawing" Target="../drawings/drawing1.xml"/></Relationships>`
      const drawing = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><xdr:wsDr xmlns:xdr="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><xdr:twoCellAnchor><xdr:from><xdr:col>0</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>1</xdr:row><xdr:rowOff>0</xdr:rowOff></xdr:from><xdr:to><xdr:col>8</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>18</xdr:row><xdr:rowOff>0</xdr:rowOff></xdr:to><xdr:graphicFrame macro=""><xdr:nvGraphicFramePr><xdr:cNvPr id="2" name="Trend chart"/><xdr:cNvGraphicFramePr/></xdr:nvGraphicFramePr><xdr:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/></xdr:xfrm><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/chart"><c:chart xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" r:id="rId1"/></a:graphicData></a:graphic></xdr:graphicFrame><xdr:clientData/></xdr:twoCellAnchor></xdr:wsDr>`
      const drawingRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/chart" Target="../charts/chart1.xml"/></Relationships>`
      files.push({ path: `xl/worksheets/_rels/sheet${chartSheetIndex + 1}.xml.rels`, content: Buffer.from(sheetRels) })
      files.push({ path: 'xl/drawings/drawing1.xml', content: Buffer.from(drawing) })
      files.push({ path: 'xl/drawings/_rels/drawing1.xml.rels', content: Buffer.from(drawingRels) })
      files.push({ path: 'xl/charts/chart1.xml', content: Buffer.from(retentionAuditXlsxChartXml(chartSheet.name, chartSheet.chart!)) })
    }
    const localParts: Buffer[] = []
    const centralParts: Buffer[] = []
    let offset = 0
    const dosTime = 0
    const dosDate = ((2026 - 1980) << 9) | (1 << 5) | 1
    files.forEach((file) => {
      const name = Buffer.from(file.path)
      const raw = file.content
      const compressed = deflateRawSync(raw)
      const crc = retentionAuditCrc32(raw)
      const local = Buffer.alloc(30)
      local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(20, 4); local.writeUInt16LE(0x0800, 6); local.writeUInt16LE(8, 8)
      local.writeUInt16LE(dosTime, 10); local.writeUInt16LE(dosDate, 12); local.writeUInt32LE(crc, 14)
      local.writeUInt32LE(compressed.length, 18); local.writeUInt32LE(raw.length, 22); local.writeUInt16LE(name.length, 26); local.writeUInt16LE(0, 28)
      localParts.push(local, name, compressed)
      const central = Buffer.alloc(46)
      central.writeUInt32LE(0x02014b50, 0); central.writeUInt16LE(20, 4); central.writeUInt16LE(20, 6); central.writeUInt16LE(0x0800, 8); central.writeUInt16LE(8, 10)
      central.writeUInt16LE(dosTime, 12); central.writeUInt16LE(dosDate, 14); central.writeUInt32LE(crc, 16)
      central.writeUInt32LE(compressed.length, 20); central.writeUInt32LE(raw.length, 24); central.writeUInt16LE(name.length, 28)
      central.writeUInt16LE(0, 30); central.writeUInt16LE(0, 32); central.writeUInt16LE(0, 34); central.writeUInt16LE(0, 36); central.writeUInt32LE(0, 38); central.writeUInt32LE(offset, 42)
      centralParts.push(central, name)
      offset += local.length + name.length + compressed.length
    })
    const centralSize = centralParts.reduce((sum, part) => sum + part.length, 0)
    const eocd = Buffer.alloc(22)
    eocd.writeUInt32LE(0x06054b50, 0); eocd.writeUInt16LE(0, 4); eocd.writeUInt16LE(0, 6)
    eocd.writeUInt16LE(files.length, 8); eocd.writeUInt16LE(files.length, 10); eocd.writeUInt32LE(centralSize, 12); eocd.writeUInt32LE(offset, 16); eocd.writeUInt16LE(0, 20)
    return Buffer.concat([...localParts, ...centralParts, eocd])
  }
  function retentionAuditViewPayload(raw: Record<string, unknown>): { ok: true; view: Omit<RetentionAuditView, 'id' | 'name' | 'createdAt' | 'createdBy'> } | { ok: false; code: string } {
    const fail = { ok: false as const, code: 'INVALID_RETENTION_AUDIT_VIEW_PAYLOAD' }
    const textOrNull = (key: string, max: number, pattern?: RegExp): string | null | 'invalid' => {
      const value = raw[key]
      if (value === undefined || value === null || value === '') return null
      if (typeof value !== 'string') return 'invalid'
      const trimmed = value.trim()
      if (!trimmed) return null
      if (trimmed.length > max || /[\u0000-\u001f\u007f]/.test(trimmed)) return 'invalid'
      if (pattern && !pattern.test(trimmed)) return 'invalid'
      return trimmed
    }
    const actor = textOrNull('actor', 120)
    const actorTokenId = textOrNull('actorTokenId', 200)
    const eventId = textOrNull('eventId', 200, /^[A-Za-z0-9_.:-]{1,200}$/)
    const from = textOrNull('from', 80)
    const to = textOrNull('to', 80)
    const compareFrom = textOrNull('compareFrom', 80)
    const compareTo = textOrNull('compareTo', 80)
    if ([actor, actorTokenId, eventId, from, to, compareFrom, compareTo].includes('invalid')) return fail
    for (const timeValue of [from, to, compareFrom, compareTo]) {
      if (typeof timeValue === 'string') {
        const parsedTime = parseRetentionTimeValue(timeValue)
        if (!parsedTime.ok) return fail
      }
    }
    const dryRun = raw.dryRun === undefined || raw.dryRun === null || raw.dryRun === '' ? null : raw.dryRun
    if (dryRun !== null && typeof dryRun !== 'boolean') return fail
    const rawTrigger = textOrNull('trigger', 20)
    if (rawTrigger === 'invalid' || (rawTrigger !== null && rawTrigger !== 'operator' && rawTrigger !== 'schedule' && rawTrigger !== 'all')) return fail
    const rawSummary = textOrNull('summary', 20)
    const rawGroup = textOrNull('groupBy', 20) ?? textOrNull('group', 20)
    if (rawSummary === 'invalid' || rawGroup === 'invalid') return fail
    if (rawSummary !== null && !['actor', 'trigger', 'token', 'none'].includes(rawSummary)) return fail
    if (rawGroup !== null && !['actor', 'trigger', 'token'].includes(rawGroup)) return fail
    const rawFormat = textOrNull('format', 20)
    if (rawFormat === 'invalid' || (rawFormat !== null && !['csv', 'json', 'xlsx', 'ndjson'].includes(rawFormat))) return fail
    const parseBound = (value: unknown): number | null | 'invalid' => {
      if (value === undefined || value === null || value === '') return null
      if (typeof value === 'number' && Number.isSafeInteger(value) && value >= 0) return value
      if (typeof value === 'string' && /^(0|[1-9]\d{0,8})$/.test(value.trim())) return Number(value.trim())
      return 'invalid'
    }
    const minCount = parseBound(raw.minCount)
    const maxCount = parseBound(raw.maxCount)
    if (minCount === 'invalid' || maxCount === 'invalid' || (minCount !== null && maxCount !== null && minCount > maxCount)) return fail
    return {
      ok: true,
      view: {
        actorTokenId, actor, dryRun, from, to, eventId, minCount, maxCount,
        trigger: rawTrigger === 'operator' || rawTrigger === 'schedule' ? rawTrigger : null,
        summary: rawSummary, groupBy: (rawGroup as RetentionAuditGroup | null) ?? null,
        compareFrom, compareTo, format: rawFormat,
      },
    }
  }
  async function readRetentionAuditViews(): Promise<{ version: number; views: RetentionAuditView[] }> {
    try {
      const raw = JSON.parse(await readFile(join(stores.config.home, RETENTION_AUDIT_VIEWS_FILE), 'utf8')) as Record<string, unknown>
      const views = Array.isArray(raw.views) ? raw.views.filter((view): view is RetentionAuditView => Boolean(view && typeof view === 'object' && typeof (view as Record<string, unknown>).id === 'string' && typeof (view as Record<string, unknown>).name === 'string')).slice(0, RETENTION_AUDIT_VIEWS_MAX) : []
      return { version: 1, views }
    } catch { return { version: 1, views: [] } }
  }
  async function writeRetentionAuditViews(data: { version: number; views: RetentionAuditView[] }): Promise<void> {
    await writeFileAtomic(join(stores.config.home, RETENTION_AUDIT_VIEWS_FILE), `${JSON.stringify(data, null, 2)}\n`, { mode: 0o600 })
  }
  function retentionAuditChangesByActor(events: Array<Record<string, unknown>>, compare: boolean): Array<Record<string, unknown>> {
    const map = new Map<string, { actor: string; runsA: number; changedA: number; errorsA: number; runsB: number; changedB: number; errorsB: number; runs: number; changed: number; errors: number; droppedEntries: number; actorTokenIds: Set<string> }>()
    for (const event of events) {
      const actor = String(event.actor ?? 'operator')
      let row = map.get(actor)
      if (!row) { row = { actor, runsA: 0, changedA: 0, errorsA: 0, runsB: 0, changedB: 0, errorsB: 0, runs: 0, changed: 0, errors: 0, droppedEntries: 0, actorTokenIds: new Set() }; map.set(actor, row) }
      if (typeof event.actorTokenId === 'string' && event.actorTokenId) row.actorTokenIds.add(event.actorTokenId)
      const changedStates = Array.isArray(event.changedStates) ? event.changedStates as string[] : []
      const errorStates = Array.isArray(event.errorStates) ? event.errorStates as string[] : []
      const counts = (event.counts ?? {}) as Record<string, number>
      const changed = changedStates.length > 0 || Object.values(counts).some((value) => value > 0) ? 1 : 0
      const errors = errorStates.length > 0 ? 1 : 0
      const dropped = Number(counts.droppedEntries ?? 0)
      if (compare) {
        if (event.inPeriodA === true) { row.runsA += 1; row.changedA += changed; row.errorsA += errors }
        if (event.inPeriodB === true) { row.runsB += 1; row.changedB += changed; row.errorsB += errors }
      } else {
        row.runs += 1; row.changed += changed; row.errors += errors; row.droppedEntries += dropped
      }
    }
    return [...map.values()].map((row) => ({
      actor: row.actor,
      actorTokenIds: [...row.actorTokenIds].sort(),
      runs: compare ? row.runsA + row.runsB : row.runs,
      changed: compare ? row.changedA + row.changedB : row.changed,
      errors: compare ? row.errorsA + row.errorsB : row.errors,
      droppedEntries: row.droppedEntries,
      ...(compare ? {
        periodA: { runs: row.runsA, changed: row.changedA, errors: row.errorsA },
        periodB: { runs: row.runsB, changed: row.changedB, errors: row.errorsB },
        delta: { runs: row.runsB - row.runsA, changed: row.changedB - row.changedA, errors: row.errorsB - row.errorsA },
      } : {}),
    })).sort((a, b) => Number(b.runs) - Number(a.runs) || String(a.actor).localeCompare(String(b.actor)))
  }

  function retentionAuditTrendSheet(events: Array<Record<string, unknown>>): { name: string; rows: unknown[][]; chart: RetentionAuditChart } {
    const buckets = new Map<string, { period: string; runs: number; changed: number; errors: number; changedStates: number; droppedEntries: number }>()
    for (const event of events) {
      const ts = String(event.ts ?? '')
      const period = ts ? ts.slice(0, 10) : 'unknown'
      let row = buckets.get(period)
      if (!row) { row = { period, runs: 0, changed: 0, errors: 0, changedStates: 0, droppedEntries: 0 }; buckets.set(period, row) }
      const counts = (event.counts ?? {}) as Record<string, number>
      const changedStates = Array.isArray(event.changedStates) ? (event.changedStates as string[]) : []
      const errorStates = Array.isArray(event.errorStates) ? (event.errorStates as string[]) : []
      row.runs += 1
      if (changedStates.length > 0 || Object.values(counts).some((value) => value > 0)) row.changed += 1
      if (errorStates.length > 0) row.errors += 1
      row.changedStates += changedStates.length
      row.droppedEntries += Number(counts.droppedEntries ?? 0)
    }
    const list = [...buckets.values()].sort((a, b) => a.period.localeCompare(b.period))
    const rows: unknown[][] = [['period', 'runs', 'changed', 'errors', 'changedStates', 'droppedEntries'], ...list.map((row) => [row.period, row.runs, row.changed, row.errors, row.changedStates, row.droppedEntries])]
    return {
      name: 'Trends', rows,
      chart: { title: 'Retention audit trend', categories: list.map((row) => row.period), series: [
        { name: 'Runs', values: list.map((row) => row.runs) },
        { name: 'Changed', values: list.map((row) => row.changed) },
        { name: 'Errors', values: list.map((row) => row.errors) },
      ] },
    }
  }
  function retentionAuditPeriodsTrendSheet(rows: Array<Record<string, unknown>>, periodLabels: string[]): { name: string; rows: unknown[][]; chart: RetentionAuditChart } {
    const totals = periodLabels.map((label, index) => {
      let runs = 0; let changed = 0; let errors = 0
      for (const row of rows) {
        const periods = Array.isArray(row.periods) ? row.periods as Array<Record<string, unknown>> : []
        const p = periods[index]
        if (!p) continue
        runs += Number(p.runs ?? 0); changed += Number(p.changed ?? 0); errors += Number(p.errors ?? 0)
      }
      return { label, runs, changed, errors }
    })
    const sheetRows: unknown[][] = [['period', 'runs', 'changed', 'errors'], ...totals.map((row) => [row.label, row.runs, row.changed, row.errors])]
    return {
      name: 'Trends', rows: sheetRows,
      chart: { title: 'Retention audit multi-period trend', categories: totals.map((row) => row.label), series: [
        { name: 'Runs', values: totals.map((row) => row.runs) },
        { name: 'Changed', values: totals.map((row) => row.changed) },
        { name: 'Errors', values: totals.map((row) => row.errors) },
      ] },
    }
  }

  await (await import('./src/server/routes/r569-routes-16228.js')).register(app, { app, buildRetentionAuditXlsx, compareRetentionAuditNewer, describeError, encodeRetentionAuditCursor, parseRetentionAuditCursor, parseRetentionTimeValue, requireOperatorRole, requireScope, retentionAuditChangesByActor, retentionAuditFilterContext, retentionAuditPeriodsTrendSheet, retentionAuditTrendSheet, sendRedactedJson, stores })

  // R542: saved retention audit filter views.
  function retentionAuditViewAccess(view: RetentionAuditView, tokenId: string | null): { readOnly: boolean; canEdit: boolean; canShare: boolean; owner: boolean; shared: boolean; visible: boolean } {
    const owner = view.ownerTokenId ? tokenId !== null && view.ownerTokenId === tokenId : true
    const shared = view.shared === true
    const allowed = sharedWithIncludes(view.sharedWith, tokenId)
    const visible = owner || (shared && allowed)
    const readOnly = !owner && shared
    return { readOnly, canEdit: owner, canShare: owner, owner, shared, visible }
  }
  function sharedWithIncludes(sharedWith: string[] | null | undefined, tokenId: string | null): boolean {
    if (!sharedWith || sharedWith.length === 0) return true
    return tokenId !== null && sharedWith.includes(tokenId)
  }
  await (await import('./src/server/routes/r569-routes-17036.js')).register(app, { RETENTION_AUDIT_VIEWS_MAX, app, describeError, readRetentionAuditViews, requireOperatorRole, requireScope, retentionAuditViewAccess, retentionAuditViewPayload, sendRedactedJson, stores, writeRetentionAuditViews })

  // R544: operator annotations on audit events (CRUD, audited), per-actor trend anomalies and signed read-only share links.
  const RETENTION_AUDIT_ANNOTATIONS_FILE = 'retention-audit-annotations.json'
  const RETENTION_AUDIT_SHARE_LINKS_FILE = 'retention-audit-share-links.json'
  interface RetentionAuditAnnotation { id: string; eventId: string; note: string; actor: string; actorTokenId: string | null; createdAt: string; updatedAt: string; updatedBy: string; updatedByTokenId: string | null }
  async function readRetentionAuditAnnotations(): Promise<{ version: number; annotations: RetentionAuditAnnotation[] }> {
    try {
      const raw = JSON.parse(await readFile(join(stores.config.home, RETENTION_AUDIT_ANNOTATIONS_FILE), 'utf8')) as Record<string, unknown>
      const annotations = Array.isArray(raw.annotations) ? raw.annotations.filter((entry): entry is RetentionAuditAnnotation => Boolean(entry) && typeof entry === 'object' && typeof (entry as Record<string, unknown>).id === 'string' && typeof (entry as Record<string, unknown>).eventId === 'string' && typeof (entry as Record<string, unknown>).note === 'string') : []
      return { version: 1, annotations }
    } catch { return { version: 1, annotations: [] } }
  }
  async function writeRetentionAuditAnnotations(data: { version: number; annotations: RetentionAuditAnnotation[] }): Promise<void> {
    await writeFileAtomic(join(stores.config.home, RETENTION_AUDIT_ANNOTATIONS_FILE), `${JSON.stringify({ version: 1, annotations: data.annotations.slice(-500) }, null, 2)}\n`, { mode: 0o600 })
  }
  interface RetentionAuditShareLink { token: string; viewId: string; user: string; userTokenId: string | null; createdAt: string; expiresAt: string; revoked: boolean }
  async function readRetentionAuditShareLinks(): Promise<{ version: number; links: RetentionAuditShareLink[] }> {
    try {
      const raw = JSON.parse(await readFile(join(stores.config.home, RETENTION_AUDIT_SHARE_LINKS_FILE), 'utf8')) as Record<string, unknown>
      const links = Array.isArray(raw.links) ? raw.links.filter((entry): entry is RetentionAuditShareLink => Boolean(entry) && typeof entry === 'object' && typeof (entry as Record<string, unknown>).token === 'string') : []
      return { version: 1, links }
    } catch { return { version: 1, links: [] } }
  }
  async function writeRetentionAuditShareLinks(data: { version: number; links: RetentionAuditShareLink[] }): Promise<void> {
    await writeFileAtomic(join(stores.config.home, RETENTION_AUDIT_SHARE_LINKS_FILE), `${JSON.stringify({ version: 1, links: data.links.slice(-500) }, null, 2)}\n`, { mode: 0o600 })
  }
  function retentionAuditShareSecret(): Buffer {
    return createHash('sha256').update(`mcp-aio-retention-audit-share:${stores.config.uiToken ?? 'local'}:${stores.config.home}`).digest()
  }
  function retentionAuditShareToken(payload: Record<string, unknown>): string {
    const body = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url')
    const sig = createHmac('sha256', retentionAuditShareSecret()).update(body).digest('base64url')
    return `${body}.${sig}`
  }
  function verifyRetentionAuditShareToken(token: string): { ok: true; payload: Record<string, unknown> } | { ok: false; code: string } {
    const parts = token.split('.')
    if (parts.length !== 2 || !parts[0] || !parts[1]) return { ok: false, code: 'INVALID_RETENTION_AUDIT_SHARE_TOKEN' }
    const expected = createHmac('sha256', retentionAuditShareSecret()).update(parts[0]).digest('base64url')
    const left = Buffer.from(parts[1], 'utf8'); const right = Buffer.from(expected, 'utf8')
    if (left.length !== right.length || !timingSafeEqual(left, right)) return { ok: false, code: 'INVALID_RETENTION_AUDIT_SHARE_TOKEN' }
    try {
      const payload = JSON.parse(Buffer.from(parts[0], 'base64url').toString('utf8')) as Record<string, unknown>
      if (!payload || typeof payload !== 'object' || typeof payload.viewId !== 'string' || typeof payload.exp !== 'number') return { ok: false, code: 'INVALID_RETENTION_AUDIT_SHARE_TOKEN' }
      return { ok: true, payload }
    } catch { return { ok: false, code: 'INVALID_RETENTION_AUDIT_SHARE_TOKEN' } }
  }
  function retentionAuditAnomaliesFromEvents(events: Array<{ ts: string; data: Record<string, unknown> }>, options: { fromMs: number; toMs: number; actorFilter?: string | null; windowHours?: number; minCount?: number }): Record<string, unknown> {
    const windowHours = Math.max(1, Math.min(168, Math.trunc(options.windowHours ?? 24)))
    const bucketMs = 3_600_000
    const endBucket = Math.floor(options.toMs / bucketMs) * bucketMs
    const startBucket = endBucket - (windowHours - 1) * bucketMs
    const buckets = new Map<string, Map<number, number>>()
    for (const event of events) {
      const ts = Date.parse(event.ts)
      if (!Number.isFinite(ts) || ts < options.fromMs || ts > options.toMs) continue
      const actor = typeof event.data.actor === 'string' && event.data.actor.trim() ? event.data.actor.trim() : 'operator'
      if (options.actorFilter && actor !== options.actorFilter) continue
      const bucket = Math.floor(ts / bucketMs) * bucketMs
      if (bucket < startBucket || bucket > endBucket) continue
      let series = buckets.get(actor)
      if (!series) { series = new Map(); buckets.set(actor, series) }
      series.set(bucket, (series.get(bucket) ?? 0) + 1)
    }
    const minCount = Math.max(1, Math.trunc(options.minCount ?? 3))
    const actors: Array<Record<string, unknown>> = []
    const anomalies: Array<Record<string, unknown>> = []
    for (const [actor, series] of buckets) {
      const counts: number[] = []
      let total = 0
      for (let bucket = startBucket; bucket <= endBucket; bucket += bucketMs) {
        const count = series.get(bucket) ?? 0
        counts.push(count); total += count
      }
      const mean = counts.length > 0 ? total / counts.length : 0
      const variance = counts.length > 0 ? counts.reduce((sum, value) => sum + (value - mean) ** 2, 0) / counts.length : 0
      const std = Math.sqrt(variance)
      const latestCount = counts[counts.length - 1] ?? 0
      const baselineCounts = counts.slice(0, -1)
      const baselineMean = baselineCounts.length > 0 ? baselineCounts.reduce((sum, value) => sum + value, 0) / baselineCounts.length : 0
      const baselineStd = baselineCounts.length > 0 ? Math.sqrt(baselineCounts.reduce((sum, value) => sum + (value - baselineMean) ** 2, 0) / baselineCounts.length) : 0
      const zScore = baselineStd > 0 ? (latestCount - baselineMean) / baselineStd : latestCount > baselineMean ? latestCount : 0
      const isAnomaly = latestCount >= minCount && latestCount > baselineMean * 2 + 1 && (zScore >= 2 || baselineStd === 0)
      const row = { actor, total, mean: Math.round(mean * 100) / 100, std: Math.round(std * 100) / 100, baselineMean: Math.round(baselineMean * 100) / 100, baselineStd: Math.round(baselineStd * 100) / 100, latestCount, latestBucketAt: new Date(endBucket).toISOString(), bucketHours: 1, windowHours, zScore: Math.round(zScore * 100) / 100, anomaly: isAnomaly, direction: latestCount > baselineMean ? 'spike' : latestCount < baselineMean ? 'drop' : 'flat' }
      actors.push(row)
      if (isAnomaly) anomalies.push(row)
    }
    actors.sort((a, b) => Number(b.latestCount) - Number(a.latestCount) || String(a.actor).localeCompare(String(b.actor)))
    anomalies.sort((a, b) => Number(b.zScore) - Number(a.zScore) || String(a.actor).localeCompare(String(b.actor)))
    return { ok: true, bucket: 'hour', windowHours, from: new Date(startBucket).toISOString(), to: new Date(endBucket + bucketMs - 1).toISOString(), actorCount: actors.length, actors, anomalies, count: anomalies.length }
  }
  await (await import('./src/server/routes/r569-routes-17333.js')).register(app, { __lazy_1, app, buildEffectsExport, buildFeedbackReadModel, buildFeedbackSummary, buildOsirisFeedbackReadModel, buildOsirisTaskLoop, buildRecommendationEffectivenessTimeline, buildSlaDigest, buildToolObservabilityCsv, collectObservabilityRows, collectRecommendationsForExport, currentTaskSurfacePin, describeError, emitTaskOtel, findRecommendationById, join, listTasksWithTrends, loadSlaMetricsExport, ownerAccessFor, parseAfterMinutes, parseRetentionTimeValue, queueSummaryRows, randomBytes, randomUUID, readEffectivenessAlertHistory, readOsirisStallHistory, readOsirisStallHistoryMeta, readRetentionAuditAnnotations, readRetentionAuditShareLinks, readRetentionAuditViews, readRetentionStatus, readSlaDigestHistory, readSlaMetricsChainState, readTextFile, renderRecommendationEffectivenessCsv, renderRecommendationEffectivenessMarkdown, renderSlaDigestMarkdown, requireOperatorRole, requireScope, retentionAuditAnomaliesFromEvents, retentionAuditShareToken, retentionAuditViewPayload, retentionPolicyPreview, sendRedactedJson, slaDelivery, slaMetricsExportsDir, stores, taskAgeMinutes, taskQueueSla, taskRegressionRows, taskRegressionSummary, taskSummaryRows, taskTrendRows, taskVerifiedRows, verifyRetentionAuditShareToken, withTaskAge, writeRetentionAuditAnnotations, writeRetentionAuditShareLinks, writeRetentionAuditViews })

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
      const scopedSnapshots: Array<Record<string, unknown>> = []
      if (row.budget) {
        const pushScoped = async (
          scopeType: 'group' | 'model' | 'tool',
          name: string,
          parent?: typeof row.budget,
        ): Promise<void> => {
          const scopedConfig = resolveTokenBudgetConfig(row.budget!, scopeType, name, parent ?? row.budget)
          if (!scopedConfig) return
          const scope = { key: `${scopeType}:${name}`, type: scopeType, name }
          const scopedHistory = await stores.tokenBudgets.readHistory(row.record.id, scope).catch(() => [])
          try {
            const inspected = await stores.tokenBudgets.inspect(row.record.id, scopedConfig, Date.now(), scope)
            scopedSnapshots.push({
              scopeType,
              scopeName: name,
              scopeKey: scope.key,
              enabled: true,
              config: scopedConfig,
              snapshot: inspected.snapshot,
              samples: await stores.tokenBudgets.readSamples(row.record.id, scope).catch(() => []),
              history: scopedHistory,
              historyForecast: computeBudgetHistoryForecast(scopedHistory, {
                limitCalls: scopedConfig.limitCalls ?? null,
                limitTokens: scopedConfig.limitTokens,
                limitUsd: scopedConfig.limitUsd,
                warningPct: scopedConfig.forecastThresholdPct ?? 80,
                windowEnd: inspected.snapshot.windowEnd,
              }),
            })
          } catch {
            scopedSnapshots.push({
              scopeType,
              scopeName: name,
              scopeKey: scope.key,
              enabled: true,
              config: scopedConfig,
              snapshot: null,
              samples: await stores.tokenBudgets.readSamples(row.record.id, scope).catch(() => []),
              history: scopedHistory,
              historyForecast: computeBudgetHistoryForecast(scopedHistory, {
                limitCalls: scopedConfig.limitCalls ?? null,
                limitTokens: scopedConfig.limitTokens,
                limitUsd: scopedConfig.limitUsd,
                warningPct: scopedConfig.forecastThresholdPct ?? 80,
                windowEnd: null,
              }),
            })
          }
        }
        for (const name of Object.keys(row.budget.groupLimits ?? {})) {
          await pushScoped('group', name)
        }
        for (const name of Object.keys(row.budget.modelLimits ?? {})) {
          await pushScoped('model', name)
        }
        for (const name of Object.keys(row.budget.toolLimits ?? {})) {
          const groupName = TOOL_GROUPS.find((entry) => entry.tools.includes(name))?.group
          const groupConfig = groupName ? resolveTokenBudgetConfig(row.budget, 'group', groupName) : null
          await pushScoped('tool', name, groupConfig ?? row.budget)
        }
      }
      const baseHistory = await stores.tokenBudgets.readHistory(row.record.id).catch(() => [])
      out.push({
        tokenId: row.record.id,
        label: row.record.label,
        role: row.record.role,
        active: row.record.active,
        configured: row.budget !== null,
        budget: row.budget,
        snapshot,
        scopedSnapshots,
        samples: await stores.tokenBudgets.readSamples(row.record.id).catch(() => []),
        history: baseHistory,
        historyForecast: row.budget
          ? computeBudgetHistoryForecast(baseHistory, {
              limitCalls: row.budget.limitCalls ?? null,
              limitTokens: row.budget.limitTokens,
              limitUsd: row.budget.limitUsd,
              warningPct: row.budget.forecastThresholdPct ?? 80,
              windowEnd: snapshot?.windowEnd ?? null,
            })
          : null,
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
  await (await import('./src/server/routes/r569-routes-18414.js')).register(app, { TOOL_GROUPS, app, buildTokenBudgetRows, buildUsageBudget, computeBudgetHistoryForecast, describeError, hasScope, ownerAccessFor, reconcileGateExpiry, renderPrometheusMetrics, requireAdminScope, requireScope, resolveTokenBudgetConfig, sendRedactedJson, shortTokenLabel, stores, summarizeBudgetRange, tokenBudgetFromConfig, tokenBudgetWindow, tokenBudgetsPayload })

  const applyTokenBudget = async (req: Request, res: Response, tokenId: string): Promise<void> => {
    try {
      const body = req.body
      const raw =
        body && typeof body === 'object' && !Array.isArray(body) && 'budget' in (body as Record<string, unknown>)
          ? (body as Record<string, unknown>).budget
          : body
      const beforeBudget = await stores.tokens.getBudget(tokenId).catch(() => null)
      const updated = await stores.tokens.setBudget(tokenId, raw)
      if (updated === null) {
        sendRedactedJson(res, 404, { ok: false, error: 'Nie znaleziono tokenu.' })
        return
      }
      if (!updated.ok) {
        sendRedactedJson(res, 400, { ok: false, error: updated.error })
        return
      }
      await recordConfigAudit(req, {
        category: 'limit',
        action: updated.budget === null ? 'delete' : beforeBudget ? 'update' : 'create',
        target: tokenId,
        before: beforeBudget,
        after: updated.budget,
      })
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

  await (await import('./src/server/routes/r569-routes-19084.js')).register(app, { TOOL_GROUPS, app, applyTokenBudget, describeError, isProbeLang, localDiscoveryBaseUrl, markFeedbackEntryForRead, parseFeedbackQuery, probeDiscovery, recordConfigAudit, requireAdminScope, requireOperatorRole, requireScope, sendRedactedJson, stores, withInMemoryMcpClient, z })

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

  await (await import('./src/server/routes/r569-routes-19271.js')).register(app, { ALL_AUTO_MILESTONES, ReflectionTargetChanged, __lazy_5, app, artifactAccessFor, auditCsv, buildAudit, createHash, describeError, eventNameResolver, hub, localizeSeed, ownerAccessFor, parseAuditQuery, recordConfigAudit, redactText, requireOperatorRole, requireScope, resolveServerLang, sendRedactedJson, st, stores, webhooksEnabled, z })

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
  await (await import('./src/server/routes/r569-routes-19898.js')).register(app, { INSTINCT_ACTION_MAX, INSTINCT_ID_PATTERN, INSTINCT_PROJECT_PATTERN, INSTINCT_SOURCES, INSTINCT_TRIGGER_MAX, app, describeError, instinctOptIn, instinctOwner, instinctProjectSchema, requireOperatorRole, requireScope, sendRedactedJson, stores, z })

  // --- Team Memory Governance (E3) ---
  const teamMemoryGovernanceStore = stores.teamMemoryGovernanceStore

  await (await import('./src/server/routes/r569-routes-20031.js')).register(app, { TASK_STATUSES, TaskConflictError, __lazy_5, app, filterVisibleMemoryRecords, hub, isValidTeamMemoryRole, localizeSeed, requireOperatorRole, requireScope, resolveServerLang, sendRedactedJson, stores, teamMemoryGovernanceStore, z })

  // --- Verifiable Goals & Execution Plans ---
  const goalVerifyDeps = {
    config: stores.config,
    memory: stores.memory,
    skills: stores.skills,
    tasks: stores.tasks,
    evals: stores.evals,
  }

  await (await import('./src/server/routes/r569-routes-20387.js')).register(app, { MCP_CLIENT_PROFILES, MCP_PROFILE_IDS, PathError, SCOPES, __lazy568_12, __lazy568b_1, __lazy_4, app, basename, describeError, getOAuthService, goalVerifyDeps, hub, localizeSeed, readTextFile, recordConfigAudit, requestBaseUrl, requireOperatorRole, requireScope, resolveInsideReal, resolveServerLang, sendRedactedJson, skillSync, stores, walk, workspaceProbe, z })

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

  await (await import('./src/server/routes/r569-routes-21165.js')).register(app, { MCP_CLIENT_PROFILES, MCP_PROFILE_IDS, SWARM_MODES, TOOL_GROUPS, __lazy568_3, __lazy568_4, __lazy568_5, __lazy568_6, __lazy568_7, __lazy568_8, agentEvent, agentLimitState, agentSources, app, bridgeServersForOperator, collectAgentActivity, collectFleetReport, describeError, discoverComposeFiles, engineInfo, getDemoGit, getOAuthService, hub, listHostContainers, mintAgentToken, neutralizeDiscoveryValue, newSessionId, notifyToolsListChanged, requireAdminScope, requireAgentConsent, requireOperatorRole, requireScope, sendRedactedJson, sequentialCommand, stores, z })

  const bridgePolicyStore = stores.bridgePolicyStore
  const outputGuardrailStore = stores.outputGuardrailStore

  await (await import('./src/server/routes/r569-routes-22240.js')).register(app, { app, bridgePolicyStore, describeError, hub, newSessionId, notifyToolsListChanged, outputGuardrailStore, requireAdminScope, requireOperatorRole, requireScope, sendRedactedJson, stores, z })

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

  await (await import('./src/server/routes/r569-routes-22548.js')).register(app, { UPSTREAM_LIMIT, UpstreamError, app, measureFederationContextCost, publicUpstreamRecord, readyUsage, recordUpstreamAudit, requireOperatorRole, requireScope, sendRedactedJson, sendUpstreamError, stores, getAuditDegraded: () => auditDegraded })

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
  await (await import('./src/server/routes/r569-routes-22889.js')).register(app, { app, describeError, hub, requireAdminScope, requireOperatorRole, requireScope, runCronJobNow, sendRedactedJson, stores, z })

  const toolHookStore = new ToolHookStore(stores.config.home)

  await (await import('./src/server/routes/r569-routes-23002.js')).register(app, { InMemoryTransport, OutcomeStore, __lazy568_0, __lazy568_14, app, buildAgentExecutiveSummary, buildMcpServerInstance, createMcpClient, demoMode, describeError, dojoReplayStore, dojoSchedulerService, executeAutomationTarget, hasSeedRows, hub, latencyMonitor, loadTimelineDebugger, localizeSeed, memoryFusionStore, newSessionId, observeDashboardRead, recordConfigAudit, renderPromptTemplate, requireAdminScope, requireOperatorRole, requireScope, resolveServerLang, resourceGovernor, runner, sendRedactedJson, st, startWorkflowAgentRun, stores, stripSeedEntries, toolHookStore, tracePromptOptimizer, trainingSessions, z })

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

  await (await import('./src/server/routes/r569-routes-28446.js')).register(app, { app, describeError, pluginScaffoldRequestSchema, requireOperatorRole, requireScope, sendRedactedJson, stores })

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

  await (await import('./src/server/routes/r569-routes-28513.js')).register(app, { __lazy568_2, app, basename, describeError, dirname, externalMcpSessions, hub, mapTrainingCheckpointsForAuditReport, probeHostCli, readTextFile, recordConfigAudit, requireAdminScope, requireAnyScope, requireOperatorRole, requireScope, resolveInsideReal, sendRedactedJson, stores, walk, z })

  const hostCliLedger = new HostCliOpLedger(stores.config.home)

  await (await import('./src/server/routes/r569-routes-29545.js')).register(app, { HostCliOpError, app, autoUpdate, autoUpdateConfig, describeError, hostCliLedger, previewCronSchedule, probeHostCli, requireOperatorRole, requireScope, sendRedactedJson, stores, z })

  const valueReportOutcomes = new OutcomeStore(stores.config.outcomesFile)

  await (await import('./src/server/routes/r569-routes-29728.js')).register(app, { app, requireAdminScope, requireScope, sendRedactedJson, stores, valueReportOutcomes })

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

  await (await import('./src/server/routes/r569-routes-29807.js')).register(app, { MCP_PROFILE_IDS, app, describeError, loadContractTools, requestBaseUrl, requireAdminScope, requireAnyScope, requireOperatorRole, requireScope, sendRedactedJson, stores, z })

  const tokenLoopGuard = stores.tokenLoopGuard

  await (await import('./src/server/routes/r569-routes-29932.js')).register(app, { analyzeTraceAnomalies, app, bridgePolicyStore, describeError, inspectToolOutput, outputGuardrailStore, recordConfigAudit, requireAdminScope, requireOperatorRole, requireScope, sendRedactedJson, skillProvenanceStore, stores, teamMemoryGovernanceStore, tokenLoopGuard, toolHookStore, z })

  // --- Multi-Machine Fleet Coordinator (E1) ---
  const fleetCoordinatorStore = createLazyServiceProxy<FleetCoordinatorStore>('fleetCoordinatorStore', async () => {
    const mod = await import('./agent-env-mcp-server/src/lib/fleet-coordinator.js')
    return new mod.FleetCoordinatorStore(stores.config.home)
  })

  await (await import('./src/server/routes/r569-routes-30358.js')).register(app, { app, describeError, fleetCoordinatorStore, requireAdminScope, requireOperatorRole, requireScope, sendRedactedJson, z })

  // --- Reproducible Model Benchmark Leaderboard (E5) ---
  let modelBenchmarkModulePromise: Promise<typeof import('./agent-env-mcp-server/src/lib/model-benchmark.js')> | null = null
  const loadModelBenchmarkModule = (): Promise<typeof import('./agent-env-mcp-server/src/lib/model-benchmark.js')> =>
    (modelBenchmarkModulePromise ??= import('./agent-env-mcp-server/src/lib/model-benchmark.js'))
  const modelBenchmarkStore = createLazyServiceProxy<ModelBenchmarkStore>('modelBenchmarkStore', async () => {
    const mod = await loadModelBenchmarkModule()
    return new mod.ModelBenchmarkStore(stores.config.home)
  })

  await (await import('./src/server/routes/r569-routes-30468.js')).register(app, { app, describeError, loadModelBenchmarkModule, modelBenchmarkStore, requireAnyScope, requireOperatorRole, requireScope, sendRedactedJson, z })

  const evalReceiptStore = new EvalReceiptStore(stores.config.home)

  await (await import('./src/server/routes/r569-routes-30520.js')).register(app, { app, describeError, evalReceiptStore, hasScope, issueEvalReceipt, requireAnyScope, requireOperatorRole, requireScope, sendRedactedJson, stores, verifyEvalReceipt, z })

  const resumableRunStore = createLazyServiceProxy<ResumableRunStore>('resumableRunStore', async () => {
    const mod = await import('./agent-env-mcp-server/src/lib/resumable-run.js')
    return new mod.ResumableRunStore(stores.config.home)
  })

  await (await import('./src/server/routes/r569-routes-30765.js')).register(app, { app, describeError, requireScope, resumableRunStore, sendRedactedJson, z })

  if (extendedBrowserEnabled() || extendedVerifyEnabled() || extendedWorkflowsEnabled() || extendedReportsEnabled()) {
    const { registerConsolidatedRoutes } = await import('./src/server/route-helpers-r566.js')
    await registerConsolidatedRoutes(app, { stores, requireScope, requireOperatorRole, sendRedactedJson })
  }

  app.get('/api/observability/tool-group-latency-limits', requireScope('traces:read'), async (_req, res) => {
    try {
      const windowFile = [
        join(process.cwd(), 'scripts', 'tool-group-latency-window.json'),
        fileURLToPath(new URL('./scripts/tool-group-latency-window.json', import.meta.url)),
        fileURLToPath(new URL('./tool-group-latency-window.json', import.meta.url)),
      ].find((candidate) => existsSync(candidate))
      if (!windowFile) throw new Error('tool-group-latency-window.json is missing')
      const raw = JSON.parse(readFileSync(windowFile, 'utf8')) as { source?: string; observations?: Array<{ run?: string | number; createdAt?: string; values?: Record<string, number> }> }
      const observations = Array.isArray(raw.observations) ? raw.observations : []
      const ordered = [...observations].reverse()
      const metrics = ['evaluationP95Ms', 'deployP95Ms', 'medianGroupP95Ms', 'sourcesP95Ms', 'auditP95Ms', 'environmentP95Ms', 'evalCompareP95Ms', 'deployStatusP95Ms'] as const
      const limits: Record<string, number> = {}
      const trend: Record<string, { points: Array<{ run: string | number; observedMs: number; limitMs: number }>; firstLimitMs: number; lastLimitMs: number; deltaMs: number; deltaPct: number | null; direction: 'up' | 'down' | 'flat' }> = {}
      for (const metric of metrics) {
        const values = ordered
          .map((row) => ({ run: row.run ?? 'history', observed: row.values?.[metric] }))
          .filter((row): row is { run: string | number; observed: number } => typeof row.observed === 'number' && Number.isFinite(row.observed))
        if (values.length === 0) continue
        const worst = Math.max(...values.map((row) => row.observed))
        limits[metric] = Math.max(25, Math.ceil((worst * 1.5) / 5) * 5)
        const points = values.map((row) => ({ run: row.run, observedMs: row.observed, limitMs: Math.max(25, Math.ceil((row.observed * 1.5) / 5) * 5) }))
        const firstLimitMs = points[0]!.limitMs
        const lastLimitMs = points[points.length - 1]!.limitMs
        const deltaMs = lastLimitMs - firstLimitMs
        trend[metric] = { points, firstLimitMs, lastLimitMs, deltaMs, deltaPct: firstLimitMs > 0 ? Math.round((deltaMs / firstLimitMs) * 10000) / 100 : null, direction: deltaMs > 0 ? 'up' : deltaMs < 0 ? 'down' : 'flat' }
      }
      sendRedactedJson(res, 200, {
        schemaVersion: 1,
        source: raw.source ?? 'tool-group-latency-window.json',
        windowSize: ordered.length,
        observations: ordered.length,
        formula: 'ceil5(max(observed) * 1.5); min 25 ms',
        limits,
        trend,
      })
    } catch (error) {
      sendRedactedJson(res, 500, { error: describeError(error) })
    }
  })

  await (await import('./src/server/routes/r569-routes-30848.js')).register(app, { AGENT_FEEDBACK_LINK, app, localizeServerText, resolveServerLang })

  const stopBackground = async () => {
    await autoUpdate.stop()
    skillSync.stop()
    if (slaWatchTimer) clearInterval(slaWatchTimer)
    slaWatchTimer = null
    if (retentionRuntime.retentionPruneTimer) clearInterval(retentionRuntime.retentionPruneTimer)
    retentionRuntime.retentionPruneTimer = null
    retentionRuntime.retentionPruneNextRunAt = null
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
  await (await import('./src/server/routes/r569-routes-30892.js')).register(app, { app, sendRedactedJson })

  // R539/R540: scheduled retention prune. Dry-run by default; every run writes
  // an audit event. R540 shares the run path with the manual "run now" action
  // and persists editable schedule configuration with an audit entry per change.
  const executeRetentionPruneRun = async (input: RetentionPruneRunInput): Promise<Record<string, unknown>> => {
    const config = getRetentionScheduleConfig()
    const startedMs = Date.now()
    const startedAt = new Date(startedMs).toISOString()
    const intervalMs = Math.max(RETENTION_SCHEDULE_MIN_INTERVAL_MS, config.intervalMs)
    if (input.trigger === 'schedule') {
      retentionRuntime.retentionPruneNextRunAt = new Date(startedMs + intervalMs).toISOString()
    }
    const previous = await readRetentionPruneScheduleState()
    const previousRuns = typeof previous.runs === 'number' && Number.isFinite(previous.runs) ? previous.runs : 0
    const dryRun = input.dryRunOverride !== undefined ? input.dryRunOverride : config.dryRun
    const orphanMaxAgeMs = config.orphanMaxAgeMs
    let state: Record<string, unknown>
    let eventId: string | null = null
    let outcome: 'ok' | 'warning' | 'error' = 'ok'
    try {
      const forcedError = input.simulateError === true || retentionForcedErrorEnv()
      if (forcedError) throw new Error('RETENTION_SCHEDULE_FORCED_ERROR')
      const payload = await performRetentionPrune({
        dryRun,
        actor: input.actor,
        actorTokenId: input.actorTokenId,
        nowMs: startedMs,
        trigger: input.trigger,
        orphanMaxAgeMs,
      })
      const actions = (payload.actions ?? {}) as Record<string, Record<string, unknown>>
      const errorStates = Object.entries(actions).filter(([, action]) => typeof action.error === 'string').map(([name]) => name)
      const changedStates = Object.entries(actions).filter(([, action]) => action.changed === true).map(([name]) => name)
      const audit = (payload.audit ?? {}) as { eventId?: string | null }
      const finishedAt = new Date().toISOString()
      eventId = typeof audit.eventId === 'string' ? audit.eventId : null
      outcome = errorStates.length > 0 ? 'warning' : 'ok'
      state = {
        version: 1,
        enabled: config.enabled,
        intervalMs,
        dryRun,
        orphanMaxAgeMs,
        runs: previousRuns + 1,
        lastRunAt: startedAt,
        lastFinishedAt: finishedAt,
        lastStatus: outcome,
        lastTrigger: input.trigger,
        lastManual: input.manual === true,
        lastEventId: eventId,
        lastError: errorStates.length > 0 ? `errors: ${errorStates.join(',')}` : null,
        lastSummary: {
          changedStates,
          errorStates,
          archiveIntegrityFailure: payload.archiveIntegrityFailure ?? null,
          actions: Object.fromEntries(Object.entries(actions).map(([name, action]) => [name, {
            changed: action.changed === true,
            error: typeof action.error === 'string' ? action.error : null,
            ...(Array.isArray(action.errorCodes) ? { errorCodes: action.errorCodes } : {}),
          }])),
        },
        nextRunAt: retentionRuntime.retentionPruneNextRunAt,
        startedAt: retentionRuntime.retentionScheduleStartedAt ? new Date(retentionRuntime.retentionScheduleStartedAt).toISOString() : startedAt,
      }
    } catch (error) {
      const message = describeError(error)
      outcome = 'error'
      try {
        const event = await stores.events.record({
          name: 'observability.retention.pruned',
          ownerId: null,
          ts: startedAt,
          data: {
            actor: input.actor,
            actorTokenId: input.actorTokenId,
            dryRun,
            trigger: input.trigger,
            changedStates: 'none',
            errorStates: 'schedule',
            errorMessage: message,
          },
        })
        eventId = typeof event.id === 'string' ? event.id : null
      } catch { /* audit failure must not stop the scheduler */ }
      state = {
        version: 1,
        enabled: config.enabled,
        intervalMs,
        dryRun,
        orphanMaxAgeMs,
        runs: previousRuns + 1,
        lastRunAt: startedAt,
        lastFinishedAt: new Date().toISOString(),
        lastStatus: 'error',
        lastTrigger: input.trigger,
        lastManual: input.manual === true,
        lastEventId: eventId,
        lastError: message,
        lastSummary: null,
        nextRunAt: retentionRuntime.retentionPruneNextRunAt,
        startedAt: retentionRuntime.retentionScheduleStartedAt ? new Date(retentionRuntime.retentionScheduleStartedAt).toISOString() : startedAt,
      }
    }
    try {
      await writeFileAtomic(join(stores.config.home, RETENTION_PRUNE_SCHEDULE_FILE), `${JSON.stringify(state, null, 2)}\n`, { mode: 0o600 })
    } catch (error) {
      logSafeError('[retention-schedule] failed to persist schedule state', error)
    }
    let alarmSync: Record<string, unknown> | null = null
    try {
      alarmSync = await syncRetentionScheduleAlarm(Date.now())
    } catch (error) {
      logSafeError('[retention-schedule] failed to notify schedule alarm', error)
    }
    return {
      ok: outcome !== 'error',
      forcedError: input.simulateError === true || retentionForcedErrorEnv(),
      alarm: alarmSync,
      at: startedAt,
      actor: input.actor,
      dryRun,
      trigger: input.trigger,
      manual: input.manual === true,
      status: outcome,
      eventId,
      event: 'observability.retention.pruned',
      changedStates: state.lastSummary ? ((state.lastSummary as Record<string, unknown>).changedStates ?? []) : [],
      errorStates: state.lastSummary ? ((state.lastSummary as Record<string, unknown>).errorStates ?? []) : outcome === 'error' ? ['schedule'] : [],
      state,
    }
  }

  const runScheduledRetentionPrune = async (): Promise<void> => {
    const config = getRetentionScheduleConfig()
    if (!retentionScheduleWindowAllows(config, Date.now())) return
    await executeRetentionPruneRun({ actor: 'scheduler', actorTokenId: null, trigger: 'schedule' })
  }

  function parseRetentionScheduleSnapshot(raw: unknown): Record<string, unknown> | null {
    if (raw && typeof raw === 'object' && !Array.isArray(raw)) return raw as Record<string, unknown>
    if (typeof raw !== 'string' || !raw.trim()) return null
    try {
      const parsed = JSON.parse(raw) as unknown
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed as Record<string, unknown> : null
    } catch {
      return null
    }
  }

  const RETENTION_SCHEDULE_SNAPSHOTS_FILE = 'retention-prune-schedule-snapshots.json'
  async function readRetentionScheduleSnapshots(): Promise<Record<string, { before: Record<string, unknown>; after: Record<string, unknown>; at?: string; comment?: string }>> {
    try {
      const parsed = JSON.parse(await readFile(join(stores.config.home, RETENTION_SCHEDULE_SNAPSHOTS_FILE), 'utf8')) as Record<string, unknown>
      const snapshots = parsed.snapshots && typeof parsed.snapshots === 'object' && !Array.isArray(parsed.snapshots) ? parsed.snapshots as Record<string, unknown> : {}
      const out: Record<string, { before: Record<string, unknown>; after: Record<string, unknown>; at?: string; comment?: string }> = {}
      for (const [id, value] of Object.entries(snapshots).slice(-100)) {
        if (!value || typeof value !== 'object' || Array.isArray(value)) continue
        const record = value as Record<string, unknown>
        const before = parseRetentionScheduleSnapshot(record.before)
        const after = parseRetentionScheduleSnapshot(record.after)
        if (before && after) out[id] = { before, after, at: typeof record.at === 'string' ? record.at : undefined, ...(typeof record.comment === 'string' ? { comment: record.comment } : {}) }
      }
      return out
    } catch { return {} }
  }
  async function saveRetentionScheduleSnapshot(id: string | null, before: Record<string, unknown>, after: Record<string, unknown>, at: string, comment?: string): Promise<void> {
    if (!id) return
    try {
      const existing = await readRetentionScheduleSnapshots()
      existing[id] = { before, after, at, ...(comment !== undefined && comment.trim() ? { comment: comment.trim() } : {}) }
      const entries = Object.entries(existing).slice(-100)
      await writeFileAtomic(join(stores.config.home, RETENTION_SCHEDULE_SNAPSHOTS_FILE), `${JSON.stringify({ version: 1, snapshots: Object.fromEntries(entries) }, null, 2)}\n`, { mode: 0o600 })
    } catch { /* history snapshots are best-effort */ }
  }

  async function readRetentionScheduleHistory(limit = 20): Promise<Array<Record<string, unknown>>> {
    try {
      const names = ['observability.retention.schedule.updated', 'observability.retention.schedule.restored', 'observability.retention.schedule.bulk_approved'] as const
      const pages = await Promise.all(names.map((name) => stores.events.list({
        access: { operator: true },
        name,
        since: '1970-01-01T00:00:00.000Z',
        limit: Math.min(100, Math.max(limit, 20)),
      }).catch(() => ({ events: [] as Array<{ id: string; seq?: number; ts: string; name: string; data: Record<string, unknown>; description?: string }> }))))
      const merged = pages.flatMap((page) => page.events)
        .sort((a, b) => (Date.parse(b.ts) - Date.parse(a.ts)) || ((Number(b.seq ?? 0)) - (Number(a.seq ?? 0))))
        .slice(0, limit)
      const sidecar = await readRetentionScheduleSnapshots()
      return merged.map((event) => {
        const data = event.data
        const saved = sidecar[event.id]
        const before = saved?.before ?? parseRetentionScheduleSnapshot(data.before)
        const after = saved?.after ?? parseRetentionScheduleSnapshot(data.after)
        return {
          eventId: event.id,
          name: event.name,
          ts: event.ts,
          actor: typeof data.actor === 'string' ? data.actor : 'operator',
          actorTokenId: typeof data.actorTokenId === 'string' ? data.actorTokenId : null,
          changed: typeof data.changed === 'string' && data.changed !== 'none' ? data.changed.split(',') : [],
          trigger: typeof data.trigger === 'string' ? data.trigger : 'operator',
          before,
          after,
          beforeJson: typeof data.before === 'string' ? data.before : before ? JSON.stringify(before) : null,
          afterJson: typeof data.after === 'string' ? data.after : after ? JSON.stringify(after) : null,
          comment: saved?.comment ?? (typeof data.comment === 'string' ? data.comment : null),
          restorable: before !== null,
          restoredFromEventId: typeof data.sourceEventId === 'string' ? data.sourceEventId : null,
          description: event.description,
        }
      })
    } catch {
      return []
    }
  }

  async function readTaskArchiveResignState(): Promise<Record<string, unknown>> {
    try {
      const raw = await readTextFile(join(stores.config.home, TASK_ARCHIVE_RESIGN_STATE_FILE))
      if (raw) {
        const parsed = JSON.parse(raw) as unknown
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          const record = parsed as Record<string, unknown>
          return {
            ...record,
            status: typeof record.status === 'string' ? record.status : record.resigned === true ? 'resigned' : 'idle',
            resigned: record.resigned === true,
            skipped: typeof record.skipped === 'string' ? record.skipped : null,
          }
        }
      }
    } catch { /* state file missing or corrupt */ }
    return {
      version: 1,
      status: 'idle',
      resigned: false,
      skipped: null,
      lastAttemptAt: null,
      lastResignAt: null,
      previousKeyId: null,
      activeKeyId: null,
      manifestHashBefore: null,
      manifestHashAfter: null,
      backupFile: null,
      signedAt: null,
      lastEventId: null,
      lastError: null,
    }
  }

  async function performTaskArchiveResign(input: {
    actor: string
    actorTokenId: string | null
    trigger: 'operator' | 'schedule' | 'rotation'
    manual?: boolean
    force?: boolean
    rotationEventId?: string | null
  }): Promise<Record<string, unknown>> {
    const archiveDir = join(stores.config.home, 'observability-tasks-archive')
    const at = new Date().toISOString()
    const previousState = await readTaskArchiveResignState()
    const resign = await ((await __lazy_0()).resignTaskArchiveManifest)(archiveDir, input.force === true ? { force: true } : {})
    let eventId: string | null = null
    if (resign.resigned) {
      try {
        const event = await stores.events.record({
          name: 'observability.retention.archive.resigned',
          ownerId: null,
          ts: new Date().toISOString(),
          data: {
            actor: input.actor,
            actorTokenId: input.actorTokenId,
            trigger: input.trigger,
            manual: input.manual === true ? 'true' : 'false',
            previousKeyId: resign.previousKeyId ?? 'none',
            activeKeyId: resign.activeKeyId,
            manifestHashBefore: resign.manifestHashBefore ?? 'none',
            manifestHashAfter: resign.manifestHashAfter ?? 'none',
            backupFile: resign.backupFile ?? 'none',
            backupPath: resign.backupFile ?? 'none',
            keyId: resign.keyId ?? 'none',
            signedAt: resign.signedAt ?? 'none',
            rotationEventId: input.rotationEventId ?? 'none',
            integrity: 'ok',
          },
        })
        eventId = typeof event.id === 'string' ? event.id : null
      } catch { /* re-sign succeeds even if audit storage fails */ }
    }
    const state = {
      version: 1,
      status: resign.resigned ? 'resigned' : resign.skipped === 'no_manifest' ? 'idle' : 'skipped',
      resigned: resign.resigned,
      skipped: resign.skipped,
      lastAttemptAt: at,
      lastResignAt: resign.resigned ? at : (typeof previousState.lastResignAt === 'string' ? previousState.lastResignAt : null),
      previousKeyId: resign.previousKeyId,
      activeKeyId: resign.activeKeyId,
      manifestHashBefore: resign.manifestHashBefore,
      manifestHashAfter: resign.manifestHashAfter,
      backupFile: resign.backupFile,
      signedAt: resign.signedAt,
      keyId: resign.keyId,
      lastEventId: eventId ?? (typeof previousState.lastEventId === 'string' ? previousState.lastEventId : null),
      lastError: null,
    }
    try {
      await writeFileAtomic(join(stores.config.home, TASK_ARCHIVE_RESIGN_STATE_FILE), `${JSON.stringify(state, null, 2)}\n`, { mode: 0o600 })
    } catch (error) {
      logSafeError('[task-archive] failed to persist resign state', error)
    }
    return {
      ok: true,
      at,
      actor: input.actor,
      eventId,
      event: 'observability.retention.archive.resigned',
      rotated: false,
      ...resign,
      state,
    }
  }

  const startRetentionPruneSchedule = (): void => {
    if (retentionRuntime.retentionPruneTimer) {
      clearInterval(retentionRuntime.retentionPruneTimer)
      retentionRuntime.retentionPruneTimer = null
    }
    const config = getRetentionScheduleConfig()
    if (!config.enabled) {
      retentionRuntime.retentionPruneNextRunAt = null
      return
    }
    const intervalMs = Math.max(RETENTION_SCHEDULE_MIN_INTERVAL_MS, config.intervalMs)
    if (retentionRuntime.retentionScheduleStartedAt === null) retentionRuntime.retentionScheduleStartedAt = Date.now()
    retentionRuntime.retentionPruneNextRunAt = new Date(Date.now() + intervalMs).toISOString()
    retentionRuntime.retentionPruneTimer = setInterval(() => {
      void runScheduledRetentionPrune().catch((error: unknown) => logSafeError('[retention-schedule] failed', error))
    }, intervalMs)
    retentionRuntime.retentionPruneTimer.unref?.()
  }

  // R527: start automatic skill sync and the SLA watch once the server listens.
  const startBackgroundTasks = (): void => {
    skillSync.start()
    const runSlaWatch = (): void => {
      void evaluateTaskSlaWatch().catch((error: unknown) => logSafeError('[sla-watch] failed', error))
    }
    runSlaWatch()
    slaWatchTimer = setInterval(runSlaWatch, Math.max(10, stores.config.slaWatchIntervalMs))
    slaWatchTimer.unref?.()
    startRetentionPruneSchedule()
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
    autoUpdateConfig,
    stopBackground,
  }
}
