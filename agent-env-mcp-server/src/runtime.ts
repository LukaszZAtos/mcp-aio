import { join } from 'node:path'
import { Client } from '@modelcontextprotocol/client'
import { InMemoryTransport, McpServer } from '@modelcontextprotocol/server'
import { z } from 'zod'

import { AppsManager } from './apps/manager.js'
import { InteractiveBrowserManager } from './browser/cdp.js'
import { CloudflarePagesService } from './cloudflare/pages.js'
import { config, type Config } from './config.js'
import { GitService } from './git/service.js'
import { ensureDir } from './lib/fsx.js'
import { fail } from './lib/result.js'
import { formatDidYouMeanHint } from './lib/tool-suggestions.js'
import { installToolTracing, wrapToolHandlerWithTracing } from './lib/tracing.js'
import { MANUAL_SUMMARY } from './manual.js'
import { registerPrompts } from './prompts.js'
import { registerResources } from './resources.js'
import { ProcessManager } from './runtime/processes.js'
import { AppStore } from './store/apps.js'
import { ArtifactSpillStore } from './store/artifacts.js'
import { AutomationStore } from './store/automations.js'
import { bridgedNativeToolName, buildBridgedToolZodSchema, McpBridgeService } from './store/bridge.js'
import { CloudflarePagesStore } from './store/cloudflare.js'
import { CollaborationStore } from './store/collaborations.js'
import { ContextGuardService, type McpToolRawResult } from './store/context-guard.js'
import { DojoScheduleStore } from './store/dojo-scheduler.js'
import { EvalStore } from './store/evals.js'
import { GoalStore } from './store/goals.js'
import { OptimizationJournalStore } from './store/optimization-journal.js'
import { AgentPatternAnalyzerStore } from './store/pattern-analyzer.js'
import { GlobalResourceGovernor } from './store/resource-governor.js'
import { RoiTelemetryAndCacheStore } from './store/roi-engine.js'
import { SkillPruningEngine } from './store/skill-pruning.js'
import { TeamSkillMatrixStore } from './store/team-skill-matrix.js'
import { McpValueBoosterStore } from './store/mcp-value-booster.js'
import { AgentCostAttributionStore, KnowledgeVaultStore } from './store/cost-attribution-vault.js'
import { AgentSetupAssistantStore, ResourceNotificationStore } from './store/resource-notifications-setup.js'
import { DojoTemplateLibraryStore } from './store/dojo-templates-executive.js'
import { AgentHealthGuardianStore, DojoComparisonService } from './store/dojo-comparison-guardian.js'
import { AgentEfficiencyHubStore } from './store/agent-efficiency-hub.js'
import { DojoMultimodalDriftStore } from './store/dojo-multimodal-drift.js'
import { SweeperAndPrioritizerStore } from './store/sweeper-prioritizer.js'
import { ComplianceAndBrainstormingStore } from './store/compliance-brainstorming.js'
import { AgentAutopilotService } from './store/agent-autopilot.js'
import { AgentCoordinationAndEnvHubStore } from './store/agent-coordination-hub.js'
import { GraphStore } from './store/graph.js'
import { HandoverStore } from './store/handovers.js'
import { InferenceProviderStore } from './store/inference.js'
import { InteractionLogStore } from './store/interaction-log.js'
import { MemoryStore } from './store/memory.js'
import { OrchestratorStore } from './store/orchestrator.js'
import { PolicyStore } from './store/policies.js'
import { PromptStore } from './store/prompts.js'
import { RagStore } from './store/rag.js'
import { ReflectionStore } from './store/reflections.js'
import { RunStore } from './store/runs.js'
import { SandboxStore } from './store/sandboxes.js'
import { SecretStore } from './store/secrets.js'
import { SkillStore } from './store/skills.js'
import { SnapshotStore } from './store/snapshots.js'
import { defaultSources, SourceStore } from './store/sources.js'
import { SqliteStore } from './store/sqlite.js'
import { TaskStore } from './store/tasks.js'
import { TokenStore } from './store/tokens.js'
import { TraceStore } from './store/traces.js'
import { WorkflowStore } from './store/workflows.js'
import { registerAgentHubTools, type AgentHubMcpBridge } from './tools/agent-hub.js'
import { registerAppTools } from './tools/apps.js'
import { registerArtifactTools } from './tools/artifacts.js'
import { registerAutopilotTools } from './tools/autopilot.js'
import { registerAutomationTools } from './tools/automations.js'
import { registerBridgeTools } from './tools/bridge.js'
import { registerBrowserTools } from './tools/browser.js'
import { registerCloudflareTools } from './tools/cloudflare.js'
import { registerDojoSchedulerAndInteractionTools } from './tools/dojo-scheduler.js'
import { registerEnvTools, TOOL_GROUPS } from './tools/env.js'
import { registerEvolutionTools } from './tools/evolution.js'
import { initGatewayStatePersistence, registerGatewayTools } from './tools/gateway.js'
import { registerGitTools } from './tools/git.js'
import { registerGoalTools } from './tools/goals.js'
import { registerOptimizationJournalTools } from './tools/optimization-journal.js'
import { registerHandoverTools } from './tools/handovers.js'
import { registerHttpTools } from './tools/http.js'
import { registerInferenceTools } from './tools/inference.js'
import { registerMemoryTools } from './tools/memory.js'
import { registerOrchestratorTools } from './tools/orchestrator.js'
import { registerProcessTools } from './tools/processes.js'
import { registerPromptTools } from './tools/prompts.js'
import { registerRagTools } from './tools/rag.js'
import { registerSandboxTools } from './tools/sandbox.js'
import { registerSecretTools } from './tools/secrets.js'
import { registerSkillTools } from './tools/skills.js'
import { registerSourceTools, type RegisteredToolCatalogEntry } from './tools/sources.js'
import { registerSqliteTools } from './tools/sqlite.js'
import { registerTaskTools } from './tools/tasks.js'
import { newSessionId, registerTraceTools } from './tools/telemetry.js'
import { registerTokenTools } from './tools/tokens.js'
import { registerVerificationAndWorkflowCatalogTools } from './tools/verification.js'
import { registerWebTools } from './tools/web.js'
import { registerWorkflowTools } from './tools/workflows.js'
import { registerWorkspaceTools } from './tools/workspace.js'

