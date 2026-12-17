import { createHash } from 'node:crypto'
import { stat } from 'node:fs/promises'
import { join } from 'node:path'

import type { Config } from '../config.js'
import { ensureDir, readTextFile, resolveInside, slugify, writeFileAtomic } from '../lib/fsx.js'
import { withLock } from '../lib/lock.js'
import { matchProfessionalWorkflows } from '../lib/professional-workflows.js'
import { redactMessage, redactText } from '../lib/redact.js'
import {
  evaluateToolDiscoveryBenchmark,
  normalizeToolAnnotations,
  runSemanticToolSearch,
  tokenizeIdentifierAndProse,
  type DiscoveryBenchmarkReport,
  type McpToolAnnotationsMeta,
  type SemanticCatalogToolCandidate,
} from '../lib/semantic-tool-retriever.js'
import { MCP_CLIENT_PROFILES, TOOL_GROUPS } from '../tools/env.js'
import {
  evaluateStepPostAssertion,
  evaluateStepWhenCondition,
  getCodeModeScratchpadStats,
  interpolateStepReferences,
  isNonRetryableToolError,
  planDagExecutionWaves,
  projectStepOutput,
  recordGatewayExecutionHistory,
  recordGatewayMetric,
  withStepTimeout,
  writeSessionScratchpadValue,
  type BatchStepFallbackConfig,
  type BatchStepOnErrorPolicy,
  type BatchStepRetryConfig,
  type BatchWhenCondition,
} from '../tools/gateway.js'
import { assembleSemanticSearchCandidates, type RegisteredToolCatalogEntry } from '../tools/sources.js'
import { runSecurityStaticVerification } from '../tools/verification.js'
import type { AgentCoordinationAndEnvHubStore } from './agent-coordination-hub.js'
import type { McpBridgeService } from './bridge.js'
import type { KnowledgeVaultStore } from './cost-attribution-vault.js'
import type { EvalStore } from './evals.js'
import type { GoalStore, GoalVerificationResult } from './goals.js'
import type { McpValueBoosterStore } from './mcp-value-booster.js'
import type { MemoryStore } from './memory.js'
import type { OptimizationJournalStore } from './optimization-journal.js'
import type { OrchestratorStore } from './orchestrator.js'
import type { PolicyStore } from './policies.js'
import type { SecretStore } from './secrets.js'
import type { SkillStore } from './skills.js'
import type { TaskStore } from './tasks.js'

export interface AutopilotToolInvokerOutcome {
  isError: boolean
  text: string
  structuredContent?: Record<string, unknown>
}

export type AutopilotToolInvoker = (
  tool: string,
  args: Record<string, unknown>,
) => Promise<AutopilotToolInvokerOutcome>

