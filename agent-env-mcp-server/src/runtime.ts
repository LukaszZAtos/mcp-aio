import { join } from 'node:path'
import { McpServer } from '@modelcontextprotocol/server'
import { z } from 'zod'

import { AppsManager } from './apps/manager.js'
import { InteractiveBrowserManager } from './browser/cdp.js'
import { CloudflarePagesService } from './cloudflare/pages.js'
import { config, type Config } from './config.js'
import { GitService } from './git/service.js'
import { ensureDir } from './lib/fsx.js'
import { fail } from './lib/result.js'
import { installToolTracing } from './lib/tracing.js'
import { MANUAL_SUMMARY } from './manual.js'
import { registerPrompts } from './prompts.js'
import { registerResources } from './resources.js'
import { ProcessManager } from './runtime/processes.js'
import { AppStore } from './store/apps.js'
import { AutomationStore } from './store/automations.js'
import { bridgedNativeToolName, buildBridgedToolZodSchema, McpBridgeService } from './store/bridge.js'
import { CloudflarePagesStore } from './store/cloudflare.js'
import { CollaborationStore } from './store/collaborations.js'
import { DojoScheduleStore } from './store/dojo-scheduler.js'
import { EvalStore } from './store/evals.js'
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
import { registerAppTools } from './tools/apps.js'
import { registerAutomationTools } from './tools/automations.js'
import { registerBridgeTools } from './tools/bridge.js'
import { registerBrowserTools } from './tools/browser.js'
import { registerCloudflareTools } from './tools/cloudflare.js'
import { registerDojoSchedulerAndInteractionTools } from './tools/dojo-scheduler.js'
import { registerEnvTools, TOOL_GROUPS } from './tools/env.js'
import { registerEvolutionTools } from './tools/evolution.js'
import { registerGitTools } from './tools/git.js'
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
  ])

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
    onApprovalRequired?: (approvalId: string, tool: string, reason: string) => Promise<void> | void
    handlerRegistry?: Map<string, (...callArgs: unknown[]) => unknown>
    catalogRegistry?: RegisteredToolCatalogEntry[]
  },
): void {
  const allowedTools = options.allowedGroups
    ? new Set(
        TOOL_GROUPS.filter((g) => options.allowedGroups!.includes(g.group)).flatMap((g) => g.tools),
      )
    : null
  const allowNativeBridge = !options.allowedGroups || options.allowedGroups.includes('mcp_bridge')

  const target = server as unknown as PatchableMcpServer
  const original = target.registerTool.bind(server)

  target.registerTool = (name, toolConfig, handler) => {
    const isNativeBridgeTool = name.startsWith('bridge_')
    if (allowedTools && !allowedTools.has(name) && !(isNativeBridgeTool && allowNativeBridge)) {
      return undefined
    }

    if (options.catalogRegistry && toolConfig && typeof toolConfig === 'object') {
      const cfg = toolConfig as { title?: string; description?: string; inputSchema?: unknown }
      options.catalogRegistry.push({
        name,
        title: typeof cfg.title === 'string' ? cfg.title : name,
        description: typeof cfg.description === 'string' ? cfg.description : '',
        inputSchema: toSafeJsonSchema(cfg.inputSchema),
      })
    }

    const isWorkspaceWriteTool = name === 'fs_write' || name === 'fs_edit' || name === 'fs_delete'
    if (!options.enforcePolicyGates && !isWorkspaceWriteTool) {
      options.handlerRegistry?.set(name, handler)
      return original(name, toolConfig, handler)
    }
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
      return handler(...callArgs)
    }
    options.handlerRegistry?.set(name, guarded)
    return original(name, toolConfig, guarded)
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
    onApprovalRequired?: (approvalId: string, tool: string, reason: string) => Promise<void> | void
  },
): { server: McpServer; sessionId: string; agent: string; registeredToolsCount: number; registeredTools: string[] } {
  const sessionId = options?.sessionId ?? newSessionId()
  const agent = options?.agent ?? stores.config.agentLabel
  const enforcePolicyGates = options?.enforcePolicyGates ?? false

  const server = new McpServer(
    { name: stores.config.name, version: stores.config.version },
    { instructions: MANUAL_SUMMARY },
  )

  const handlerRegistry = new Map<string, (...callArgs: unknown[]) => unknown>()
  const catalogRegistry: RegisteredToolCatalogEntry[] = []

  installToolTracing(server, stores.traces, sessionId, agent, stores.secrets)
  installPolicyGuardAndFilter(server, stores, {
    sessionId,
    agent,
    runId: options?.runId ?? null,
    enforcePolicyGates,
    allowedGroups: options?.allowedGroups,
    onApprovalRequired: options?.onApprovalRequired,
    handlerRegistry,
    catalogRegistry,
  })

  const invokeLocalTool = async (
    toolName: string,
    toolArgs: Record<string, unknown>,
  ): Promise<{ isError: boolean; output: string }> => {
    const fn = handlerRegistry.get(toolName)
    if (!fn) {
      return { isError: true, output: `Narzędzie "${toolName}" nie jest dostępne w bieżącej sesji.` }
    }
    const raw = (await fn(toolArgs)) as { isError?: boolean; content?: Array<{ type: string; text?: string }> }
    const text = (raw?.content ?? [])
      .filter((c) => c.type === 'text' && typeof c.text === 'string')
      .map((c) => c.text!)
      .join('\n')
    return { isError: Boolean(raw?.isError), output: text }
  }

  const context = { sessionId, agent }
  registerMemoryTools(server, stores.memory, stores.config, context)
  registerSkillTools(server, stores.skills, stores.config, context)
  registerSourceTools(server, stores.sources, stores.skills, stores.config, context, {
    bridge: stores.bridge,
    getToolCatalog: () => catalogRegistry,
  })
  registerTaskTools(server, stores.tasks, stores.traces, context)
  registerSecretTools(server, stores.secrets, stores.traces, context)
  registerHttpTools(server, stores.secrets, stores.config)
  registerWebTools(server, stores.config)
  registerWorkspaceTools(server, stores.config)
  registerGitTools(server, stores.git, context)
  registerSqliteTools(server, stores.sqlite)
  registerBridgeTools(server, stores.bridge)
  // Dynamically mount enabled external MCP Bridge tools when server.exposeNativeTools is enabled
  const mountedBridgeNames = new Set<string>(handlerRegistry.keys())
  for (const srv of stores.bridge.listCached()) {
    if (!srv.enabled || !srv.exposeNativeTools) continue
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
          description: `[External MCP: ${srv.name} -> ${bt.name}] ${bt.description || 'Bridged external MCP tool'}. Protected by Approval Gate.`,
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
    },
  )

  return {
    server,
    sessionId,
    agent,
    registeredToolsCount: catalogRegistry.length,
    registeredTools: catalogRegistry.map((entry) => entry.name),
  }
}