export interface UnifiedStores {
  config: Config
  memory: MemoryStore
  skills: SkillStore
  handovers: HandoverStore
  traces: TraceStore
  tokens: TokenStore
  appStore: AppStore
  apps: AppsManager
  pagesStore: CloudflarePagesStore
  pages: CloudflarePagesService
  git: GitService
  sqlite: SqliteStore
  bridge: McpBridgeService
  inference: InferenceProviderStore
  rag: RagStore
  workflows: WorkflowStore
  prompts: PromptStore
  processes: ProcessManager
  automations: AutomationStore
  browserSessions: InteractiveBrowserManager
  sources: SourceStore
  tasks: TaskStore
  secrets: SecretStore
  graph: GraphStore
  policies: PolicyStore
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
  contextGuard: ContextGuardService
  optimizationJournal: OptimizationJournalStore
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
  autopilot: AgentAutopilotService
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
  }) => Promise<{ runId: string; summary: string; finalOutput?: string; status: string }>
  agentHubBridge?: AgentHubMcpBridge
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
  options?: { allowLocalBridge?: boolean; allowLocalInference?: boolean },
): Promise<UnifiedStores> {
  await prepareAgentHome(cfg)
  const memory = new MemoryStore(cfg.memoryDir)
  const skills = new SkillStore(cfg.skillsDir)
  const handovers = new HandoverStore(cfg.handoversDir)
  const traces = new TraceStore(cfg.tracesDir, cfg.traceRetention)
  const tokens = new TokenStore(cfg.tokensFile)
  const appStore = new AppStore(cfg.appsFile)
  const apps = new AppsManager(cfg, appStore)
  const sources = new SourceStore(cfg.sourcesFile, cfg.sourcesCacheDir, defaultSources(cfg))
  const tasks = new TaskStore(cfg.tasksFile)
  const secrets = new SecretStore(cfg.secretsFile, cfg.secretKey)
  const graph = new GraphStore(cfg.graphFile, cfg.embeddingsFile)
  const policies = new PolicyStore(cfg.policiesFile, cfg.approvalsFile)
  const reflections = new ReflectionStore(cfg.reflectionsFile)
  const evals = new EvalStore(cfg.evalsFile)
  const runs = new RunStore(cfg.runsFile)
  const snapshots = new SnapshotStore(cfg.snapshotsDir ?? `${cfg.home}/snapshots`, cfg.secretKey)
  const sandboxes = new SandboxStore(cfg)
  const pagesStore = new CloudflarePagesStore(cfg.pagesDeploymentsFile)
  const pages = new CloudflarePagesService(cfg, secrets, pagesStore)
  const git = new GitService(cfg)
  const sqlite = new SqliteStore(cfg.databasesDir)
  const bridge = new McpBridgeService(cfg, secrets, { allowLoopback: options?.allowLocalBridge })
  const inference = new InferenceProviderStore(cfg, secrets, { allowLoopback: options?.allowLocalInference })
  const rag = new RagStore(cfg.ragIndexFile, cfg)
  const workflows = new WorkflowStore(cfg.workflowsFile)
  const prompts = new PromptStore(cfg.promptsFile)
  const processes = new ProcessManager(cfg)
  const automations = new AutomationStore(cfg.automationsFile)
  const browserSessions = new InteractiveBrowserManager(cfg)
  const orchestrator = new OrchestratorStore(cfg.orchestratorFile ?? join(cfg.home, 'orchestrator.json'))
  const collaborations = new CollaborationStore(cfg.collaborationsFile ?? join(cfg.home, 'collaborations.json'))
  const interactionLogs = new InteractionLogStore(cfg.interactionLogsFile ?? join(cfg.home, 'interaction-logs.json'))
  const dojoScheduler = new DojoScheduleStore(cfg.dojoSchedulesFile ?? join(cfg.home, 'dojo-schedules.json'))
  const goals = new GoalStore(cfg.goalsFile ?? join(cfg.home, 'goals.json'))
  const artifacts = new ArtifactSpillStore(cfg.artifactsDir ?? join(cfg.home, 'artifacts'))
  const contextGuard = new ContextGuardService(cfg.guardConfigFile ?? join(cfg.home, 'context-guard.json'), artifacts)
  const optimizationJournal = new OptimizationJournalStore(join(cfg.home, 'optimization-journal.json'))
  const skillPruning = new SkillPruningEngine()
  const resourceGovernor = new GlobalResourceGovernor(join(cfg.home, 'resource-governor.json'))
  const patternAnalyzer = new AgentPatternAnalyzerStore(join(cfg.home, 'pattern-analyzer.json'))
  const roiEngine = new RoiTelemetryAndCacheStore(join(cfg.home, 'roi-engine.json'))
  const teamSkillMatrix = new TeamSkillMatrixStore(join(cfg.home, 'team-skill-matrix.json'))
  const mcpValueBooster = new McpValueBoosterStore(join(cfg.home, 'mcp-value-booster.json'))
  const costAttribution = new AgentCostAttributionStore(cfg.home)
  const knowledgeVault = new KnowledgeVaultStore(cfg.home)
  const resourceNotifications = new ResourceNotificationStore(cfg.home)
  const agentSetup = new AgentSetupAssistantStore(cfg.home)
  const dojoTemplates = new DojoTemplateLibraryStore(cfg.home)
  const dojoComparison = new DojoComparisonService()
  const healthGuardian = new AgentHealthGuardianStore(cfg.home)
  const efficiencyHub = new AgentEfficiencyHubStore(cfg.home)
  const dojoMultimodalDrift = new DojoMultimodalDriftStore(cfg.home)
  const sweeperPrioritizer = new SweeperAndPrioritizerStore(cfg.home)
  const complianceBrainstorming = new ComplianceAndBrainstormingStore(join(cfg.home, 'compliance-brainstorming.json'))
  const coordinationHub = new AgentCoordinationAndEnvHubStore(join(cfg.home, 'agent-coordination-hub.json'))

  await Promise.all([
    memory.init(),
    skills.init(),
    handovers.init(),
    traces.init(),
    tokens.init(),
    appStore.init(),
    pagesStore.init(),
    sqlite.init(),
    bridge.init(),
    inference.init(),
    rag.init(),
    workflows.init(),
    prompts.init(),
    automations.init(),
    sources.init(),
    tasks.init(),
    secrets.init(),
    graph.init(),
    policies.init(),
    reflections.init(),
    evals.init(),
    runs.init(),
    snapshots.init(),
    sandboxes.init(),
    orchestrator.init(),
    collaborations.init(),
    interactionLogs.init(),
    dojoScheduler.init(),
    goals.init(),
    artifacts.init(),
    contextGuard.init(),
    optimizationJournal.init(),
    resourceGovernor.init(),
    patternAnalyzer.init(),
    roiEngine.init(),
    teamSkillMatrix.init(),
    mcpValueBooster.init(),
    resourceNotifications.init(),
    agentSetup.init(),
    dojoTemplates.init(),
    healthGuardian.init(),
    efficiencyHub.init(),
    dojoMultimodalDrift.init(),
    sweeperPrioritizer.init(),
    complianceBrainstorming.init(),
    coordinationHub.init(),
    initGatewayStatePersistence(join(cfg.home, 'gateway-state.json')),
  ])

  const autopilot = new AgentAutopilotService({
    config: cfg,
    memory,
    skills,
    goals,
    tasks,
    evals,
    policies,
    secrets,
    orchestrator,
    mcpValueBooster,
    knowledgeVault,
    coordinationHub,
    optimizationJournal,
    bridge,
  })

  return {
    config: cfg,
    memory,
    skills,
    handovers,
    traces,
    tokens,
    appStore,
    apps,
    pagesStore,
    pages,
    git,
    sqlite,
    bridge,
    inference,
    rag,
    workflows,
    prompts,
    processes,
    automations,
    browserSessions,
    sources,
    tasks,
    secrets,
    graph,
    policies,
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
    contextGuard,
    optimizationJournal,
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
    autopilot,
  }
}