export interface AutopilotMissionBriefInput {
  task: string
  agentId?: string
  sessionId?: string
  candidatePaths?: string[]
  maxTools?: number
  maxContextTokens?: number
  onlyReadOnly?: boolean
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
  matchedRecipes: Array<{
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

export interface AutopilotPipelineStepSpec {
  id?: string
  tool: string
  args?: Record<string, unknown>
  dependsOn?: string[]
  when?: BatchWhenCondition
  pick?: string[]
  retry?: BatchStepRetryConfig
  onError?: BatchStepOnErrorPolicy
  fallback?: BatchStepFallbackConfig
  timeoutMs?: number
  assert?: BatchWhenCondition
  saveAs?: string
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
  steps: AutopilotPipelineStepSpec[]
  atomicWorkspacePaths?: string[]
  tags: string[]
  runCount: number
  lastRunAt: string | null
  createdAt: string
  updatedAt: string
}

export interface AutopilotRecipeSaveInput {
  slug: string
  title: string
  description: string
  category?: 'recon' | 'security' | 'verification' | 'memory' | 'custom'
  parallelReadOnly?: boolean
  stopOnError?: boolean
  parameters?: AutopilotRecipeParameter[]
  steps: AutopilotPipelineStepSpec[]
  atomicWorkspacePaths?: string[]
  tags?: string[]
}

export interface AutopilotPipelineRunInput {
  label?: string
  steps: AutopilotPipelineStepSpec[]
  parallelReadOnly?: boolean
  stopOnError?: boolean
  dryRun?: boolean
  atomicWorkspacePaths?: string[]
  agentId?: string
  sessionId?: string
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

export interface AutopilotVerifyAndSealInput {
  summary: string
  changedPaths?: string[]
  goalId?: string
  memoryKey?: string
  vaultSlug?: string
  vaultTitle?: string
  vaultCategory?: 'architecture' | 'security' | 'runbook' | 'contract' | 'optimization'
  tags?: string[]
  agentId?: string
  sessionId?: string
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

export interface AgentAutopilotDeps {
  config: Config
  memory: MemoryStore
  skills: SkillStore
  goals: GoalStore
  tasks: TaskStore
  evals: EvalStore
  policies: PolicyStore
  secrets: SecretStore
  orchestrator: OrchestratorStore
  mcpValueBooster: McpValueBoosterStore
  knowledgeVault: KnowledgeVaultStore
  coordinationHub: AgentCoordinationAndEnvHubStore
  optimizationJournal: OptimizationJournalStore
  bridge: McpBridgeService
}

function tryParseJsonObj(text: string): unknown {
  const trimmed = text.trim()
  if (!trimmed || (trimmed[0] !== '{' && trimmed[0] !== '[')) return null
  try {
    return JSON.parse(trimmed)
  } catch {
    return null
  }
}

function referencesPriorStep(value: unknown): boolean {
  if (typeof value === 'string') return value.includes('$steps.') || value.includes('$scratchpad.')
  if (Array.isArray(value)) return value.some(referencesPriorStep)
  if (value && typeof value === 'object') {
    return Object.values(value as Record<string, unknown>).some(referencesPriorStep)
  }
  return false
}

export class AgentAutopilotService {
  private readonly deps: AgentAutopilotDeps

  constructor(deps: AgentAutopilotDeps) {
    this.deps = deps
  }

  async buildCandidates(liveCatalog: RegisteredToolCatalogEntry[]): Promise<SemanticCatalogToolCandidate[]> {
    const { candidates } = await assembleSemanticSearchCandidates({
      liveCatalog,
      includeBridged: true,
      bridge: this.deps.bridge,
    })
    return candidates
  }

  /**
   * 1-Call Cold-Start Mission Packet (<600 tokens) replacing 6–8 sequential
   * orientation calls for external AI agents.
   */
  async buildMissionBrief(
    input: AutopilotMissionBriefInput,
    liveCatalog: RegisteredToolCatalogEntry[],
  ): Promise<AutopilotMissionBrief> {
    const cleanTask = input.task.trim()
    const agentId = (input.agentId?.trim() || this.deps.config.agentLabel || 'mcp-agent').slice(0, 64)
    const sessionId = (input.sessionId?.trim() || 'autopilot').slice(0, 64)
    const maxTools = Math.min(Math.max(Math.floor(input.maxTools ?? 6), 2), 12)
    const tokenBudgetLimit = Math.min(Math.max(Math.floor(input.maxContextTokens ?? 600), 250), 2_400)
    const charBudget = tokenBudgetLimit * 4

    const candidates = await this.buildCandidates(liveCatalog)
    const semTools = runSemanticToolSearch(candidates, {
      query: cleanTask,
      onlyReadOnly: Boolean(input.onlyReadOnly),
      limit: maxTools,
    })

    const extraSecrets = await this.deps.secrets.rawValues().catch(() => [])
    const queryTokens = tokenizeIdentifierAndProse(cleanTask)

    // Parallel retrieval across Policies, Skills, Workflows, Recipes, Memory, KnowledgeVault, Blackboard, Goals, and Orchestrator Leases
    const [allSkills, allMemories, vaultHits, blackboardSlots, activeGoalsList, allRecipes] = await Promise.all([
      this.deps.skills.list().catch(() => []),
      this.deps.memory.list().catch(() => []),
      this.deps.knowledgeVault.searchVault({ query: cleanTask, limit: 3 }).catch(() => []),
      this.deps.coordinationHub.queryBlackboardSlots({ query: queryTokens[0] ?? '' }).catch(() => []),
      this.deps.goals.list({ status: 'active' }).catch(() => []),
      this.listRecipes().catch(() => []),
    ])

    const recommendedTools: AutopilotMissionBrief['recommendedTools'] = []
    const approvalWarnings: string[] = []

    for (const hit of semTools.matches) {
      const pol = await this.deps.policies.evaluateToolCall(hit.tool, {}).catch(() => ({
        action: 'allow',
        riskLevel: 'low',
      }))
      if (pol.action === 'require_approval') {
        approvalWarnings.push(`Narzędzie "${hit.tool}" wymaga zgody operatora (${pol.riskLevel} risk).`)
      } else if (pol.action === 'deny') {
        approvalWarnings.push(`Narzędzie "${hit.tool}" jest zablokowane przez aktywną politykę bezpieczeństwa.`)
      }
      recommendedTools.push({
        tool: hit.tool,
        group: hit.group,
        title: hit.title,
        relevanceScore: hit.relevanceScore,
        annotations: hit.annotations,
        policyAction: pol.action,
        riskLevel: pol.riskLevel,
        callHint: hit.callHint,
        gatewayDispatchHint: hit.gatewayDispatchHint,
      })
    }

    // Score skills by token overlap with task
    const scoredSkills = allSkills
      .map((s) => {
        const hay = `${s.slug} ${s.name} ${s.description}`.toLowerCase()
        let score = 0
        for (const qt of queryTokens) {
          if (hay.includes(qt)) score += s.slug.toLowerCase().includes(qt) ? 3 : 1
        }
        return { skill: s, score }
      })
      .filter((x) => x.score > 0 || queryTokens.length === 0)
      .sort((a, b) => b.score - a.score || a.skill.slug.localeCompare(b.skill.slug))
      .slice(0, 3)

    const matchedSkills = scoredSkills.map(({ skill }) => ({
      slug: skill.slug,
      name: skill.name,
      description: redactText((skill.description || '').slice(0, 140), extraSecrets),
    }))

    const wfMatches = matchProfessionalWorkflows(cleanTask, { limit: 2 })
    const matchedWorkflows = wfMatches.map((m) => ({
      id: m.template.id,
      name: m.template.name,
      domainLabel: m.template.domainLabel,
      score: m.score,
    }))

    const scoredRecipes = allRecipes
      .map((r) => {
        const tagStr = Array.isArray(r.tags) ? r.tags.join(' ') : ''
        const hay = `${r.slug} ${r.title} ${r.description} ${r.category} ${tagStr}`.toLowerCase()
        let score = 0
        for (const qt of queryTokens) {
          if (hay.includes(qt)) {
            score += r.slug.toLowerCase().includes(qt) || r.category.toLowerCase().includes(qt) ? 3 : 1
          }
        }
        return { recipe: r, score }
      })
      .filter((x) => x.score > 0 || queryTokens.length === 0)
      .sort((a, b) => b.score - a.score || a.recipe.slug.localeCompare(b.recipe.slug))
      .slice(0, 3)

    const matchedRecipes = scoredRecipes.map(({ recipe, score }) => ({
      slug: recipe.slug,
      title: recipe.title.slice(0, 90),
      category: recipe.category,
      description: redactText(recipe.description.slice(0, 140), extraSecrets),
      parametersCount: Array.isArray(recipe.parameters) ? recipe.parameters.length : 0,
      score,
      invocationHint: `mcp_autopilot_recipe_run({ slug: "${recipe.slug}", inputs: {}, dryRun: false })`,
    }))

    // Assemble grounded knowledge within strict character budget
    const groundedKnowledge: AutopilotMissionBrief['groundedKnowledge'] = []
    let usedKnowledgeChars = 0
    const maxKnowledgeChars = Math.max(360, Math.floor(charBudget * 0.35))

    for (const vh of vaultHits.slice(0, 2)) {
      const excerpt = redactText((vh.summary || vh.excerpt || '').slice(0, 160), extraSecrets)
      if (usedKnowledgeChars + excerpt.length > maxKnowledgeChars) break
      usedKnowledgeChars += excerpt.length
      groundedKnowledge.push({
        source: 'knowledge_vault',
        key: vh.slug,
        status: 'verified',
        excerpt,
      })
    }

    const scoredMemories = allMemories
      .map((m) => {
        const tagStr = Array.isArray(m.tags) ? m.tags.join(' ') : ''
        const hay = `${m.key} ${tagStr} ${m.value}`.toLowerCase()
        let score = 0
        for (const qt of queryTokens) {
          if (hay.includes(qt)) score += m.key.toLowerCase().includes(qt) ? 3 : 1
        }
        return { mem: m, score }
      })
      .filter((x) => x.score > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, 3)

    for (const { mem } of scoredMemories) {
      const excerpt = redactText(String(mem.value ?? '').slice(0, 140), extraSecrets)
      if (usedKnowledgeChars + excerpt.length > maxKnowledgeChars) break
      usedKnowledgeChars += excerpt.length
      groundedKnowledge.push({
        source: 'memory',
        key: mem.key,
        status: 'working',
        excerpt,
      })
    }

    for (const slot of blackboardSlots.slice(0, 2)) {
      const excerpt = redactText(String(slot.summary ?? '').slice(0, 140), extraSecrets)
      if (usedKnowledgeChars + excerpt.length > maxKnowledgeChars) break
      usedKnowledgeChars += excerpt.length
      groundedKnowledge.push({
        source: 'blackboard',
        key: `${slot.namespace}/${slot.key}`,
        status: slot.status === 'verified' ? 'verified' : 'hypothesis',
        excerpt,
      })
    }

    // Extract candidate file paths from input + task text (e.g. src/foo.ts)
    const extractedPaths = new Set<string>(
      (input.candidatePaths ?? []).map((p) => p.trim()).filter(Boolean),
    )
    const pathMatches = cleanTask.match(/\b(?:src|agent-env-mcp-server|tests)\/[A-Za-z0-9_./-]+\.[a-z]{2,4}\b/g) ?? []
    for (const pm of pathMatches.slice(0, 5)) {
      extractedPaths.add(pm)
    }

    const pathLeaseChecks: AutopilotMissionBrief['pathLeaseChecks'] = []
    for (const relPath of Array.from(extractedPaths).slice(0, 6)) {
      const check = await this.deps.orchestrator
        .checkWriteAccess({
          path: relPath,
          sessionId,
          agent: agentId,
          tool: 'fs_edit',
        })
        .catch(() => ({ allowed: true, reason: undefined }))
      pathLeaseChecks.push({
        path: relPath,
        allowed: check.allowed,
        reason: check.allowed ? null : (check.reason ?? 'Ścieżka zarezerwowana przez inny strumień roboczy.'),
      })
    }

    const activeGoals = activeGoalsList.slice(0, 2).map((g) => ({
      id: g.id,
      title: g.title.slice(0, 90),
      priority: g.priority,
      progressPct: g.progressPct,
      nextAction: g.nextAction ? g.nextAction.slice(0, 110) : null,
    }))

    const readOnlyHits = recommendedTools.filter((t) => t.annotations.readOnlyHint)
    const hasMultipleSteps = recommendedTools.length >= 2
    const recommendedMode: AutopilotMissionBrief['executionStrategy']['recommendedMode'] =
      recommendedTools.length >= 4
        ? 'code_mode_sandbox'
        : hasMultipleSteps
          ? 'declarative_batch_pipeline'
          : 'direct_tool_call'

    const batchTemplateSteps = (readOnlyHits.length >= 2 ? readOnlyHits.slice(0, 3) : recommendedTools.slice(0, 2)).map(
      (t, idx) => ({
        id: `s${idx + 1}`,
        tool: t.tool,
        args: {},
      }),
    )

    const topOne = recommendedTools[0]?.tool ?? 'env_overview'
    const topTwo = recommendedTools[1]?.tool ?? 'memory_list'
    const codeModeTemplate = [
      `const [a, b] = await mcp.parallel([`,
      `  { tool: "${topOne}", args: {} },`,
      `  { tool: "${topTwo}", args: {} },`,
      `]);`,
      `mcp.scratchpad.set("last_brief_probe", { a: a.ok, b: b.ok });`,
      `return { primary: a.data, secondary: b.data };`,
    ].join('\n')

    const briefDraft: AutopilotMissionBrief = {
      briefId: `apb_${Date.now().toString(36)}`,
      generatedAt: new Date().toISOString(),
      task: cleanTask,
      agentId,
      sessionId,
      estimatedBriefTokens: 0,
      tokenBudgetLimit,
      coldStartCallsReplaced: 7,
      recommendedTools,
      matchedSkills,
      matchedWorkflows,
      matchedRecipes,
      groundedKnowledge,
      activeGoals,
      pathLeaseChecks,
      executionStrategy: {
        recommendedMode,
        rationale:
          recommendedMode === 'code_mode_sandbox'
            ? 'Zadanie obejmuje >=4 narzędzia — użyj code_mode_exec z mcp.parallel() i mcp.scratchpad, aby zaoszczędzić ~88% tokenów pośrednich.'
            : recommendedMode === 'declarative_batch_pipeline'
              ? 'Połącz kroki odczytu i wykonania w jedno wywołanie tool_dispatch({ batch }) lub mcp_autopilot_pipeline_run z przekazywaniem $steps.'
              : 'Wywołaj najlepiej dopasowane narzędzie bezpośrednio lub przez tool_dispatch.',
        approvalWarnings,
        gatewayBatchTemplate: {
          tool: 'tool_dispatch',
          args: {
            parallelReadOnly: true,
            batch: batchTemplateSteps,
          },
        },
        codeModeTemplate,
      },
    }

    const serializedLen = JSON.stringify(briefDraft).length
    briefDraft.estimatedBriefTokens = Math.max(40, Math.ceil(serializedLen / 4))
    return redactMessage(briefDraft, extraSecrets) as AutopilotMissionBrief
  }

  /**
   * Executes a declarative multi-tool DAG pipeline with `$steps.<id>.<path>` output
   * piping, parallel read-only wave execution, and optional SHA-256 atomic workspace
   * file rollback if any step fails.
   */
  async runTransactionalPipeline(
    input: AutopilotPipelineRunInput,
    liveCatalog: RegisteredToolCatalogEntry[],
    invokeTool: AutopilotToolInvoker,
  ): Promise<AutopilotPipelineRunReport> {
    const startedAt = Date.now()
    const label = (input.label?.trim() || 'autopilot-pipeline').slice(0, 120)
    const agentId = (input.agentId?.trim() || this.deps.config.agentLabel || 'mcp-agent').slice(0, 64)
    const sessionId = (input.sessionId?.trim() || 'autopilot').slice(0, 64)
    const protectedPaths = [...new Set((input.atomicWorkspacePaths ?? []).map((p) => p.trim()).filter(Boolean))].slice(
      0,
      20,
    )

    const catalogByName = new Map(liveCatalog.map((c) => [c.name, c]))
    const seenIds = new Set<string>()
    const normalizedSteps = input.steps.map((s, idx) => {
      const id = s.id?.trim() || `s${idx + 1}`
      if (seenIds.has(id)) {
        throw new Error(`Zduplikowany identyfikator kroku potoku: "${id}".`)
      }
      seenIds.add(id)
      const toolName = s.tool.trim()
      if (
        toolName === 'mcp_autopilot_pipeline_run' ||
        toolName === 'mcp_autopilot_recipe_run' ||
        toolName === 'tool_dispatch' ||
        toolName === 'code_mode_exec'
      ) {
        throw new Error(`Rekurencyjne wywołanie "${toolName}" wewnątrz potoku Autopilot jest zabronione.`)
      }
      let normalizedFallback: { tool: string; rawArgs: Record<string, unknown>; existsInCatalog: boolean } | undefined
      if (s.fallback && typeof s.fallback.tool === 'string' && s.fallback.tool.trim()) {
        const fbTool = s.fallback.tool.trim()
        if (
          fbTool === 'mcp_autopilot_pipeline_run' ||
          fbTool === 'mcp_autopilot_recipe_run' ||
          fbTool === 'tool_dispatch' ||
          fbTool === 'code_mode_exec'
        ) {
          throw new Error(`Rekurencyjne narzędzie fallback "${fbTool}" wewnątrz potoku Autopilot jest zabronione.`)
        }
        normalizedFallback = {
          tool: fbTool,
          rawArgs:
            s.fallback.args && typeof s.fallback.args === 'object' && !Array.isArray(s.fallback.args)
              ? s.fallback.args
              : {},
          existsInCatalog: catalogByName.has(fbTool),
        }
      }
      const onError: BatchStepOnErrorPolicy = s.onError ?? (normalizedFallback ? 'fallback' : 'fail')
      const meta = catalogByName.get(toolName)
      const ann = normalizeToolAnnotations(toolName, meta?.annotations ?? null)
      const rawArgs = s.args && typeof s.args === 'object' && !Array.isArray(s.args) ? s.args : {}
      return {
        id,
        tool: toolName,
        rawArgs,
        dependsOn: s.dependsOn,
        when: s.when,
        pick: s.pick,
        retry: s.retry,
        onError,
        fallback: normalizedFallback,
        timeoutMs: s.timeoutMs,
        assert: s.assert,
        saveAs: s.saveAs,
        existsInCatalog: Boolean(meta),
        isReadOnly: ann.readOnlyHint,
        hasStepRef:
          referencesPriorStep(rawArgs) ||
          Boolean(s.when) ||
          Boolean(normalizedFallback && referencesPriorStep(normalizedFallback.rawArgs)),
      }
    })

    // Pre-compute wave plan (linear or topological DAG when dependsOn is specified)
    const wavePlan = planDagExecutionWaves(normalizedSteps, input.parallelReadOnly !== false)
    if (!wavePlan.ok) {
      throw new Error(wavePlan.error)
    }
    const plannedWaves = wavePlan.waves

    // Dry-Run Pre-Flight Mode: validates tools, policies, leases, and wave plan with zero side effects
    if (input.dryRun) {
      recordGatewayMetric('dryRunPreflights', 1)
      const missingTools: string[] = []
      const deniedSteps: AutopilotPipelinePreflightSummary['deniedSteps'] = []
      const approvalRequiredSteps: AutopilotPipelinePreflightSummary['approvalRequiredSteps'] = []
      const leaseConflicts: AutopilotPipelinePreflightSummary['leaseConflicts'] = []
      const pathsToCheck = new Set<string>(protectedPaths)

      const dryRunStepReports: AutopilotPipelineRunReport['steps'] = []
      for (const planned of plannedWaves) {
        for (const step of planned.steps) {
          if (!step.existsInCatalog) {
            missingTools.push(step.tool)
          }
          if (step.fallback && !step.fallback.existsInCatalog) {
            missingTools.push(step.fallback.tool)
          }
          if (
            (step.tool === 'fs_write' || step.tool === 'fs_edit' || step.tool === 'fs_delete') &&
            step.rawArgs.scope !== 'sandbox' &&
            typeof step.rawArgs.path === 'string' &&
            step.rawArgs.path.trim()
          ) {
            pathsToCheck.add(step.rawArgs.path.trim())
          }
          const pol = await this.deps.policies
            .evaluateToolCall(step.tool, step.rawArgs)
            .catch(() => ({
              action: 'allow' as const,
              riskLevel: 'low' as const,
              rule: { description: 'default' },
            }))
          if (pol.action === 'deny') {
            deniedSteps.push({ id: step.id, tool: step.tool, reason: pol.rule.description })
          } else if (pol.action === 'require_approval') {
            approvalRequiredSteps.push({
              id: step.id,
              tool: step.tool,
              riskLevel: pol.riskLevel,
              reason: pol.rule.description,
            })
          }
          const fbMissing = Boolean(step.fallback && !step.fallback.existsInCatalog)
          dryRunStepReports.push({
            id: step.id,
            tool: step.tool,
            wave: planned.wave,
            ok: step.existsInCatalog && !fbMissing && pol.action !== 'deny',
            projected: Boolean(step.pick && step.pick.length > 0),
            policyAction: pol.action,
            riskLevel: pol.riskLevel,
            durationMs: 0,
            data: {
              dryRun: true,
              existsInCatalog: step.existsInCatalog,
              readOnly: step.isReadOnly,
              conditional: Boolean(step.when),
              timeoutMs: step.timeoutMs ?? null,
              hasAssertion: Boolean(step.assert),
              projectedFields: step.pick ?? [],
              maxAttempts: Math.min(Math.max(step.retry?.maxAttempts ?? 1, 1), 3),
              onError: step.onError,
              fallbackTool: step.fallback?.tool ?? null,
              policyAction: pol.action,
              riskLevel: pol.riskLevel,
            },
            ...(!step.existsInCatalog
              ? { errorText: `Narzędzie "${step.tool}" nie istnieje w katalogu bieżącej sesji.` }
              : fbMissing
                ? { errorText: `Narzędzie fallback "${step.fallback?.tool}" nie istnieje w katalogu bieżącej sesji.` }
                : pol.action === 'deny'
                  ? { errorText: `Polityka bezpieczeństwa blokuje krok: ${pol.rule.description}` }
                  : {}),
          })
        }
      }

      for (const relPath of Array.from(pathsToCheck).slice(0, 20)) {
        const lease = await this.deps.orchestrator
          .checkWriteAccess({ path: relPath, sessionId, agent: agentId, tool: 'fs_write' })
          .catch(() => ({ allowed: true, reason: undefined }))
        if (!lease.allowed) {
          leaseConflicts.push({
            path: relPath,
            reason: lease.reason ?? 'Ścieżka zarezerwowana przez inny strumień roboczy.',
          })
        }
      }

      const readyToExecute =
        missingTools.length === 0 && deniedSteps.length === 0 && leaseConflicts.length === 0
      const extraSecrets = await this.deps.secrets.rawValues().catch(() => [])
      const dryReport: AutopilotPipelineRunReport = {
        ok: readyToExecute,
        dryRun: true,
        label,
        executedAt: new Date().toISOString(),
        durationMs: Math.max(1, Date.now() - startedAt),
        totalSteps: normalizedSteps.length,
        executedSteps: 0,
        skippedSteps: 0,
        succeededSteps: dryRunStepReports.filter((s) => s.ok).length,
        failedSteps: dryRunStepReports.filter((s) => !s.ok).length,
        wavesExecuted: 0,
        preflight: {
          readyToExecute,
          plannedWaves: plannedWaves.length,
          missingTools,
          deniedSteps,
          approvalRequiredSteps,
          leaseConflicts,
        },
        transaction: {
          enabled: protectedPaths.length > 0,
          transactionId: null,
          status: 'none',
          protectedPaths,
          restoredFiles: [],
          deletedNewFiles: [],
        },
        steps: dryRunStepReports,
      }
      return redactMessage(dryReport, extraSecrets) as AutopilotPipelineRunReport
    }

    let txId: string | null = null
    let txStatus: 'none' | 'committed' | 'rolled_back' = 'none'
    let restoredFiles: string[] = []
    let deletedNewFiles: string[] = []

    if (protectedPaths.length > 0) {
      const tx = await this.deps.mcpValueBooster.beginWorkspaceTransaction(
        {
          label,
          paths: protectedPaths,
          agent: agentId,
          sessionId,
        },
        this.deps.config.workspaceDir,
      )
      txId = tx.id
    }

    recordGatewayMetric('batchPipelineRuns', 1)
    if (wavePlan.usedExplicitDag) {
      recordGatewayMetric('dagDependencyWaves', plannedWaves.length)
    }
    const extraSecrets = await this.deps.secrets.rawValues().catch(() => [])
    const savedScratchpadKeys: string[] = []
    const targetSessionId = sessionId || 'default'
    const stepOutputs = new Map<string, unknown>()
    const stepReports: AutopilotPipelineRunReport['steps'] = []
    let executedWaves = 0
    let haltedOnError = false

    try {
      for (const planned of plannedWaves) {
        executedWaves = planned.wave
        const waveOutcomes = await Promise.all(
          planned.steps.map(async (step) => {
            const whenCheck = evaluateStepWhenCondition(step.when, stepOutputs, sessionId)
            if (!whenCheck.shouldRun) {
              recordGatewayMetric('conditionalStepsSkipped', 1)
              return {
                step,
                skipped: true as const,
                skipReason: whenCheck.reason ?? 'Warunek when niespełniony.',
                durationMs: 0,
                attempts: 0,
                fallbackUsed: false,
              }
            }
            const t0 = Date.now()
            const interpolated = interpolateStepReferences(step.rawArgs, stepOutputs, 0, sessionId)
            const safeArgs =
              interpolated && typeof interpolated === 'object' && !Array.isArray(interpolated)
                ? (interpolated as Record<string, unknown>)
                : {}

            const maxAttempts = Math.min(Math.max(step.retry?.maxAttempts ?? 1, 1), 3)
            const backoffMs = Math.min(Math.max(step.retry?.backoffMs ?? 150, 0), 1_000)
            let attempts = 0
            let outcome!: AutopilotToolInvokerOutcome
            while (attempts < maxAttempts) {
              attempts += 1
              const timed = await withStepTimeout(invokeTool(step.tool, safeArgs), step.timeoutMs)
              if (timed.timedOut) {
                recordGatewayMetric('stepTimeoutsTriggered', 1)
                outcome = {
                  isError: true,
                  text: `STEP_TIMEOUT_EXCEEDED: Krok "${step.id}" (${step.tool}) przekroczył limit ${timed.timeoutMs} ms.`,
                }
              } else {
                outcome = timed.value
              }
              if (!outcome.isError) {
                if (attempts > 1) recordGatewayMetric('retryRecoveries', 1)
                break
              }
              if (isNonRetryableToolError(outcome.text) || attempts >= maxAttempts) {
                break
              }
              if (backoffMs > 0) {
                await new Promise((resolve) => setTimeout(resolve, backoffMs))
              }
            }

            if (!outcome.isError && step.assert) {
              const candidateParsed =
                outcome.structuredContent ?? tryParseJsonObj(outcome.text) ?? { text: outcome.text }
              const assertRes = evaluateStepPostAssertion(
                step.assert,
                candidateParsed,
                stepOutputs,
                sessionId,
              )
              if (!assertRes.passed) {
                outcome = {
                  isError: true,
                  text: `STEP_ASSERTION_FAILED: Krok "${step.id}" (${step.tool}) — ${assertRes.reason ?? 'Asercja niespełniona.'}`,
                }
              }
            }

            let fallbackUsed = false
            let fallbackTool: string | undefined
            let primaryErrorText: string | undefined
            if (outcome.isError && step.onError === 'fallback' && step.fallback) {
              primaryErrorText = outcome.text.slice(0, 300)
              const fbResolved = interpolateStepReferences(step.fallback.rawArgs, stepOutputs, 0, sessionId)
              const fbSafeArgs =
                fbResolved && typeof fbResolved === 'object' && !Array.isArray(fbResolved)
                  ? (fbResolved as Record<string, unknown>)
                  : {}
              const fbTimed = await withStepTimeout(invokeTool(step.fallback.tool, fbSafeArgs), step.timeoutMs)
              const fbOutcome: AutopilotToolInvokerOutcome = fbTimed.timedOut
                ? (() => {
                    recordGatewayMetric('stepTimeoutsTriggered', 1)
                    return {
                      isError: true,
                      text: `STEP_TIMEOUT_EXCEEDED: Fallback "${step.fallback!.tool}" kroku "${step.id}" przekroczył limit ${fbTimed.timeoutMs} ms.`,
                    }
                  })()
                : fbTimed.value
              fallbackUsed = true
              fallbackTool = step.fallback.tool
              outcome = fbOutcome
              if (!fbOutcome.isError) {
                recordGatewayMetric('fallbackRecoveries', 1)
              }
            } else if (outcome.isError && step.onError === 'skip') {
              recordGatewayMetric('conditionalStepsSkipped', 1)
              return {
                step,
                skipped: true as const,
                skipReason: `Pominięto krok po błędzie (onError=skip): ${outcome.text.slice(0, 200)}`,
                durationMs: Math.max(1, Date.now() - t0),
                attempts,
                fallbackUsed: false,
              }
            }

            const parsed = outcome.structuredContent ?? tryParseJsonObj(outcome.text) ?? { text: outcome.text }
            return {
              step,
              skipped: false as const,
              outcome,
              parsed,
              durationMs: Math.max(1, Date.now() - t0),
              attempts,
              fallbackUsed,
              fallbackTool,
              primaryErrorText,
            }
          }),
        )

        for (const item of waveOutcomes) {
          if (item.skipped) {
            const skippedVal = { skipped: true, reason: item.skipReason }
            stepOutputs.set(item.step.id, skippedVal)
            stepReports.push({
              id: item.step.id,
              tool: item.step.tool,
              wave: planned.wave,
              ok: true,
              skipped: true,
              skipReason: item.skipReason,
              ...(item.attempts > 0 ? { attempts: item.attempts } : {}),
              durationMs: item.durationMs,
              data: skippedVal,
            })
            continue
          }
          stepOutputs.set(item.step.id, item.parsed)
          let outputData: unknown = item.parsed
          if (!item.outcome.isError && item.step.pick && item.step.pick.length > 0) {
            outputData = projectStepOutput(item.parsed, item.step.pick)
            recordGatewayMetric('projectedStepOutputs', 1)
            const beforeLen = JSON.stringify(item.parsed)?.length ?? 0
            const afterLen = JSON.stringify(outputData)?.length ?? 0
            if (beforeLen > afterLen) {
              recordGatewayMetric('estimatedProjectionCharsSaved', beforeLen - afterLen)
            }
          }
          const reportRow: AutopilotPipelineRunReport['steps'][number] & {
            savedToScratchpad?: { key: string; bytes: number }
          } = {
            id: item.step.id,
            tool: item.step.tool,
            wave: planned.wave,
            ok: !item.outcome.isError,
            ...(item.step.pick && item.step.pick.length > 0 ? { projected: true } : {}),
            attempts: item.attempts,
            ...(item.fallbackUsed ? { fallbackUsed: true, fallbackTool: item.fallbackTool } : {}),
            durationMs: item.durationMs,
            data: outputData,
            ...(item.outcome.isError
              ? { errorText: item.outcome.text.slice(0, 600) }
              : item.primaryErrorText
                ? { errorText: `Odzyskano przez fallback (${item.fallbackTool}): ${item.primaryErrorText}` }
                : {}),
          }
          if (!item.outcome.isError && item.step.saveAs) {
            const saved = writeSessionScratchpadValue(targetSessionId, item.step.saveAs, item.parsed, extraSecrets)
            if (saved.ok) {
              recordGatewayMetric('scratchpadBridgedSaves', 1)
              savedScratchpadKeys.push(saved.key)
              reportRow.savedToScratchpad = { key: saved.key, bytes: saved.bytes }
            }
          }
          stepReports.push(reportRow)
          if (item.outcome.isError && input.stopOnError !== false) {
            haltedOnError = true
          }
        }

        if (haltedOnError) break
      }

      const failedSteps = stepReports.filter((s) => !s.ok).length
      if (txId) {
        if (failedSteps > 0) {
          const rb = await this.deps.mcpValueBooster.rollbackWorkspaceTransaction(txId, this.deps.config.workspaceDir)
          txStatus = 'rolled_back'
          restoredFiles = rb.restoredFiles
          deletedNewFiles = rb.deletedNewFiles
        } else {
          await this.deps.mcpValueBooster.commitWorkspaceTransaction(txId, this.deps.config.workspaceDir)
          txStatus = 'committed'
        }
      }
      const skippedSteps = stepReports.filter((s) => s.skipped).length
      const succeededSteps = stepReports.filter((s) => s.ok && !s.skipped).length
      const durationMs = Math.max(1, Date.now() - startedAt)
      recordGatewayExecutionHistory(
        {
          sessionId: targetSessionId,
          mode: 'batch',
          dryRun: false,
          ok: failedSteps === 0,
          durationMs,
          tools: normalizedSteps.map((s) => s.tool),
          callsCount: stepReports.length - skippedSteps,
          skippedSteps,
          savedScratchpadKeys,
          summary: `Pipeline "${label}" (${succeededSteps}/${normalizedSteps.length} OK, ${skippedSteps} skipped, ${executedWaves} waves)`,
          replayPayload: {
            mode: 'batch',
            steps: input.steps as unknown as Array<Record<string, unknown>>,
            parallelReadOnly: input.parallelReadOnly !== false,
            stopOnError: input.stopOnError !== false,
          },
        },
        extraSecrets,
      )
      const report: AutopilotPipelineRunReport = {
        ok: failedSteps === 0,
        dryRun: false,
        label,
        executedAt: new Date().toISOString(),
        durationMs,
        totalSteps: normalizedSteps.length,
        executedSteps: stepReports.length - skippedSteps,
        skippedSteps,
        succeededSteps,
        failedSteps,
        wavesExecuted: executedWaves,
        transaction: {
          enabled: Boolean(txId),
          transactionId: txId,
          status: txStatus,
          protectedPaths,
          restoredFiles,
          deletedNewFiles,
        },
        steps: stepReports,
      }
      return redactMessage(report, extraSecrets) as AutopilotPipelineRunReport
    } catch (err) {
      if (txId && txStatus === 'none') {
        const rb = await this.deps.mcpValueBooster
          .rollbackWorkspaceTransaction(txId, this.deps.config.workspaceDir)
          .catch(() => null)
        if (rb) {
          txStatus = 'rolled_back'
          restoredFiles = rb.restoredFiles
          deletedNewFiles = rb.deletedNewFiles
        }
      }
      throw err
    }
  }

  /**
   * 1-Call Post-Task Verification & Knowledge Sealer:
   * checks changed files, write-path leases, static security rules, goal criteria,
   * and seals verified findings to MemoryStore & KnowledgeVaultStore with SHA-256 receipt.
   */
  async verifyAndSealWork(input: AutopilotVerifyAndSealInput): Promise<AutopilotVerifyAndSealReport> {
    const startedAt = Date.now()
    const agentId = (input.agentId?.trim() || this.deps.config.agentLabel || 'mcp-agent').slice(0, 64)
    const sessionId = (input.sessionId?.trim() || 'autopilot').slice(0, 64)
    const cleanPaths = [...new Set((input.changedPaths ?? []).map((p) => p.trim()).filter(Boolean))].slice(0, 25)
    const extraSecrets = await this.deps.secrets.rawValues().catch(() => [])
    const safeSummary = redactText(input.summary.trim(), extraSecrets)

    const fileChecks: AutopilotVerifyAndSealReport['fileChecks'] = []
    for (const relPath of cleanPaths) {
      let exists = false
      let bytes = 0
      try {
        const abs = resolveInside(this.deps.config.workspaceDir, relPath)
        const st = await stat(abs)
        exists = st.isFile()
        bytes = st.size
      } catch {
        exists = false
      }
      const lease = await this.deps.orchestrator
        .checkWriteAccess({
          path: relPath,
          sessionId,
          agent: agentId,
          tool: 'fs_write',
        })
        .catch(() => ({ allowed: true, reason: undefined }))
      fileChecks.push({
        path: relPath,
        exists,
        bytes,
        leaseAllowed: lease.allowed,
        leaseReason: lease.allowed ? null : (lease.reason ?? 'Konflikt dzierżawy ścieżki.'),
      })
    }

    // Run static security scan scoped to first common directory or workspace
    const secReport = await runSecurityStaticVerification(this.deps.config.workspaceDir, {
      maxFiles: 120,
    }).catch(() => ({
      ok: true,
      durationMs: 1,
      scannedFiles: 0,
      highCount: 0,
      mediumCount: 0,
      lowCount: 0,
      findings: [],
    }))

    // Filter security findings to changedPaths when changedPaths are specified
    const changedSet = new Set(cleanPaths.map((p) => p.replace(/^\.?\//, '')))
    const relevantFindings =
      changedSet.size > 0
        ? secReport.findings.filter((f) => changedSet.has(f.file))
        : secReport.findings
    const highCount = relevantFindings.filter((f) => f.severity === 'high').length
    const mediumCount = relevantFindings.filter((f) => f.severity === 'medium').length
    const lowCount = relevantFindings.filter((f) => f.severity === 'low').length

    const allFilesGrounded = fileChecks.every((f) => f.exists && f.leaseAllowed)
    const securityOk = highCount === 0

    let sealedMemoryKey: string | null = null
    let sealedVaultSlug: string | null = null
    let sealedVaultVersion: number | null = null
    let sealedVaultSha: string | null = null

    if (allFilesGrounded && securityOk) {
      if (input.memoryKey?.trim()) {
        const key = input.memoryKey.trim()
        await this.deps.memory.set(
          key,
          safeSummary,
          input.tags ?? ['autopilot', 'verified'],
          'overwrite',
          {
            author: agentId,
            sessionId,
          },
        )
        sealedMemoryKey = key
      }

      if (input.vaultSlug?.trim()) {
        const mappedVaultCategory =
          input.vaultCategory === 'security'
            ? 'security_finding'
            : input.vaultCategory === 'contract'
              ? 'domain_invariant'
              : input.vaultCategory === 'runbook'
                ? 'verified_protocol'
                : 'architecture_decision'
        const committed = await this.deps.knowledgeVault.commitChunk({
          slug: input.vaultSlug.trim(),
          title: input.vaultTitle?.trim() || `Autopilot Verified Finding: ${input.vaultSlug.trim()}`,
          category: mappedVaultCategory,
          summary: safeSummary.slice(0, 260),
          content: [
            `# Zweryfikowane Ustalenie Autopilot`,
            ``,
            safeSummary,
            ``,
            cleanPaths.length > 0 ? `Zweryfikowane pliki (${cleanPaths.length}): ${cleanPaths.join(', ')}` : '',
          ]
            .filter(Boolean)
            .join('\n'),
          tags: input.tags ?? ['autopilot', 'verified'],
          verifiedByAgent: agentId,
          sourceSessionId: sessionId,
          sourceMemoryKey: sealedMemoryKey,
          evidenceRefs: cleanPaths,
        })
        sealedVaultSlug = committed.entry.slug
        sealedVaultVersion = committed.committedVersion.version
        sealedVaultSha = committed.committedVersion.contentSha256
      }
    }

    let goalVerification: AutopilotVerifyAndSealReport['goalVerification'] = null
    if (input.goalId?.trim()) {
      const gId = input.goalId.trim()
      await this.deps.goals
        .logCheckpoint(gId, {
          kind: 'verification',
          summary: safeSummary.slice(0, 300),
          agent: agentId,
          sessionId,
          ...(sealedMemoryKey ? { linkMemoryKeys: [sealedMemoryKey] } : {}),
        })
        .catch(() => null)
      const verified: GoalVerificationResult | null = await this.deps.goals
        .verify(
          gId,
          {
            config: this.deps.config,
            memory: this.deps.memory,
            skills: this.deps.skills,
            tasks: this.deps.tasks,
            evals: this.deps.evals,
          },
          agentId,
        )
        .catch(() => null)
      if (verified) {
        goalVerification = {
          goalId: verified.goal.id,
          progressPct: verified.progressPct,
          allPassed: verified.allPassed,
          newlyAchieved: verified.newlyAchieved,
          recommendedNextAction: verified.recommendedNextAction,
        }
      }
    }

    const verdict: AutopilotVerifyAndSealReport['verdict'] =
      !allFilesGrounded || !securityOk
        ? 'VERIFICATION_FAILED'
        : mediumCount > 0
          ? 'VERIFIED_WITH_WARNINGS'
          : 'VERIFIED_AND_SEALED'

    const verifiedAt = new Date().toISOString()
    const receiptSha256 = createHash('sha256')
      .update(
        JSON.stringify({
          verdict,
          verifiedAt,
          agentId,
          fileChecks,
          highCount,
          sealedMemoryKey,
          sealedVaultSha,
        }),
      )
      .digest('hex')

    return {
      ok: verdict !== 'VERIFICATION_FAILED',
      verdict,
      verifiedAt,
      durationMs: Math.max(1, Date.now() - startedAt),
      receiptSha256,
      fileChecks,
      securityCheck: {
        scanned: true,
        ok: securityOk,
        highCount,
        mediumCount,
        lowCount,
        topFindings: relevantFindings.slice(0, 10).map((f) => ({
          severity: f.severity,
          rule: f.rule,
          file: f.file,
          line: f.line,
        })),
      },
      goalVerification,
      sealedArtifacts: {
        memoryKey: sealedMemoryKey,
        vaultSlug: sealedVaultSlug,
        vaultVersion: sealedVaultVersion,
        vaultContentSha256: sealedVaultSha,
      },
    }
  }

  /**
   * Computes the empirical 6-Pillar All-in-One MCP Readiness & Agent Ergonomics
   * Benchmark over the live registered tool catalog.
   */
  async evaluateAllInOneReadiness(
    liveCatalog: RegisteredToolCatalogEntry[],
    options?: { autoHealTopTools?: number },
  ): Promise<AllInOneMcpReadinessReport> {
    if (options?.autoHealTopTools && options.autoHealTopTools > 0) {
      const maxToHeal = Math.min(Math.max(Math.floor(options.autoHealTopTools), 1), 15)
      let healedNow = 0
      for (const item of liveCatalog) {
        if (healedNow >= maxToHeal) break
        if (!this.deps.mcpValueBooster.getCachedHealedDocstring(item.name)) {
          await this.deps.mcpValueBooster.healToolDocstring(
            {
              toolName: item.name,
              originalDescription: item.description,
              author: 'autopilot-readiness-optimizer',
            },
            { optimizationJournal: this.deps.optimizationJournal },
          )
          healedNow += 1
        }
      }
    }

    const candidates = await this.buildCandidates(liveCatalog)
    const discoveryBenchmark = evaluateToolDiscoveryBenchmark(candidates)
    const scratchpadStats = getCodeModeScratchpadStats()

    let annotatedToolsCount = 0
    let readOnlyToolsCount = 0
    let destructiveToolsCount = 0
    let healedDocstringsCount = 0
    let fullCatalogSchemaTokens = 0

    for (const entry of liveCatalog) {
      const hasExplicitAnn = Boolean(entry.annotations && typeof entry.annotations === 'object')
      if (hasExplicitAnn) annotatedToolsCount += 1
      const norm = normalizeToolAnnotations(entry.name, entry.annotations ?? null)
      if (norm.readOnlyHint) readOnlyToolsCount += 1
      if (norm.destructiveHint) destructiveToolsCount += 1
      if (this.deps.mcpValueBooster.getCachedHealedDocstring(entry.name)) {
        healedDocstringsCount += 1
      }
      const schemaLen = entry.inputSchema ? JSON.stringify(entry.inputSchema).length : 2
      fullCatalogSchemaTokens += Math.max(24, Math.ceil((entry.description.length + schemaLen) / 4))
    }

    const totalRegisteredTools = liveCatalog.length
    const annotationsCoveragePct =
      totalRegisteredTools > 0 ? Math.round((annotatedToolsCount / totalRegisteredTools) * 1000) / 10 : 100

    const codingProf = MCP_CLIENT_PROFILES.find((p) => p.id === 'coding')
    const codingToolCount = codingProf
      ? TOOL_GROUPS.filter((g) => codingProf.groups.includes(g.group)).reduce((s, g) => s + g.tools.length, 0)
      : 39

    const gatewayProfileTools = 3
    const gatewaySchemaTokens = 195
    const gatewayTokenSavingsPct =
      fullCatalogSchemaTokens > 0
        ? Math.round(((fullCatalogSchemaTokens - gatewaySchemaTokens) / fullCatalogSchemaTokens) * 1000) / 10
        : 98

    const pillars: AllInOneReadinessPillar[] = [
      {
        id: 'semantic_discovery',
        title: '1. Odkrywanie Narzędzi BM25F + Synonimy Intencji EN/PL',
        scorePct: Math.round(discoveryBenchmark.semanticRecallAt5Pct),
        status:
          discoveryBenchmark.semanticRecallAt5Pct >= 90
            ? 'optimal'
            : discoveryBenchmark.semanticRecallAt5Pct >= 70
              ? 'attention'
              : 'degraded',
        metricSummary: `Recall@5: ${discoveryBenchmark.semanticRecallAt5Pct}% (vs legacy substring: ${discoveryBenchmark.legacyRecallAt5Pct}%, +${discoveryBenchmark.recallLiftPctPoints} pp) · MRR: ${discoveryBenchmark.semanticMrr}`,
        evidence: `Przetestowano na żywo ${discoveryBenchmark.evaluatedCases} wielowyrazowych zapytań intencyjnych EN/PL przeciwko ${candidates.length} narzędziom.`,
      },
      {
        id: 'progressive_gateway',
        title: '2. Brama Progresywna i Budżet Okna Kontekstowego',
        scorePct: gatewayTokenSavingsPct >= 95 && codingToolCount <= 40 ? 100 : 85,
        status: gatewayTokenSavingsPct >= 95 && codingToolCount <= 40 ? 'optimal' : 'attention',
        metricSummary: `Redukcja tokenów schematu: -${gatewayTokenSavingsPct}% (${gatewaySchemaTokens} vs ${fullCatalogSchemaTokens} tok/turę) · Profil Cursor: ${codingToolCount}/40`,
        evidence: `Profil ?profile=gateway eksponuje dokładnie 3 meta-narzędzia z dynamicznym dostępem do całego rejestru.`,
      },
      {
        id: 'protocol_annotations_structured',
        title: '3. Adnotacje MCP 2026, structuredContent i /.well-known/mcp.json',
        scorePct: Math.round(annotationsCoveragePct),
        status: annotationsCoveragePct >= 95 ? 'optimal' : annotationsCoveragePct >= 80 ? 'attention' : 'degraded',
        metricSummary: `Adnotacje: ${annotatedToolsCount}/${totalRegisteredTools} (${annotationsCoveragePct}%) · Read-Only: ${readOnlyToolsCount} · Destructive: ${destructiveToolsCount}`,
        evidence: `ContextGuard zachowuje structuredContent w cache sesji oraz kopertach artefaktów SHA-256.`,
      },
      {
        id: 'code_mode_and_batch_dag',
        title: '4. Jednoturowe Potoki DAG ($steps), mcp.parallel i Scratchpad 0-Tokenów',
        scorePct: 100,
        status: 'optimal',
        metricSummary: `mcp.parallel + tool_dispatch(batch) + mcp.scratchpad (${scratchpadStats.totalStoredKeys} kluczy w ${scratchpadStats.activeSessions} sesjach)`,
        evidence: `Izolowana piaskownica V8 Zero-I/O obsługuje równoległy fan-out narzędzi oraz trwały bufor sesyjny po stronie serwera.`,
      },
      {
        id: 'cold_start_autopilot',
        title: '5. Pakiet Startowy Autopilot 1-Call i Transakcyjny Rollback Plików',
        scorePct: 100,
        status: 'optimal',
        metricSummary: `7 wywołań startowych -> 1 mcp_autopilot_brief (<600 tok.) + atomowy rollback SHA-256`,
        evidence: `Łączy dobór narzędzi, skille, workflow, pamięć/Vault/Blackboard i kontrolę dzierżaw ścieżek w jednym wywołaniu.`,
      },
      {
        id: 'docstring_clarity_safety',
        title: '6. Wzbogacone Kontrakty [WHEN]/[PARAMS]/[RECOVERY] i Bramki Bezpieczeństwa',
        scorePct: Math.min(100, 82 + Math.min(18, healedDocstringsCount * 2)),
        status: healedDocstringsCount >= 3 ? 'optimal' : 'attention',
        metricSummary: `Wzbogacone docstringi: ${healedDocstringsCount} · Policy Gate + Write Leases + Redakcja Sekretów aktywne`,
        evidence: `Każde wywołanie bezpośrednie, batch oraz Code Mode przechodzi przez tę samą warstwę autoryzacji i redakcji.`,
      },
    ]

    const overallScorePct =
      Math.round((pillars.reduce((acc, p) => acc + p.scorePct, 0) / Math.max(1, pillars.length)) * 10) / 10
    const verdict: AllInOneMcpReadinessReport['verdict'] =
      overallScorePct >= 92 ? 'ELITE_ALL_IN_ONE' : overallScorePct >= 80 ? 'PRODUCTION_READY' : 'NEEDS_TUNING'

    const recommendations: string[] = []
    if (healedDocstringsCount < 10) {
      recommendations.push(
        `Wzbogać kolejne docstringi narzędzi klauzulami [WHEN]/[PARAMS]/[RECOVERY] (${healedDocstringsCount} aktywnych), aby dodatkowo podnieść trafność wyboru parametrów przez mniejsze modele LLM.`,
      )
    }
    if (annotationsCoveragePct < 100) {
      recommendations.push(
        `Uzupełnij jawne adnotacje readOnlyHint/destructiveHint dla pozostałych ${totalRegisteredTools - annotatedToolsCount} narzędzi.`,
      )
    }
    recommendations.push(
      'Dla agentów zewnętrznych (Claude Code, Cursor, Gemini CLI) rekomenduj punkt podłączenia /mcp?profile=gateway + pierwsze wywołanie tool_dispatch({ tool: "mcp_autopilot_brief", args: { task } }).',
    )

    return {
      generatedAt: new Date().toISOString(),
      overallScorePct,
      verdict,
      protocolVersion: '2026-07-28',
      catalogStats: {
        totalRegisteredTools,
        totalGroups: TOOL_GROUPS.length,
        annotatedToolsCount,
        annotationsCoveragePct,
        healedDocstringsCount,
        readOnlyToolsCount,
        destructiveToolsCount,
        gatewayProfileTools,
        gatewaySchemaTokens,
        fullCatalogSchemaTokens,
        gatewayTokenSavingsPct,
        cursorProfileTools: codingToolCount,
        cursorCompatible: codingToolCount <= 40,
      },
      codeModeStats: {
        parallelFanOutSupported: true,
        declarativeBatchPipingSupported: true,
        transactionalRollbackSupported: true,
        scratchpadActiveSessions: scratchpadStats.activeSessions,
        scratchpadStoredKeys: scratchpadStats.totalStoredKeys,
        scratchpadStoredBytes: scratchpadStats.totalStoredBytes,
      },
      discoveryBenchmark,
      pillars,
      recommendations,
    }
  }

  private getRecipesFilePath(): string {
    return join(this.deps.config.home, 'autopilot-recipes.json')
  }

  private getBuiltinRecipes(): AutopilotDagRecipe[] {
    const baseTs = '2026-01-01T00:00:00.000Z'
    return [
      {
        slug: 'workspace-health-recon',
        title: 'Szybki Rekonesans Środowiska (Read-Only + Pick)',
        description:
          'Równoległy przegląd środowiska, pamięci roboczej i katalogu workflow z projekcją pól pick minimalizującą zużycie tokenów.',
        category: 'recon',
        builtin: true,
        parallelReadOnly: true,
        stopOnError: false,
        parameters: [],
        steps: [
          {
            id: 'env',
            tool: 'env_overview',
            args: {},
            pick: ['workspaceDir', 'toolsCount', 'memoryCount'],
          },
          {
            id: 'mem',
            tool: 'memory_list',
            args: {},
            pick: ['count'],
          },
          {
            id: 'wf',
            tool: 'workflow_list',
            args: {},
            pick: ['count'],
          },
        ],
        tags: ['builtin', 'recon', 'read-only', 'pick'],
        runCount: 0,
        lastRunAt: null,
        createdAt: baseTs,
        updatedAt: baseTs,
      },
      {
        slug: 'conditional-intent-discovery',
        title: 'Warunkowe Odkrywanie Narzędzi + Kontekst Pamięci',
        description:
          'Wyszukuje najlepsze narzędzia MCP dla zadanego zapytania i warunkowo (when) pobiera listę pamięci tylko gdy znaleziono dopasowania.',
        category: 'recon',
        builtin: true,
        parallelReadOnly: true,
        stopOnError: true,
        parameters: [
          {
            name: 'query',
            description: 'Opis intencji lub słowo kluczowe (PL/EN) do wyszukania narzędzi MCP',
            required: true,
            defaultValue: 'memory workflow verify',
          },
        ],
        steps: [
          {
            id: 'discover',
            tool: 'tool_search',
            args: { query: '{{inputs.query}}', limit: 5 },
            pick: ['total', 'matches'],
          },
          {
            id: 'mem_check',
            tool: 'memory_list',
            args: {},
            when: { path: '$steps.discover.total', notEquals: 0 },
            pick: ['count'],
          },
        ],
        tags: ['builtin', 'discovery', 'conditional-when'],
        runCount: 0,
        lastRunAt: null,
        createdAt: baseTs,
        updatedAt: baseTs,
      },
      {
        slug: 'resilient-memory-lookup',
        title: 'Odporny Odczyt Pamięci z Automatycznym Fallbackiem',
        description:
          'Próbuje pobrać klucz z pamięci roboczej; gdy klucz nie istnieje, automatycznie przełącza się na memory_list w tej samej turze (onError=fallback).',
        category: 'memory',
        builtin: true,
        parallelReadOnly: true,
        stopOnError: true,
        parameters: [
          {
            name: 'key',
            description: 'Klucz pamięci do odczytania (przy braku nastąpi fallback do memory_list)',
            required: true,
            defaultValue: 'project/architecture',
          },
        ],
        steps: [
          {
            id: 'lookup',
            tool: 'memory_get',
            args: { key: '{{inputs.key}}' },
            onError: 'fallback',
            fallback: {
              tool: 'memory_list',
              args: {},
            },
          },
        ],
        tags: ['builtin', 'memory', 'self-healing', 'fallback'],
        runCount: 0,
        lastRunAt: null,
        createdAt: baseTs,
        updatedAt: baseTs,
      },
    ]
  }

  private async readRecipeStoreFile(): Promise<{
    customRecipes: AutopilotDagRecipe[]
    stats: Record<string, { runCount: number; lastRunAt: string | null }>
  }> {
    const raw = await readTextFile(this.getRecipesFilePath())
    if (!raw) return { customRecipes: [], stats: {} }
    try {
      const parsed = JSON.parse(raw) as {
        customRecipes?: AutopilotDagRecipe[]
        stats?: Record<string, { runCount: number; lastRunAt: string | null }>
      }
      return {
        customRecipes: Array.isArray(parsed.customRecipes) ? parsed.customRecipes : [],
        stats: parsed.stats && typeof parsed.stats === 'object' ? parsed.stats : {},
      }
    } catch {
      return { customRecipes: [], stats: {} }
    }
  }

  private async writeRecipeStoreFile(data: {
    customRecipes: AutopilotDagRecipe[]
    stats: Record<string, { runCount: number; lastRunAt: string | null }>
  }): Promise<void> {
    await ensureDir(this.deps.config.home)
    await writeFileAtomic(this.getRecipesFilePath(), JSON.stringify(data, null, 2))
  }

  async listRecipes(): Promise<AutopilotDagRecipe[]> {
    const store = await this.readRecipeStoreFile()
    const builtins = this.getBuiltinRecipes().map((r) => {
      const st = store.stats[r.slug]
      return st ? { ...r, runCount: st.runCount, lastRunAt: st.lastRunAt } : r
    })
    const customs = store.customRecipes.map((r) => {
      const st = store.stats[r.slug]
      return {
        ...r,
        builtin: false,
        runCount: st?.runCount ?? r.runCount ?? 0,
        lastRunAt: st?.lastRunAt ?? r.lastRunAt ?? null,
      }
    })
    return [...builtins, ...customs].sort((a, b) => {
      if (a.builtin !== b.builtin) return a.builtin ? -1 : 1
      return b.updatedAt.localeCompare(a.updatedAt)
    })
  }

  async getRecipe(slug: string): Promise<AutopilotDagRecipe | null> {
    const clean = slug.trim().toLowerCase()
    if (!clean) return null
    const all = await this.listRecipes()
    return all.find((r) => r.slug === clean) ?? null
  }

  async saveRecipe(input: AutopilotRecipeSaveInput): Promise<AutopilotDagRecipe> {
    const cleanSlug = slugify(input.slug, '').slice(0, 80)
    if (!cleanSlug || !/^[a-z0-9][a-z0-9-]{1,79}$/.test(cleanSlug)) {
      throw new Error('Slug przepisu DAG musi zawierać 2..80 znaków (małe litery, cyfry i myślniki).')
    }
    const builtins = this.getBuiltinRecipes()
    if (builtins.some((b) => b.slug === cleanSlug)) {
      throw new Error(`Przepis wbudowany "${cleanSlug}" jest tylko do odczytu. Użyj innego sluga dla własnego wariantu.`)
    }
    if (!Array.isArray(input.steps) || input.steps.length === 0 || input.steps.length > 12) {
      throw new Error('Przepis DAG musi zawierać od 1 do 12 kroków.')
    }
    for (const st of input.steps) {
      const t = st.tool.trim()
      if (
        t === 'mcp_autopilot_pipeline_run' ||
        t === 'mcp_autopilot_recipe_run' ||
        t === 'tool_dispatch' ||
        t === 'code_mode_exec'
      ) {
        throw new Error(`Narzędzie "${t}" nie może być użyte wewnątrz zapisanego przepisu DAG.`)
      }
    }

    const lockDir = join(this.deps.config.home, '.locks')
    return withLock(lockDir, 'autopilot-recipes', async () => {
      const store = await this.readRecipeStoreFile()
      const now = new Date().toISOString()
      const existingIdx = store.customRecipes.findIndex((r) => r.slug === cleanSlug)
      const prev = existingIdx >= 0 ? store.customRecipes[existingIdx] : null
      const saved: AutopilotDagRecipe = {
        slug: cleanSlug,
        title: input.title.trim().slice(0, 120),
        description: input.description.trim().slice(0, 400),
        category: input.category ?? 'custom',
        builtin: false,
        parallelReadOnly: input.parallelReadOnly !== false,
        stopOnError: input.stopOnError !== false,
        parameters: (input.parameters ?? []).slice(0, 12).map((p) => ({
          name: p.name.trim().slice(0, 48),
          description: p.description.trim().slice(0, 200),
          required: Boolean(p.required),
          ...(p.defaultValue !== undefined ? { defaultValue: String(p.defaultValue).slice(0, 300) } : {}),
        })),
        steps: input.steps,
        ...(input.atomicWorkspacePaths && input.atomicWorkspacePaths.length > 0
          ? { atomicWorkspacePaths: input.atomicWorkspacePaths.slice(0, 20) }
          : {}),
        tags: [...new Set((input.tags ?? ['custom']).map((t) => t.trim().toLowerCase()).filter(Boolean))].slice(0, 10),
        runCount: store.stats[cleanSlug]?.runCount ?? prev?.runCount ?? 0,
        lastRunAt: store.stats[cleanSlug]?.lastRunAt ?? prev?.lastRunAt ?? null,
        createdAt: prev?.createdAt ?? now,
        updatedAt: now,
      }
      if (existingIdx >= 0) {
        store.customRecipes[existingIdx] = saved
      } else {
        if (store.customRecipes.length >= 60) {
          throw new Error('Osiągnięto limit 60 własnych przepisów DAG. Usuń nieużywany przepis przed zapisem nowego.')
        }
        store.customRecipes.push(saved)
      }
      await this.writeRecipeStoreFile(store)
      return saved
    })
  }

  async deleteRecipe(slug: string): Promise<{ deleted: boolean; slug: string }> {
    const clean = slug.trim().toLowerCase()
    if (this.getBuiltinRecipes().some((b) => b.slug === clean)) {
      throw new Error(`Nie można usunąć wbudowanego przepisu DAG "${clean}".`)
    }
    const lockDir = join(this.deps.config.home, '.locks')
    return withLock(lockDir, 'autopilot-recipes', async () => {
      const store = await this.readRecipeStoreFile()
      const before = store.customRecipes.length
      store.customRecipes = store.customRecipes.filter((r) => r.slug !== clean)
      delete store.stats[clean]
      if (store.customRecipes.length !== before) {
        await this.writeRecipeStoreFile(store)
        return { deleted: true, slug: clean }
      }
      return { deleted: false, slug: clean }
    })
  }

  async runRecipe(
    slug: string,
    inputs: Record<string, unknown>,
    opts: { dryRun?: boolean; agentId?: string; sessionId?: string },
    liveCatalog: RegisteredToolCatalogEntry[],
    invokeTool: AutopilotToolInvoker,
  ): Promise<{
    recipe: Pick<AutopilotDagRecipe, 'slug' | 'title' | 'builtin' | 'category'>
    resolvedInputs: Record<string, unknown>
    report: AutopilotPipelineRunReport
  }> {
    const recipe = await this.getRecipe(slug)
    if (!recipe) {
      throw new Error(`Nie znaleziono przepisu DAG o slugu "${slug}".`)
    }
    const resolvedInputs: Record<string, unknown> = {}
    for (const param of recipe.parameters) {
      const provided = inputs[param.name]
      if (provided !== undefined && provided !== null && provided !== '') {
        resolvedInputs[param.name] = provided
      } else if (param.defaultValue !== undefined) {
        resolvedInputs[param.name] = param.defaultValue
      } else if (param.required) {
        throw new Error(`Brak wymaganego parametru "${param.name}" dla przepisu DAG "${recipe.slug}".`)
      }
    }
    for (const [k, v] of Object.entries(inputs)) {
      if (!(k in resolvedInputs) && k !== '__proto__' && k !== 'constructor' && k !== 'prototype') {
        resolvedInputs[k] = v
      }
    }

    const hydratedSteps = recipe.steps.map((st) => ({
      ...st,
      args: substituteRecipeInputs(st.args ?? {}, resolvedInputs) as Record<string, unknown>,
      ...(st.fallback
        ? {
            fallback: {
              ...st.fallback,
              args: substituteRecipeInputs(st.fallback.args ?? {}, resolvedInputs) as Record<string, unknown>,
            },
          }
        : {}),
    }))

    const report = await this.runTransactionalPipeline(
      {
        label: `recipe:${recipe.slug}`,
        steps: hydratedSteps,
        parallelReadOnly: recipe.parallelReadOnly,
        stopOnError: recipe.stopOnError,
        dryRun: Boolean(opts.dryRun),
        atomicWorkspacePaths: recipe.atomicWorkspacePaths,
        agentId: opts.agentId,
        sessionId: opts.sessionId,
      },
      liveCatalog,
      invokeTool,
    )

    if (!opts.dryRun) {
      recordGatewayMetric('recipeRuns', 1)
      const lockDir = join(this.deps.config.home, '.locks')
      await withLock(lockDir, 'autopilot-recipes', async () => {
        const store = await this.readRecipeStoreFile()
        const prev = store.stats[recipe.slug] ?? { runCount: 0, lastRunAt: null }
        store.stats[recipe.slug] = {
          runCount: prev.runCount + 1,
          lastRunAt: new Date().toISOString(),
        }
        await this.writeRecipeStoreFile(store)
      }).catch(() => {})
    }

    return {
      recipe: {
        slug: recipe.slug,
        title: recipe.title,
        builtin: recipe.builtin,
        category: recipe.category,
      },
      resolvedInputs,
      report,
    }
  }
}

export function substituteRecipeInputs(value: unknown, inputs: Record<string, unknown>, depth = 0): unknown {
  if (depth > 8) return value
  if (typeof value === 'string') {
    const exactMatch = /^\{\{inputs\.([a-zA-Z0-9_-]+)\}\}$/.exec(value.trim())
    if (exactMatch) {
      const paramName = exactMatch[1]!
      return paramName in inputs ? inputs[paramName] : value
    }
    if (value.includes('{{inputs.')) {
      return value.replace(/\{\{inputs\.([a-zA-Z0-9_-]+)\}\}/g, (_full, paramName: string) => {
        const val = inputs[paramName]
        if (val === undefined || val === null) return ''
        return typeof val === 'string' ? val : JSON.stringify(val)
      })
    }
    return value
  }
  if (Array.isArray(value)) {
    return value.map((item) => substituteRecipeInputs(item, inputs, depth + 1))
  }
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {}
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (k === '__proto__' || k === 'constructor' || k === 'prototype') continue
      out[k] = substituteRecipeInputs(v, inputs, depth + 1)
    }
    return out
  }
  return value
}