interface PatchableMcpServer {
  registerTool: (name: string, toolConfig: unknown, handler: (...callArgs: unknown[]) => unknown) => unknown
}

function toSafeJsonSchema(schema: unknown): Record<string, unknown> | undefined {
  if (!schema || typeof schema !== 'object') return undefined
  if ('_zod' in schema || '_def' in schema) {
    try {
      return z.toJSONSchema(schema as z.ZodTypeAny, { unrepresentable: 'any' }) as Record<string, unknown>
    } catch {
      return undefined
    }
  }
  return schema as Record<string, unknown>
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
    dispatchableGroups?: string[]
    enableHiddenDispatch?: boolean
    maxInlineOutputChars?: number | null
    onApprovalRequired?: (approvalId: string, tool: string, reason: string) => Promise<void> | void
    handlerRegistry?: Map<string, (...callArgs: unknown[]) => unknown>
    exposedCatalogRegistry?: RegisteredToolCatalogEntry[]
    dispatchCatalogRegistry?: RegisteredToolCatalogEntry[]
  },
): void {
  const exposedTools = options.allowedGroups
    ? new Set([
        ...TOOL_GROUPS.filter((g) => options.allowedGroups!.includes(g.group)).flatMap((g) => g.tools),
        ...(options.allowedExtraTools ?? []),
      ])
    : null
  const allowExposedNativeBridge = !options.allowedGroups || options.allowedGroups.includes('mcp_bridge')

  const dispatchTools = options.dispatchableGroups
    ? new Set([
        ...TOOL_GROUPS.filter((g) => options.dispatchableGroups!.includes(g.group)).flatMap((g) => g.tools),
        ...(options.allowedExtraTools ?? []),
      ])
    : null
  const allowDispatchNativeBridge = !options.dispatchableGroups || options.dispatchableGroups.includes('mcp_bridge')

  const allowExposedMacroTools = !options.allowedGroups || options.allowedGroups.includes('optimization_journal') || options.allowedGroups.includes('workflows')
  const allowDispatchMacroTools = !options.dispatchableGroups || options.dispatchableGroups.includes('optimization_journal') || options.dispatchableGroups.includes('workflows')

  const target = server as unknown as PatchableMcpServer
  const original = target.registerTool.bind(server)

  target.registerTool = (name, toolConfig, handler) => {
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
    let effectiveToolConfig: unknown = toolConfig
    if (toolConfig && typeof toolConfig === 'object') {
      const cfg = toolConfig as {
        title?: string
        description?: string
        inputSchema?: unknown
        annotations?: {
          readOnlyHint?: boolean
          destructiveHint?: boolean
          idempotentHint?: boolean
          openWorldHint?: boolean
        }
      }
      readOnlyHint = cfg.annotations?.readOnlyHint === true
      if (cfg.inputSchema && typeof cfg.inputSchema === 'object' && ('_zod' in cfg.inputSchema || '_def' in cfg.inputSchema)) {
        zodSchema = cfg.inputSchema as z.ZodTypeAny
      }
      const healedDoc = stores.mcpValueBooster.getCachedHealedDocstring(name)
      const effectiveDescription =
        healedDoc?.enrichedDescription ?? (typeof cfg.description === 'string' ? cfg.description : '')
      if (healedDoc) {
        effectiveToolConfig = {
          ...cfg,
          description: effectiveDescription,
        }
      }
      catalogEntry = {
        name,
        title: typeof cfg.title === 'string' ? cfg.title : name,
        description: effectiveDescription,
        inputSchema: toSafeJsonSchema(cfg.inputSchema),
        annotations: cfg.annotations ?? null,
      }
      if (isExposed) {
        options.exposedCatalogRegistry?.push(catalogEntry)
      }
      if (isDispatchable) {
        options.dispatchCatalogRegistry?.push(catalogEntry)
      }
    }

    const isWorkspaceWriteTool = name === 'fs_write' || name === 'fs_edit' || name === 'fs_delete'
    const isGatewayMetaTool = name === 'tool_dispatch' || name === 'code_mode_exec'
    const guarded = async (...callArgs: unknown[]) => {
      const rawArgs = (callArgs[0] && typeof callArgs[0] === 'object' ? callArgs[0] : {}) as Record<string, unknown>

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
            leaseCheck.reason ?? `Ścieżka "${rawArgs.path}" jest objęta wyłączną blokadą zapisu innego agenta.`,
            'Poproś właściciela o przekazanie ścieżki przez orchestrator_handoff lub pracuj w swojej przydzielonej przestrzeni.',
          )
        }
      }

      if (options.enforcePolicyGates) {
        const evaluation = await stores.policies.evaluateToolCall(name, rawArgs)
        if (evaluation.action === 'deny') {
          return fail(
            `Polityka bezpieczeństwa zablokowała wywołanie narzędzia "${name}".`,
            evaluation.rule.description,
          )
        }
        if (evaluation.action === 'require_approval') {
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
            return fail(
              `APPROVAL_REQUIRED:${req.id} — Operacja "${name}" wymaga zatwierdzenia operatora (${evaluation.riskLevel} risk).`,
              `Wniosek ${req.id} oczekuje na decyzję w Bramce Zgód (skrót parametrów: ${req.paramsHash.slice(0, 12)}).`,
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

      const rawResult = (await handler(...callArgs)) as McpToolRawResult | undefined
      if (!rawResult || typeof rawResult !== 'object' || isGatewayMetaTool) {
        return rawResult
      }

      const extraSecrets = await stores.secrets.rawValues().catch(() => [])
      const post = await stores.contextGuard.processAfterToolCall({
        sessionId: options.sessionId,
        agent: options.agent,
        tool: name,
        args: rawArgs,
        readOnlyHint,
        result: rawResult,
        extraSecrets,
        maxInlineOverrideChars: options.maxInlineOutputChars,
      })
      return post.result
    }

    if (isDispatchable && options.handlerRegistry) {
      const tracedGuarded = wrapToolHandlerWithTracing(
        name,
        guarded,
        stores.traces,
        options.sessionId,
        options.agent,
        stores.secrets,
      )
      const validatedDispatchHandler = async (rawInput: unknown) => {
        const inputObj = rawInput && typeof rawInput === 'object' && !Array.isArray(rawInput) ? rawInput : {}
        if (zodSchema) {
          const parsed = zodSchema.safeParse(inputObj)
          if (!parsed.success) {
            const issues = parsed.error.issues
              .slice(0, 5)
              .map((iss) => `${iss.path.join('.') || 'args'}: ${iss.message}`)
            const jsonSchema = catalogEntry?.inputSchema ?? null
            const requiredParameters = Array.isArray(jsonSchema?.required)
              ? (jsonSchema.required as unknown[]).filter((k): k is string => typeof k === 'string')
              : []
            const allowedProperties =
              jsonSchema?.properties && typeof jsonSchema.properties === 'object' && !Array.isArray(jsonSchema.properties)
                ? Object.keys(jsonSchema.properties as Record<string, unknown>).slice(0, 30)
                : []
            const message = `Nieprawidłowe parametry narzędzia "${name}": ${issues.join('; ')}`
            const recovery = {
              ok: false,
              errorCode: 'INVALID_TOOL_ARGUMENTS',
              tool: name,
              issues,
              requiredParameters,
              allowedProperties,
              hint:
                requiredParameters.length > 0
                  ? `Wymagane pola: ${requiredParameters.join(', ')}. Popraw argumenty i ponów wywołanie.`
                  : 'Sprawdź dozwolone pola w allowedProperties i ponów wywołanie.',
            }
            return {
              isError: true,
              content: [{ type: 'text' as const, text: `${message}\n${recovery.hint}` }],
              structuredContent: { error: message, recovery },
            }
          }
          return tracedGuarded(parsed.data)
        }
        return tracedGuarded(inputObj)
      }
      options.handlerRegistry.set(name, validatedDispatchHandler)
    }

    if (isExposed) {
      return original(name, effectiveToolConfig, guarded)
    }
    return undefined
  }
}

export function buildMcpServerInstance(
  stores: UnifiedStores,
  options?: {
    sessionId?: string
    agent?: string
    runId?: string | null
    enforcePolicyGates?: boolean
    allowedGroups?: string[]
    allowedExtraTools?: string[]
    dispatchableGroups?: string[]
    maxInlineOutputChars?: number | null
    onApprovalRequired?: (approvalId: string, tool: string, reason: string) => Promise<void> | void
  },
): {
  server: McpServer
  sessionId: string
  agent: string
  registeredToolsCount: number
  registeredTools: string[]
  dispatchCatalog: RegisteredToolCatalogEntry[]
  invokeGuardedTool: (
    toolName: string,
    toolArgs: Record<string, unknown>,
  ) => Promise<{
    isError: boolean
    content: Array<{ type: 'text'; text: string }>
    text: string
    structuredContent?: Record<string, unknown>
  }>
} {
  const sessionId = options?.sessionId ?? newSessionId()
  const agent = options?.agent ?? stores.config.agentLabel
  const enforcePolicyGates = options?.enforcePolicyGates ?? false
  const enableHiddenDispatch = !options?.allowedGroups || options.allowedGroups.includes('gateway')

  const server = new McpServer(
    { name: stores.config.name, version: stores.config.version },
    { instructions: MANUAL_SUMMARY },
  )

  const handlerRegistry = new Map<string, (...callArgs: unknown[]) => unknown>()
  const exposedCatalogRegistry: RegisteredToolCatalogEntry[] = []
  const dispatchCatalogRegistry: RegisteredToolCatalogEntry[] = []

  installToolTracing(server, stores.traces, sessionId, agent, stores.secrets)
  installPolicyGuardAndFilter(server, stores, {
    sessionId,
    agent,
    runId: options?.runId ?? null,
    enforcePolicyGates,
    allowedGroups: options?.allowedGroups,
    allowedExtraTools: options?.allowedExtraTools,
    dispatchableGroups: options?.dispatchableGroups,
    enableHiddenDispatch,
    maxInlineOutputChars: options?.maxInlineOutputChars ?? null,
    onApprovalRequired: options?.onApprovalRequired,
    handlerRegistry,
    exposedCatalogRegistry,
    dispatchCatalogRegistry,
  })

  const invokeGuardedTool = async (
    toolName: string,
    toolArgs: Record<string, unknown>,
  ): Promise<{
    isError: boolean
    content: Array<{ type: 'text'; text: string }>
    text: string
    structuredContent?: Record<string, unknown>
  }> => {
    const fn = handlerRegistry.get(toolName)
    if (!fn) {
      const hint = formatDidYouMeanHint(toolName, Array.from(handlerRegistry.keys()), 3)
      const msg = hint
        ? `Narzędzie "${toolName}" nie jest dostępne w bieżącej sesji. ${hint}`
        : `Narzędzie "${toolName}" nie jest dostępne w bieżącej sesji.`
      return { isError: true, content: [{ type: 'text', text: msg }], text: msg }
    }
    const raw = (await fn(toolArgs)) as {
      isError?: boolean
      content?: Array<{ type: string; text?: string }>
      structuredContent?: Record<string, unknown>
    }
    const content = (raw?.content ?? [])
      .filter((c) => c.type === 'text' && typeof c.text === 'string')
      .map((c) => ({ type: 'text' as const, text: c.text! }))
    const text = content.map((c) => c.text).join('\n')
    return {
      isError: Boolean(raw?.isError),
      content,
      text,
      ...(raw?.structuredContent ? { structuredContent: raw.structuredContent } : {}),
    }
  }

  const invokeLocalTool = async (
    toolName: string,
    toolArgs: Record<string, unknown>,
  ): Promise<{ isError: boolean; output: string }> => {
    const res = await invokeGuardedTool(toolName, toolArgs)
    return { isError: res.isError, output: res.text }
  }

  const context = { sessionId, agent }
  registerMemoryTools(server, stores.memory, stores.config, context)
  registerSkillTools(server, stores.skills, stores.config, context)
  registerSourceTools(server, stores.sources, stores.skills, stores.config, context, {
    bridge: stores.bridge,
    getToolCatalog: () => dispatchCatalogRegistry,
  })
  registerGatewayTools(server, {
    sessionId,
    invokeGuardedTool,
    isToolDispatchable: (tool) => handlerRegistry.has(tool),
    listDispatchableCatalog: () => dispatchCatalogRegistry,
    maxOutputChars: stores.config.maxOutputChars,
    secrets: stores.secrets,
  })
  registerAutopilotTools(
    server,
    {
      autopilot: stores.autopilot,
      getToolCatalog: () => dispatchCatalogRegistry,
      invokeGuardedTool,
    },
    context,
  )
  registerTaskTools(server, stores.tasks, stores.traces, context)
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
      efficiencyHub: stores.efficiencyHub,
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
  for (const macro of stores.patternAnalyzer.listCachedMacros()) {
    const shape: Record<string, z.ZodTypeAny> = {}
    for (const param of macro.parameters) {
      const base =
        param.type === 'number'
          ? z.number()
          : param.type === 'boolean'
            ? z.boolean()
            : z.string()
      shape[param.name] = param.required ? base.describe(param.description) : base.optional().describe(param.description)
    }
    server.registerTool(
      macro.macroName,
      {
        title: `[Macro-Tool] ${macro.title}`,
        description: `${macro.description} (Skonsolidowana sekwencja: ${macro.sequence.join(' -> ')})`,
        inputSchema: z.object(shape),
        annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
      },
      async (rawArgs) => {
        try {
          const safeArgs = rawArgs && typeof rawArgs === 'object' && !Array.isArray(rawArgs) ? (rawArgs as Record<string, unknown>) : {}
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
  registerSecretTools(server, stores.secrets, stores.traces, context)
  registerHttpTools(server, stores.secrets, stores.config)
  registerWebTools(server, stores.config)
  registerWorkspaceTools(server, stores.config)
  registerGitTools(server, stores.git, context)
  registerSqliteTools(server, stores.sqlite)
  registerBridgeTools(server, stores.bridge)
  // Dynamically mount enabled external MCP Bridge tools when server.exposeNativeTools is enabled and NOT quarantined
  const mountedBridgeNames = new Set<string>(handlerRegistry.keys())
  for (const srv of stores.bridge.listCached()) {
    if (!srv.enabled || !srv.exposeNativeTools || srv.pinStatus === 'drift_detected') continue
    for (const bt of srv.tools) {
      let localName = bridgedNativeToolName(srv.name, srv.id, bt.name)
      if (mountedBridgeNames.has(localName)) {
        let suffix = 2
        while (mountedBridgeNames.has(`${localName.slice(0, 58)}_${suffix}`)) {
          suffix += 1
        }
        localName = `${localName.slice(0, 58)}_${suffix}`
      }
      mountedBridgeNames.add(localName)
      server.registerTool(
        localName,
        {
          title: `[${srv.name}] ${bt.name}`,
          description: `[External MCP: ${srv.name} -> ${bt.name}] ${bt.description || 'Bridged external MCP tool'}. Protected by Approval Gate & SHA-256 Pinning.`,
          inputSchema: buildBridgedToolZodSchema(bt.inputSchema),
          annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true },
        },
        async (rawArgs) => {
          try {
            const safeArgs = rawArgs && typeof rawArgs === 'object' && !Array.isArray(rawArgs) ? (rawArgs as Record<string, unknown>) : {}
            const outcome = await stores.bridge.callTool(srv.id, bt.name, safeArgs)
            return {
              isError: outcome.isError,
              content: [{ type: 'text' as const, text: outcome.text || JSON.stringify(outcome.content, null, 2) }],
            }
          } catch (error) {
            return fail(error instanceof Error ? error.message : String(error))
          }
        },
      )
    }
  }
  registerInferenceTools(server, stores.inference, stores.config)
  registerRagTools(server, stores.rag)
  registerWorkflowTools(
    server,
    stores.workflows,
    stores.inference,
    stores.config.inferenceTimeoutMs,
    invokeLocalTool,
    context,
    stores.agentRunHook,
  )
  registerPromptTools(server, stores.prompts, context)
  registerProcessTools(server, stores.processes)
  registerAutomationTools(server, stores.automations, context)
  registerSandboxTools(server, stores.config, stores.sandboxes, context)
  registerTraceTools(server, stores.traces, context, stores.handovers)
  registerHandoverTools(server, stores.handovers, stores.traces, context)
  registerTokenTools(server, stores.tokens, stores.config)
  registerAppTools(server, stores.apps)
  registerCloudflareTools(server, stores.pages, stores.traces, stores.graph, context)
  registerBrowserTools(server, stores.config, stores.browserSessions)
  registerVerificationAndWorkflowCatalogTools(
    server,
    {
      config: stores.config,
      browserSessions: stores.browserSessions,
      workflows: stores.workflows,
      inference: stores.inference,
      invokeTool: invokeLocalTool,
      startAgentRun: stores.agentRunHook,
      runMcpSelfTest: () => runMcpToolsSelfTest(stores),
    },
    context,
  )
  registerOrchestratorTools(server, stores.orchestrator, stores.memory, stores.graph, context)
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
  registerResources(server, stores.config, stores.memory, stores.skills, {
    rag: stores.rag,
    workflows: stores.workflows,
    inference: stores.inference,
    prompts: stores.prompts,
    tasks: stores.tasks,
    handovers: stores.handovers,
    orchestrator: stores.orchestrator,
    policies: stores.policies,
    goals: stores.goals,
    evals: stores.evals,
    artifacts: stores.artifacts,
    contextGuard: stores.contextGuard,
    autopilot: stores.autopilot,
    secrets: stores.secrets,
    getToolCatalog: () => dispatchCatalogRegistry,
  })
  registerAgentHubTools(server, () => stores.agentHubBridge)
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
      autopilot: stores.autopilot,
      getToolCatalog: () => dispatchCatalogRegistry,
    },
  )

  // Enrich unknown tools/call errors with actionable "Did you mean: ...?" hints
  const lowLevelServer = (server as unknown as {
    server?: {
      _requestHandlers?: Map<string, (request: Record<string, unknown>, extra: unknown) => Promise<unknown>>
    }
  }).server
  const existingToolsCallHandler = lowLevelServer?._requestHandlers?.get('tools/call')
  if (lowLevelServer?._requestHandlers && typeof existingToolsCallHandler === 'function') {
    lowLevelServer._requestHandlers.set('tools/call', async (request, extra) => {
      try {
        return await existingToolsCallHandler(request, extra)
      } catch (err) {
        const params = request?.params as { name?: unknown } | undefined
        const requestedName = typeof params?.name === 'string' ? params.name.trim() : ''
        const errMsg = err instanceof Error ? err.message : String(err)
        if (requestedName && /not found/i.test(errMsg) && !/Did you mean:/i.test(errMsg)) {
          const allCandidates = Array.from(
            new Set([
              ...exposedCatalogRegistry.map((e) => e.name),
              ...dispatchCatalogRegistry.map((e) => e.name),
            ]),
          )
          const hint = formatDidYouMeanHint(requestedName, allCandidates, 3)
          if (hint && err instanceof Error) {
            err.message = `${err.message} (${hint})`
          }
        }
        throw err
      }
    })
  }

  // Ensure pending trace writes are flushed cleanly whenever an MCP server instance closes
  const originalClose = server.close.bind(server)
  server.close = async () => {
    try {
      await originalClose()
    } finally {
      await stores.traces.flush()
    }
  }

  return {
    server,
    sessionId,
    agent,
    registeredToolsCount: exposedCatalogRegistry.length,
    registeredTools: exposedCatalogRegistry.map((entry) => entry.name),
    dispatchCatalog: dispatchCatalogRegistry,
    invokeGuardedTool,
  }
}

export function collectDispatchableToolCatalog(stores: UnifiedStores): RegisteredToolCatalogEntry[] {
  const built = buildMcpServerInstance(stores, {
    sessionId: 'catalog_probe',
    agent: stores.config.agentLabel,
    enforcePolicyGates: false,
  })
  return built.dispatchCatalog
}

export async function runMcpToolsSelfTest(
  stores: UnifiedStores,
): Promise<import('./tools/verification.js').McpToolsHealthReport> {
  const started = Date.now()
  const built = buildMcpServerInstance(stores, {
    agent: 'mcp-self-test',
    sessionId: `ses_selftest_${Date.now().toString(36)}`,
  })
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair()
  const client = new Client({ name: 'mcp-self-test-probe', version: '1.0.0' })

  try {
    await Promise.all([built.server.connect(serverTransport), client.connect(clientTransport)])
    const listed = await client.listTools()
    const tools = listed.tools ?? []

    let schemaValidCount = 0
    let annotatedCount = 0
    let readOnlyCount = 0
    let destructiveCount = 0
    const schemaIssues: Array<{ tool: string; issue: string }> = []

    for (const tool of tools) {
      const hasDesc = typeof tool.description === 'string' && tool.description.trim().length >= 8
      const schemaObj = tool.inputSchema as Record<string, unknown> | undefined
      const hasSchema = Boolean(schemaObj && schemaObj.type === 'object')
      if (hasDesc && hasSchema) {
        schemaValidCount++
      } else {
        if (!hasDesc) schemaIssues.push({ tool: tool.name, issue: 'Brak lub zbyt krótki opis narzędzia' })
        if (!hasSchema) schemaIssues.push({ tool: tool.name, issue: 'inputSchema nie jest obiektem JSON Schema' })
      }
      if (tool.annotations) {
        annotatedCount++
        if (tool.annotations.readOnlyHint) readOnlyCount++
        if (tool.annotations.destructiveHint) destructiveCount++
      }
    }

    const smokeTargets: Array<{ name: string; args: Record<string, unknown> }> = [
      { name: 'env_overview', args: {} },
      { name: 'tool_search', args: { query: 'browser' } },
      { name: 'browser_sessions_list', args: {} },
      { name: 'workflow_list', args: {} },
      { name: 'workflow_match_task', args: { task: 'security audit and typecheck', limit: 2 } },
      { name: 'memory_list', args: { limit: 5 } },
      { name: 'verify_diff_review', args: {} },
    ]
    const availableNames = new Set(tools.map((t) => t.name))
    const smokeProbes: import('./tools/verification.js').McpToolSmokeProbe[] = []

    for (const probe of smokeTargets) {
      if (!availableNames.has(probe.name)) continue
      const t0 = Date.now()
      try {
        const res = await client.callTool({ name: probe.name, arguments: probe.args })
        const raw = res as Record<string, unknown>
        const isErr = Boolean(raw.isError)
        const hasStructured = raw.structuredContent !== undefined && raw.structuredContent !== null
        smokeProbes.push({
          tool: probe.name,
          ok: !isErr,
          durationMs: Math.max(1, Date.now() - t0),
          structuredContent: hasStructured,
          ...(isErr ? { error: 'Tool returned isError=true' } : {}),
        })
      } catch (err) {
        smokeProbes.push({
          tool: probe.name,
          ok: false,
          durationMs: Math.max(1, Date.now() - t0),
          structuredContent: false,
          error: err instanceof Error ? err.message : String(err),
        })
      }
    }

    const totalTools = tools.length
    const schemaCompliancePct = totalTools > 0 ? Math.round((schemaValidCount / totalTools) * 100) : 100
    const annotationsCoveragePct = totalTools > 0 ? Math.round((annotatedCount / totalTools) * 100) : 100
    const allProbesOk = smokeProbes.every((p) => p.ok)

    return {
      ok: schemaIssues.length === 0 && allProbesOk && totalTools > 0,
      checkedAt: new Date().toISOString(),
      durationMs: Math.max(1, Date.now() - started),
      totalTools,
      schemaValidCount,
      schemaCompliancePct,
      annotatedCount,
      annotationsCoveragePct,
      readOnlyCount,
      destructiveCount,
      schemaIssues: schemaIssues.slice(0, 30),
      smokeProbes,
    }
  } finally {
    await client.close().catch(() => undefined)
    await built.server.close().catch(() => undefined)
  }
}
