import 'dotenv/config'
import { createHash, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto'
import { existsSync } from 'node:fs'
import { createServer as createHttpServer } from 'node:http'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { Client } from '@modelcontextprotocol/client'
import { InMemoryTransport, WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/server'
import express, { type NextFunction, type Request, type Response } from 'express'
import { z } from 'zod'

import { fetchProviderModels, runInferenceChatTurn, testInferenceProvider } from './agent-env-mcp-server/src/ai/router.js'
import { browserInfo } from './agent-env-mcp-server/src/browser/engine.js'
import { generateCloudflarePagesStatisticsReport } from './agent-env-mcp-server/src/cloudflare/report-export.js'
import { type Config } from './agent-env-mcp-server/src/config.js'
import { checkToolchain } from './agent-env-mcp-server/src/env/toolchain.js'
import { renderHostConfig } from './agent-env-mcp-server/src/hostconfig.js'
import { generateMcpFleetBulkStatisticsReport } from './agent-env-mcp-server/src/mcp-fleet-report-export.js'
import { engineInfo } from './agent-env-mcp-server/src/lib/docker.js'
import { ensureDir, PathError, readTextFile, resolveInside, walk, writeFileAtomic } from './agent-env-mcp-server/src/lib/fsx.js'
import { withLock } from './agent-env-mcp-server/src/lib/lock.js'
import {
  matchProfessionalWorkflows,
  PROFESSIONAL_WORKFLOW_CATALOG,
  type ProfessionalWorkflowDomain,
} from './agent-env-mcp-server/src/lib/professional-workflows.js'
import { redactMessage, redactText } from './agent-env-mcp-server/src/lib/redact.js'
import { describeError } from './agent-env-mcp-server/src/lib/result.js'
import { runSemanticToolSearch } from './agent-env-mcp-server/src/lib/semantic-tool-retriever.js'
import {
  buildMcpServerInstance,
  collectDispatchableToolCatalog,
  createUnifiedStores,
  runMcpToolsSelfTest,
  type UnifiedStores,
} from './agent-env-mcp-server/src/runtime.js'
import { assembleSemanticSearchCandidates } from './agent-env-mcp-server/src/tools/sources.js'
import {
  recommendMinimalMcpToolPlan,
  runAccessibilityAudit,
  runAutoMatchedWorkflowPipeline,
  runBrowserE2EVerification,
  runHttpContractVerification,
  runMasterWorkGate,
  runRepoSecretsAndHygieneAudit,
  runSafeTestSuiteVerification,
  runSecurityStaticVerification,
} from './agent-env-mcp-server/src/tools/verification.js'
import { loadCatalog } from './agent-env-mcp-server/src/sources/catalog.js'
import { entryFor, importSkillEntry } from './agent-env-mcp-server/src/sources/import.js'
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
import { TASK_STATUSES, type TaskStatus } from './agent-env-mcp-server/src/store/tasks.js'
import { hasScope, SCOPES, type Scope } from './agent-env-mcp-server/src/store/tokens.js'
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
import {
  autoParameterizeStepsForRecipe,
  BatchStepFallbackSchema,
  BatchStepRetrySchema,
  BatchWhenConditionSchema,
  clearCodeModeScratchpadSession,
  clearGatewayExecutionHistory,
  clearIdempotencyCache,
  compareGatewayExecutionHistory,
  createSessionScratchpadSnapshot,
  diffSessionScratchpadSnapshot,
  executeCodeModeSandbox,
  getCodeModeScratchpadStats,
  getGatewayExecutionHistoryEntry,
  getGatewayExecutionTelemetry,
  getGatewayToolAffinitySummary,
  listCodeModeScratchpadSessions,
  listGatewayExecutionHistory,
  listIdempotencyCacheEntries,
  listSessionScratchpadSnapshots,
  readSessionScratchpadEntry,
  recordGatewayMetric,
  resetGatewayToolAffinity,
  restoreSessionScratchpadSnapshot,
} from './agent-env-mcp-server/src/tools/gateway.js'
import { newSessionId } from './agent-env-mcp-server/src/tools/telemetry.js'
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
import { AgentFleetRegistryStore } from './src/server/agent-fleet-registry.js'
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
import {
  MCP_PROTOCOL_2026_VERSION,
  McpProtocol2026Service,
  renderGroupIconSvg,
  type McpElicitationMode,
  type McpElicitationStatus,
  type McpTaskStatus,
} from './src/server/mcp-protocol-2026.js'
import { ALL_AUTO_MILESTONES } from './agent-env-mcp-server/src/store/snapshots.js'

const __dirname = dirname(fileURLToPath(import.meta.url))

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
}

interface SseStreamTicket {
  ticket: string
  expiresAt: number
}

interface AuthenticatedCaller {
  role: 'admin' | 'agent'
  label: string
  scopes: Scope[]
  tokenId?: string | null
  mcpProfile?: McpProfileId | null
  mcpAllowedGroups?: string[] | null
  defaultSessionId?: string | null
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

export async function createMcpAioApp(
  customConfig?: Config,
  options?: { allowLocalBridge?: boolean; allowLocalInference?: boolean; disableScheduler?: boolean },
) {
  const stores: UnifiedStores = await createUnifiedStores(customConfig, {
    allowLocalBridge: options?.allowLocalBridge,
    allowLocalInference: options?.allowLocalInference,
  })
  await seedInitialWorkspaceIfEmpty(stores)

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
  const mcpProtocol2026 = new McpProtocol2026Service(stores, hub)
  mcpProtocol2026.setToolExecutor(async ({ toolName, args, sessionId, agent }) => {
    let client: Client | null = null
    let closeServer: (() => Promise<void>) | null = null
    const started = Date.now()
    try {
      const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair()
      const { server, registeredTools } = buildMcpServerInstance(stores, {
        sessionId,
        agent,
        enforcePolicyGates: false,
      })
      if (!registeredTools.includes(toolName)) {
        await server.close().catch(() => undefined)
        return { notFound: true, isError: false, text: '', durationMs: Date.now() - started }
      }
      await server.connect(serverTransport)
      closeServer = () => server.close()
      client = new Client({ name: 'mcp2026-async-task-runner', version: '1.0.0' })
      await client.connect(clientTransport)
      const res = await client.callTool({ name: toolName, arguments: args })
      const text = Array.isArray(res.content)
        ? res.content.map((c) => (typeof c === 'object' && c && 'text' in c ? String(c.text) : '')).join('\n')
        : ''
      const structuredContent =
        res.structuredContent && typeof res.structuredContent === 'object' && !Array.isArray(res.structuredContent)
          ? (res.structuredContent as Record<string, unknown>)
          : undefined
      return {
        isError: Boolean(res.isError),
        text,
        structuredContent,
        durationMs: Math.max(1, Date.now() - started),
      }
    } finally {
      await client?.close().catch(() => undefined)
      await closeServer?.().catch(() => undefined)
    }
  })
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
  }) => {
    const started = await runner.startRun({
      title: input.title,
      prompt: input.prompt,
      providerId: input.providerId ?? undefined,
      model: input.model ?? undefined,
      allowedToolGroups: input.allowedToolGroups,
      skillSlug: input.skillSlug ?? undefined,
      maxSteps: input.maxSteps ?? 6,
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
  }

  const agentFleetRegistry = new AgentFleetRegistryStore(stores, hub)
  stores.agentHubBridge = agentFleetRegistry.createMcpBridge()

  const operatorAuthFile = join(stores.config.home, 'operator-auth.json')
  const authLockDir = join(stores.config.home, '.locks')
  const memorySessions = new Map<string, ActiveSessionGrant>()
  const sseTickets = new Map<string, SseStreamTicket>()
  const externalMcpSessions = new Map<string, ExternalMcpSessionSummary>()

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

  function mintMemorySession(role: 'admin' | 'agent', label: string, scopes: Scope[]): ActiveSessionGrant {
    // Prune expired sessions
    const now = Date.now()
    for (const [k, v] of memorySessions.entries()) {
      if (v.expiresAt <= now) memorySessions.delete(k)
    }
    const token = `sess_${randomBytes(24).toString('hex')}`
    const grant: ActiveSessionGrant = {
      token,
      role,
      label,
      scopes,
      expiresAt: now + 12 * 3600_000,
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
      return { role: mem.role, label: mem.label, scopes: mem.scopes }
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
        mcpProfile: record.mcpProfile,
        mcpAllowedGroups: record.mcpAllowedGroups,
        defaultSessionId: record.defaultSessionId,
      }
    }

    return null
  }

  async function extractCaller(req: Request): Promise<AuthenticatedCaller | null> {
    const header = req.headers.authorization
    if (!header || !header.toLowerCase().startsWith('bearer ')) return null
    return authenticateTokenString(header.slice(7))
  }

  function requireScope(scope: Scope) {
    return async (req: Request, res: Response, next: NextFunction) => {
      try {
        const caller = await extractCaller(req)
        if (!caller) {
          res.status(401).json({ error: 'Wymagane uwierzytelnienie sesji operatora lub tokenu Bearer.' })
          return
        }
        if (!hasScope(caller, scope)) {
          res.status(403).json({ error: `Brak wymaganego uprawnienia (${scope}) dla tego zasobu.` })
          return
        }
        ;(req as Request & { caller?: AuthenticatedCaller }).caller = caller
        next()
      } catch (error) {
        res.status(500).json({ error: describeError(error) })
      }
    }
  }

  function sendRedactedJson(res: Response, status: number, payload: unknown): void {
    const safePayload = redactMessage(payload)
    const serialized = JSON.stringify(safePayload)
    res.status(status).setHeader('Content-Type', 'application/json; charset=utf-8')
    if (!res.getHeader('Cache-Control')) {
      res.setHeader('Cache-Control', 'no-store')
    }
    res.send(serialized)
  }

  const app = express()
  app.use(express.json({ limit: '1mb', strict: false }))
  app.use((err: unknown, _req: Request, res: Response, next: NextFunction) => {
    const errType = err && typeof err === 'object' ? (err as { type?: unknown }).type : undefined
    const errStatus = err && typeof err === 'object' ? (err as { status?: unknown }).status : undefined
    if (errType === 'entity.too.large' || errStatus === 413) {
      sendRedactedJson(res, 413, {
        error: 'Przekroczono maksymalny rozmiar treści żądania (1 MB).',
      })
      return
    }
    if (
      errType === 'entity.parse.failed' ||
      (err instanceof SyntaxError && errStatus === 400 && 'body' in err)
    ) {
      sendRedactedJson(res, 400, {
        error: 'Nieprawidłowy format JSON w treści żądania.',
      })
      return
    }
    next(err)
  })
  app.use((req: Request, res: Response, next: NextFunction) => {
    if (typeof req.body === 'string') {
      const trimmed = req.body.trim()
      if ((trimmed.startsWith('{') && trimmed.endsWith('}')) || (trimmed.startsWith('[') && trimmed.endsWith(']'))) {
        try {
          const unwrapped: unknown = JSON.parse(trimmed)
          if (unwrapped !== null && typeof unwrapped === 'object') {
            req.body = unwrapped
            next()
            return
          }
        } catch {
          sendRedactedJson(res, 400, {
            error: 'Nieprawidłowy format JSON w treści żądania.',
          })
          return
        }
      }
    }
    if (req.body !== undefined && (req.body === null || typeof req.body !== 'object')) {
      sendRedactedJson(res, 400, {
        error: 'Nieprawidłowy format JSON w treści żądania (oczekiwano obiektu lub tablicy JSON).',
      })
      return
    }
    next()
  })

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
    })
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
        await writeFileAtomic(operatorAuthFile, `${JSON.stringify(record, null, 2)}\n`)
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

    // 1. Check if credential is a valid TokenStore token (aenv_...) or AGENT_ENV_UI_TOKEN
    const directCaller = await authenticateTokenString(input)
    if (directCaller) {
      const session = mintMemorySession(directCaller.role, directCaller.label, directCaller.scopes)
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

    sendRedactedJson(res, 401, { error: 'Nieprawidłowe hasło operatora lub nieaktywny token dostępowy.' })
  })

  app.post('/api/auth/logout', async (req, res) => {
    const header = req.headers.authorization
    if (header && header.toLowerCase().startsWith('bearer ')) {
      memorySessions.delete(header.slice(7).trim())
    }
    sendRedactedJson(res, 200, { ok: true })
  })

  // Short-lived one-time SSE ticket so EventSource never needs a long-lived secret in query params
  app.post('/api/events/ticket', requireScope('traces:read'), (_req, res) => {
    const now = Date.now()
    for (const [k, v] of sseTickets.entries()) {
      if (v.expiresAt <= now) sseTickets.delete(k)
    }
    const ticket = `tkt_${randomBytes(16).toString('hex')}`
    sseTickets.set(ticket, { ticket, expiresAt: now + 60_000 })
    sendRedactedJson(res, 200, { ticket })
  })

  app.get('/api/events', (req, res) => {
    const rawTicket = typeof req.query.ticket === 'string' ? req.query.ticket.trim() : ''
    const found = sseTickets.get(rawTicket)
    if (!found || found.expiresAt <= Date.now()) {
      sseTickets.delete(rawTicket)
      res.status(401).json({ error: 'Wygasły lub nieprawidłowy bilet strumienia SSE.' })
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
      activeSseClients = Math.max(0, activeSseClients - 1)
      clearInterval(heartbeat)
      unsubscribe()
    })
  })

  const getRequestOrigin = (req: Request): string => {
    const proto = req.headers['x-forwarded-proto'] === 'https' ? 'https' : req.protocol || 'http'
    const host = req.headers.host ?? 'localhost:3000'
    return `${proto}://${host}`
  }

  // --- RFC 9728 OAuth 2.1 Protected Resource Metadata Discovery ---
  app.get('/.well-known/oauth-protected-resource', async (req, res) => {
    await mcpProtocol2026.ensureLoaded()
    const origin = getRequestOrigin(req)
    res.setHeader('Cache-Control', 'public, max-age=60')
    res.setHeader('MCP-Protocol-Version', MCP_PROTOCOL_2026_VERSION)
    res.status(200).json(mcpProtocol2026.buildProtectedResourceMetadata(origin))
  })

  // --- RFC 8414 OAuth 2.1 Authorization Server Metadata Discovery ---
  app.get('/.well-known/oauth-authorization-server', async (req, res) => {
    await mcpProtocol2026.ensureLoaded()
    const origin = getRequestOrigin(req)
    res.setHeader('Cache-Control', 'public, max-age=60')
    res.setHeader('MCP-Protocol-Version', MCP_PROTOCOL_2026_VERSION)
    res.status(200).json(mcpProtocol2026.buildAuthorizationServerMetadata(origin))
  })

  // --- MCP 2026 Server Discovery Manifest (/.well-known/mcp.json) ---
  app.get('/.well-known/mcp.json', async (req, res) => {
    await mcpProtocol2026.ensureLoaded()
    const origin = getRequestOrigin(req)
    const toolGroupMap = new Map(TOOL_GROUPS.map((entry) => [entry.group, entry.tools]))
    const profiles = MCP_CLIENT_PROFILES.map((profile) => {
      const toolSet = new Set<string>()
      for (const group of profile.groups) {
        for (const tool of toolGroupMap.get(group) ?? []) {
          toolSet.add(tool)
        }
      }
      for (const extra of profile.extraTools ?? []) {
        toolSet.add(extra)
      }
      return {
        id: profile.id,
        name: profile.name,
        recommendedFor: profile.recommendedFor,
        toolCount: toolSet.size,
        estimatedSchemaTokensPerTurn: toolSet.size * ESTIMATED_TOKENS_PER_TOOL_SCHEMA,
        cursorCompatible: toolSet.size <= CURSOR_TOOL_LIMIT,
        endpointUrl: `${origin}/mcp?profile=${encodeURIComponent(profile.id)}`,
      }
    })
    const totalTools = TOOL_GROUPS.reduce((sum, entry) => sum + entry.tools.length, 0)
    const manifest = {
      schemaVersion: 'mcp.discovery.2026-07-28',
      protocolVersion: MCP_PROTOCOL_2026_VERSION,
      name: stores.config.name,
      version: stores.config.version,
      ttlMs: 60_000,
      recommendedGatewayUrl: `${origin}/mcp?profile=gateway`,
      transports: {
        streamableHttp: {
          url: `${origin}/mcp`,
          authentication: 'oauth2_bearer',
          headers: ['Authorization', 'MCP-Protocol-Version', 'X-MCP-Profile', 'X-MCP-Session-Id', 'X-Agent-Id'],
        },
        stdio: {
          supported: true,
          command: 'npx',
          args: ['tsx', 'agent-env-mcp-server/src/index.ts'],
        },
      },
      oauth: {
        protectedResourceMetadataUrl: `${origin}/.well-known/oauth-protected-resource`,
        authorizationServerMetadataUrl: `${origin}/.well-known/oauth-authorization-server`,
        requiredScopes: ['mcp:call'],
      },
      catalogSummary: {
        totalToolGroups: TOOL_GROUPS.length,
        totalBuiltinTools: totalTools,
        gatewayToolsCount: 3,
        gatewaySchemaTokensPerTurn: 3 * ESTIMATED_TOKENS_PER_TOOL_SCHEMA,
      },
      capabilities: {
        tools: true,
        resources: true,
        prompts: true,
        structuredContent: true,
        toolAnnotations: true,
        semanticToolSearchBm25f: true,
        declarativeBatchPiping: true,
        conditionalDagBranching: true,
        stepOutputProjection: true,
        stepRetryAndFallback: true,
        pipelineDryRunPreflight: true,
        structuredSchemaRecovery: true,
        codeModeParallelFanOut: true,
        codeModeSessionScratchpad: true,
        codeModeMemoization: true,
        codeModeRuntimeSchemaIntrospection: true,
        codeModeRecipeInvocation: true,
        codeModeAssertions: true,
        codeModeBatchHelper: true,
        codeModeBudgetIntrospection: true,
        codeModeRetryAndMap: true,
        codeModeStructuralDiffAndPick: true,
        batchScratchpadSaveAsBridge: true,
        scratchpadPromoteToMemory: true,
        durableGatewayStatePersistence: true,
        gatewayHistoryOneClickReplay: true,
        toolAffinityCoOccurrence: true,
        crossTurnScratchpadInterpolation: true,
        toolDispatchIdempotencyKey: true,
        codeModePreflightSchemaValidation: true,
        durableToolAffinityPersistence: true,
        historyToRecipePromotion: true,
        richDagWhenOperators: true,
        codeModeDagPreflightPlanner: true,
        autoParameterizedHistoryRecipePromotion: true,
        gatewayIdempotencyInspectorResource: true,
        debugFailedExecutionPrompt: true,
        topologicalDagDependsOnScheduling: true,
        codeModeScratchpadSnapshots: true,
        autopilotBriefMatchedRecipes: true,
        gatewayAffinityHealthResource: true,
        dagCyclePreflightDetection: true,
        perStepTimeoutGuard: true,
        declarativeStepAssertions: true,
        gatewayHistoryExecutionCompare: true,
        scratchpadSnapshotDiffEndpoint: true,
        optimizeDagPipelinePrompt: true,
        gatewayTelemetryResource: true,
        gatewayExecutionHistoryResource: true,
        verifyAndClosePrompt: true,
        parameterizedDagRecipes: true,
        liveGatewayTelemetry: true,
        nativeScratchpadResources: true,
        transactionalWorkspaceRollback: true,
        coldStartAutopilotBrief: true,
        autopilotMissionPrompt: true,
        tasks: true,
        elicitation: true,
      },
      featuredResources: [
        'agentenv://autopilot/readiness',
        'agentenv://autopilot/recipes',
        'agentenv://gateway/telemetry',
        'agentenv://gateway/affinity',
        'agentenv://gateway/history',
        'agentenv://gateway/idempotency',
        'agentenv://gateway/scratchpad',
        'agentenv://profiles',
      ],
      featuredPrompts: [
        'autopilot_mission',
        'verify_and_close_mission',
        'debug_failed_execution',
        'optimize_dag_pipeline',
        'briefing',
        'orchestrator_briefing',
        'goal_execution_brief',
      ],
      profiles,
    }
    const serialized = JSON.stringify(manifest)
    const etag = `"sha256-${createHash('sha256').update(serialized).digest('hex').slice(0, 24)}"`
    res.setHeader('Cache-Control', 'public, max-age=60')
    res.setHeader('ETag', etag)
    res.setHeader('MCP-Protocol-Version', MCP_PROTOCOL_2026_VERSION)
    const ifNoneMatch = typeof req.headers['if-none-match'] === 'string' ? req.headers['if-none-match'].trim() : ''
    if (ifNoneMatch && ifNoneMatch === etag) {
      res.status(304).end()
      return
    }
    res.status(200).type('application/json').send(serialized)
  })

  // --- Remote MCP Streamable HTTP Endpoint (/mcp) ---
  app.all('/mcp', async (req, res) => {
    const mcpReqStarted = Date.now()
    const origin = getRequestOrigin(req)
    res.setHeader('MCP-Protocol-Version', MCP_PROTOCOL_2026_VERSION)
    try {
      const caller = await extractCaller(req)
      if (!caller) {
        res.setHeader(
          'WWW-Authenticate',
          mcpProtocol2026.buildWwwAuthenticateHeader({
            origin,
            requiredScope: 'mcp:call',
            error: 'invalid_token',
            errorDescription: 'Provide Authorization: Bearer <aenv_token>',
          }),
        )
        res.status(401).json({
          jsonrpc: '2.0',
          error: { code: -32001, message: 'Unauthorized: Provide Authorization: Bearer <aenv_token>' },
          id: null,
        })
        return
      }

      if (!hasScope(caller, 'mcp:call')) {
        res.setHeader(
          'WWW-Authenticate',
          mcpProtocol2026.buildWwwAuthenticateHeader({
            origin,
            requiredScope: 'mcp:call',
            error: 'insufficient_scope',
            errorDescription: 'Token lacks required mcp:call scope',
          }),
        )
        res.status(403).json({
          jsonrpc: '2.0',
          error: {
            code: -32003,
            message: 'Forbidden: Token lacks required "mcp:call" scope for /mcp endpoint.',
          },
          id: null,
        })
        return
      }

      // RFC 8707 Resource Indicator Validation
      const requestedResource =
        (typeof req.headers['x-mcp-resource'] === 'string' ? req.headers['x-mcp-resource'] : null) ??
        (typeof req.query.resource === 'string' ? req.query.resource : null)
      const resourceCheck = mcpProtocol2026.validateResourceIndicator(requestedResource, origin)
      if (!resourceCheck.ok) {
        res.setHeader(
          'WWW-Authenticate',
          mcpProtocol2026.buildWwwAuthenticateHeader({
            origin,
            requiredScope: 'mcp:call',
            error: 'invalid_token',
            errorDescription: resourceCheck.reason,
          }),
        )
        res.status(401).json({
          jsonrpc: '2.0',
          error: {
            code: -32001,
            message: resourceCheck.reason,
            data: { expectedResource: resourceCheck.expectedResource },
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
      const rawSession =
        firstString(req.query.session) ??
        firstString(req.headers['x-mcp-session-id']) ??
        firstString(req.headers['mcp-session-id'])
      const rawAgent = firstString(req.query.agent) ?? firstString(req.headers['x-mcp-agent'])

      const sanitizedSession = sanitizeSessionId(rawSession)
      const sessionId = sanitizedSession ?? caller.defaultSessionId ?? `http_${Date.now().toString(36)}`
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

      // Inspect incoming JSON-RPC envelope for API gateway routing headers & MCP 2026 native extensions
      const incomingRpc =
        req.body && typeof req.body === 'object' && !Array.isArray(req.body)
          ? (req.body as { id?: string | number | null; method?: unknown; params?: Record<string, unknown> })
          : null
      const incomingMethod = typeof incomingRpc?.method === 'string' ? incomingRpc.method.slice(0, 64) : req.method
      const incomingParams =
        incomingRpc?.params && typeof incomingRpc.params === 'object' && !Array.isArray(incomingRpc.params)
          ? incomingRpc.params
          : {}
      const incomingTargetName =
        typeof incomingParams.name === 'string'
          ? incomingParams.name.slice(0, 80)
          : typeof incomingParams.uri === 'string'
            ? incomingParams.uri.slice(0, 80)
            : typeof incomingParams.taskId === 'string'
              ? incomingParams.taskId.slice(0, 80)
              : '-'

      const safeHeaderVal = (raw: string, max = 80) =>
        raw.replace(/[^\x20-\x7E]/g, '').replace(/[\r\n]/g, '').slice(0, max) || '-'

      res.setHeader('Mcp-Method', safeHeaderVal(incomingMethod, 64))
      res.setHeader('Mcp-Name', safeHeaderVal(incomingTargetName, 80))
      res.setHeader('Mcp-Session-Id', safeHeaderVal(sessionId, 80))
      res.setHeader('X-MCP-Session-Id', safeHeaderVal(sessionId, 80))
      res.setHeader('X-MCP-Profile', enforcedProfile.profileId)

      // Hard per-token daily call & monthly USD quota enforcement on /mcp
      const externalClientName =
        (typeof req.headers['x-mcp-client'] === 'string' ? req.headers['x-mcp-client'] : null) ??
        (typeof req.headers['user-agent'] === 'string' ? req.headers['user-agent'].slice(0, 64) : null) ??
        agentLabel
      const isQuotaBilledMethod = incomingMethod === 'tools/call' || incomingMethod === 'sampling/createMessage'
      if (caller.tokenId) {
        const quotaCheck = await stores.tokens.checkQuotaAndConsume(caller.tokenId, {
          estimatedCostUsd: isQuotaBilledMethod ? 0.00025 : 0.00002,
          toolName: incomingTargetName !== '-' ? incomingTargetName : incomingMethod,
          clientName: externalClientName,
        })
        if (!quotaCheck.allowed) {
          if (quotaCheck.statusCode === 429 && quotaCheck.retryAfterSeconds) {
            res.setHeader('Retry-After', String(quotaCheck.retryAfterSeconds))
          }
          res.status(quotaCheck.statusCode).json({
            jsonrpc: '2.0',
            id: incomingRpc?.id ?? null,
            error: {
              code: quotaCheck.statusCode === 429 ? -32029 : -32002,
              message: quotaCheck.reason ?? 'Przekroczono limit tokenu MCP.',
              data: {
                quotaStatus: quotaCheck.record?.quotaStatus ?? null,
                callsToday: quotaCheck.record?.callsToday ?? null,
                maxDailyCalls: quotaCheck.record?.maxDailyCalls ?? null,
                spentThisMonthUsd: quotaCheck.record?.spentThisMonthUsd ?? null,
                maxMonthlyCostUsd: quotaCheck.record?.maxMonthlyCostUsd ?? null,
              },
            },
          })
          return
        }
      }

      const heartbeatAgentId = await agentFleetRegistry
        .recordExternalHeartbeatStart({
          tokenId: caller.tokenId ?? null,
          sessionId,
          agentLabel,
          toolName: incomingTargetName !== '-' ? incomingTargetName : incomingMethod,
          clientName: externalClientName,
        })
        .catch(() => null)
      let heartbeatClosed = false
      const finishExternalHeartbeat = async (ok: boolean, toolOverride?: string | null) => {
        if (heartbeatClosed) return
        heartbeatClosed = true
        await agentFleetRegistry
          .recordExternalHeartbeatEnd({
            agentId: heartbeatAgentId,
            toolName: toolOverride ?? (incomingTargetName !== '-' ? incomingTargetName : incomingMethod),
            ok,
            durationMs: Math.max(1, Date.now() - mcpReqStarted),
          })
          .catch(() => undefined)
      }

      // Handle MCP 2026 Native Protocol Methods directly on /mcp (Stateless Discovery, Tasks, Elicitation, Subscriptions)
      const sendNativeRpcResult = (resultPayload: unknown, statusCode = 200) => {
        mcpProtocol2026.recordHeaderRoutingMetric({
          method: incomingMethod,
          toolOrTarget: incomingTargetName,
          protocolVersion: MCP_PROTOCOL_2026_VERSION,
          durationMs: Date.now() - mcpReqStarted,
        })
        void finishExternalHeartbeat(statusCode < 400)
        sendRedactedJson(res, statusCode, {
          jsonrpc: '2.0',
          id: incomingRpc?.id ?? null,
          result: resultPayload,
        })
      }

      if (incomingMethod === 'server/discover') {
        const { payload: discovery, etag, cacheControl } = await mcpProtocol2026.buildStatelessDiscoveryWithEtag(
          origin,
          enforcedProfile.profileId,
        )
        res.setHeader('ETag', etag)
        res.setHeader('Cache-Control', cacheControl)
        res.setHeader('Vary', 'Origin')
        const ifNoneMatch = typeof req.headers['if-none-match'] === 'string' ? req.headers['if-none-match'].trim() : ''
        if (ifNoneMatch && (ifNoneMatch === etag || ifNoneMatch === `W/${etag}` || ifNoneMatch === '*')) {
          mcpProtocol2026.recordEtagCacheHit()
          res.status(304).end()
          return
        }
        sendNativeRpcResult(discovery)
        return
      }
      if (incomingMethod === 'tasks/list') {
        const statusFilter = typeof incomingParams.status === 'string' ? (incomingParams.status as McpTaskStatus) : undefined
        const tasks = await mcpProtocol2026.listTasks(statusFilter)
        sendNativeRpcResult({ tasks })
        return
      }
      if (incomingMethod === 'tasks/get' && typeof incomingParams.taskId === 'string') {
        const task = await mcpProtocol2026.getTask(incomingParams.taskId)
        if (!task) {
          res.status(404).json({
            jsonrpc: '2.0',
            id: incomingRpc?.id ?? null,
            error: { code: -32004, message: `Nie znaleziono zadania MCP: ${incomingParams.taskId}` },
          })
          return
        }
        sendNativeRpcResult({ task })
        return
      }
      if (incomingMethod === 'tasks/result' && typeof incomingParams.taskId === 'string') {
        const outcome = await mcpProtocol2026.getTaskResult(incomingParams.taskId)
        if (!outcome.ok) {
          res.status(outcome.statusCode).json({
            jsonrpc: '2.0',
            id: incomingRpc?.id ?? null,
            error: {
              code: outcome.statusCode === 404 ? -32004 : -32002,
              message: outcome.error,
              data: outcome.taskStatus ? { taskStatus: outcome.taskStatus } : undefined,
            },
          })
          return
        }
        sendNativeRpcResult({
          content: outcome.content,
          structuredContent: outcome.structuredContent,
          schemaValid: outcome.schemaValid,
          executionMode: outcome.executionMode,
        })
        return
      }
      if (incomingMethod === 'tasks/cancel' && typeof incomingParams.taskId === 'string') {
        const reason = typeof incomingParams.reason === 'string' ? incomingParams.reason : 'Anulowano przez klienta MCP'
        const task = await mcpProtocol2026.cancelTask(incomingParams.taskId, reason)
        if (!task) {
          res.status(404).json({
            jsonrpc: '2.0',
            id: incomingRpc?.id ?? null,
            error: { code: -32004, message: `Nie znaleziono zadania MCP: ${incomingParams.taskId}` },
          })
          return
        }
        sendNativeRpcResult({ task })
        return
      }
      if (incomingMethod === 'elicitation/list') {
        const statusFilter =
          typeof incomingParams.status === 'string' ? (incomingParams.status as McpElicitationStatus) : undefined
        const elicitations = await mcpProtocol2026.listElicitations(statusFilter)
        sendNativeRpcResult({ elicitations })
        return
      }
      if (incomingMethod === 'elicitation/create') {
        try {
          const mode = incomingParams.mode === 'url' ? 'url' : 'form'
          const message =
            typeof incomingParams.message === 'string' && incomingParams.message.trim()
              ? incomingParams.message.trim()
              : 'Wymagane potwierdzenie operatora'
          const toolName = typeof incomingParams.toolName === 'string' ? incomingParams.toolName : 'policy_deployment_gate'
          const url = typeof incomingParams.url === 'string' ? incomingParams.url : undefined
          const elicitation = await mcpProtocol2026.createElicitationRequest({
            mode,
            message,
            toolName,
            sessionId,
            url,
          })
          sendNativeRpcResult({ elicitation })
          return
        } catch (err) {
          res.status(400).json({
            jsonrpc: '2.0',
            id: incomingRpc?.id ?? null,
            error: { code: -32602, message: describeError(err) },
          })
          return
        }
      }
      if (incomingMethod === 'tools/call' && incomingParams.task && typeof incomingParams.task === 'object') {
        const taskParams = incomingParams.task as {
          ttl?: number
          stepDelayMs?: number
          requireElicitation?: boolean
          elicitationMode?: McpElicitationMode
        }
        const toolName = typeof incomingParams.name === 'string' ? incomingParams.name : 'fleet_health_audit'
        const args =
          incomingParams.arguments && typeof incomingParams.arguments === 'object' && !Array.isArray(incomingParams.arguments)
            ? (incomingParams.arguments as Record<string, unknown>)
            : {}
        const createdTask = await mcpProtocol2026.createAsyncTask({
          toolName,
          label: `Async MCP: ${toolName}`,
          sessionId,
          agent: agentLabel,
          args,
          ttlMs: typeof taskParams.ttl === 'number' ? taskParams.ttl : undefined,
          stepDelayMs: typeof taskParams.stepDelayMs === 'number' ? taskParams.stepDelayMs : undefined,
          requireElicitation: Boolean(taskParams.requireElicitation),
          elicitationMode: taskParams.elicitationMode === 'url' ? 'url' : 'form',
        })
        sendNativeRpcResult({ task: createdTask })
        return
      }
      if (incomingMethod === 'resources/subscribe' && typeof incomingParams.uri === 'string') {
        const sub = await mcpProtocol2026.subscribeResource({
          uri: incomingParams.uri,
          sessionId,
          subscriberLabel: agentLabel,
        })
        sendNativeRpcResult({ subscribed: true, subscription: sub })
        return
      }
      if (incomingMethod === 'resources/unsubscribe' && typeof incomingParams.subscriptionId === 'string') {
        const removed = await mcpProtocol2026.unsubscribeResource(incomingParams.subscriptionId)
        sendNativeRpcResult({ unsubscribed: removed })
        return
      }
      if (incomingMethod === 'roots/list') {
        const roots = await mcpProtocol2026.listRoots()
        sendNativeRpcResult({
          roots: roots.map((r) => ({ uri: r.uri, name: r.name, readOnly: r.readOnly })),
        })
        return
      }
      if (incomingMethod === 'completion/complete') {
        const rawRef =
          incomingParams.ref && typeof incomingParams.ref === 'object'
            ? (incomingParams.ref as { type?: unknown; name?: unknown; uri?: unknown })
            : {}
        const rawArg =
          incomingParams.argument && typeof incomingParams.argument === 'object'
            ? (incomingParams.argument as { name?: unknown; value?: unknown })
            : {}
        const completionResult = await mcpProtocol2026.completeArgument({
          ref: {
            type: rawRef.type === 'ref/resource' ? 'ref/resource' : 'ref/prompt',
            name: typeof rawRef.name === 'string' ? rawRef.name : undefined,
            uri: typeof rawRef.uri === 'string' ? rawRef.uri : undefined,
          },
          argument: {
            name: typeof rawArg.name === 'string' ? rawArg.name : 'toolName',
            value: typeof rawArg.value === 'string' ? rawArg.value : '',
          },
        })
        sendNativeRpcResult({ completion: completionResult.completion })
        return
      }
      if (incomingMethod === 'sampling/createMessage') {
        try {
          const rawMessages = Array.isArray(incomingParams.messages) ? incomingParams.messages : []
          const messages = rawMessages
            .filter((m): m is Record<string, unknown> => Boolean(m && typeof m === 'object'))
            .map((m) => ({
              role: (m.role === 'assistant' ? 'assistant' : 'user') as 'user' | 'assistant',
              content: {
                type: 'text' as const,
                text:
                  m.content && typeof m.content === 'object' && typeof (m.content as { text?: unknown }).text === 'string'
                    ? (m.content as { text: string }).text
                    : typeof m.content === 'string'
                      ? m.content
                      : '',
              },
            }))
          const samplingRecord = await mcpProtocol2026.createSamplingRequest({
            originTool: agentLabel,
            sessionId,
            messages: messages.length > 0 ? messages : [{ role: 'user', content: { type: 'text', text: 'Podsumuj aktualny stan serwera MCP.' } }],
            systemPrompt: typeof incomingParams.systemPrompt === 'string' ? incomingParams.systemPrompt : undefined,
            includeContext:
              incomingParams.includeContext === 'none' || incomingParams.includeContext === 'allServers'
                ? incomingParams.includeContext
                : 'thisServer',
            maxTokens: typeof incomingParams.maxTokens === 'number' ? incomingParams.maxTokens : 512,
            modelPreferences:
              incomingParams.modelPreferences && typeof incomingParams.modelPreferences === 'object'
                ? (incomingParams.modelPreferences as {
                    hints?: Array<{ name?: string }>
                    costPriority?: number
                    speedPriority?: number
                    intelligencePriority?: number
                  })
                : undefined,
            autoExecute: Boolean(incomingParams.autoExecute),
          })
          sendNativeRpcResult({ sampling: samplingRecord })
          return
        } catch (err) {
          res.status(400).json({
            jsonrpc: '2.0',
            id: incomingRpc?.id ?? null,
            error: { code: -32602, message: describeError(err) },
          })
          return
        }
      }

      let approvalTriggered = false
      const transport = new WebStandardStreamableHTTPServerTransport({
        sessionIdGenerator: undefined, // Stateless per-request HTTP transport with persistent logical sessionId
      })
      const { server, registeredToolsCount } = buildMcpServerInstance(stores, {
        sessionId,
        agent: agentLabel,
        allowedGroups: enforcedProfile.groups,
        allowedExtraTools: enforcedProfile.allowedExtraTools,
        dispatchableGroups: enforcedProfile.dispatchCeilingGroups,
        maxInlineOutputChars,
        enforcePolicyGates: true,
        onApprovalRequired: (approvalId, tool, reason) => {
          approvalTriggered = true
          hub.publish('approval_updated', { approvalId, tool, status: 'pending', reason })
        },
      })
      await server.connect(transport)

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
      const webReq = new globalThis.Request(url, {
        method: req.method,
        headers,
        ...(hasBody && req.body !== undefined ? { body: JSON.stringify(req.body) } : {}),
      })

      const webRes = await transport.handleRequest(webReq, hasBody ? { parsedBody: req.body } : undefined)
      res.status(webRes.status)
      webRes.headers.forEach((value, key) => {
        res.setHeader(key, value)
      })
      const estimatedTokens = registeredToolsCount * ESTIMATED_TOKENS_PER_TOOL_SCHEMA
      res.setHeader('X-MCP-Session-Id', sessionId)
      res.setHeader('X-MCP-Profile', enforcedProfile.profileId)
      res.setHeader('X-MCP-Tool-Count', String(registeredToolsCount))
      res.setHeader('X-MCP-Estimated-Schema-Tokens', String(estimatedTokens))
      if (enforcedProfile.clampedByToken) {
        res.setHeader('X-MCP-Token-Policy-Clamped', 'true')
      }
      if (rawSession && !sanitizedSession) {
        res.setHeader('X-MCP-Session-Warning', 'invalid-session-id-replaced')
      }
      const text = await webRes.text()
      const redactedResponse = redactText(text)

      // Record live external MCP session telemetry
      const rpcBody = req.body && typeof req.body === 'object' ? (req.body as { method?: unknown; params?: { name?: unknown } }) : null
      const rpcMethod = typeof rpcBody?.method === 'string' ? rpcBody.method.slice(0, 64) : req.method
      const rpcTool = rpcMethod === 'tools/call' && typeof rpcBody?.params?.name === 'string' ? rpcBody.params.name.slice(0, 80) : null
      const nowIso = new Date().toISOString()
      const responseHadError =
        webRes.status >= 400 ||
        redactedResponse.includes('"isError":true') ||
        redactedResponse.includes('"isError": true')

      const existing = externalMcpSessions.get(sessionId)
      if (existing) {
        existing.agent = agentLabel
        existing.tokenId = caller.tokenId ?? existing.tokenId
        existing.tokenLabel = caller.label
        existing.profileId = enforcedProfile.profileId
        existing.clampedByToken = existing.clampedByToken || enforcedProfile.clampedByToken
        existing.toolCount = registeredToolsCount
        existing.estimatedSchemaTokens = estimatedTokens
        existing.requestCount += 1
        if (rpcMethod === 'tools/call') existing.toolCallCount += 1
        if (responseHadError) existing.errorCount += 1
        if (approvalTriggered) existing.approvalWaitCount += 1
        existing.lastMethod = rpcMethod
        if (rpcTool) existing.lastTool = rpcTool
        existing.lastSeenAt = nowIso
      } else {
        if (externalMcpSessions.size >= 200) {
          const oldestKey = externalMcpSessions.keys().next().value
          if (oldestKey) externalMcpSessions.delete(oldestKey)
        }
        externalMcpSessions.set(sessionId, {
          sessionId,
          agent: agentLabel,
          tokenId: caller.tokenId ?? null,
          tokenLabel: caller.label,
          profileId: enforcedProfile.profileId,
          clampedByToken: enforcedProfile.clampedByToken,
          toolCount: registeredToolsCount,
          estimatedSchemaTokens: estimatedTokens,
          requestCount: 1,
          toolCallCount: rpcMethod === 'tools/call' ? 1 : 0,
          errorCount: responseHadError ? 1 : 0,
          approvalWaitCount: approvalTriggered ? 1 : 0,
          lastMethod: rpcMethod,
          lastTool: rpcTool,
          firstSeenAt: nowIso,
          lastSeenAt: nowIso,
        })
      }
      if (rpcMethod === 'tools/call') {
        hub.publish('mcp_session_activity', {
          sessionId,
          agent: agentLabel,
          profileId: enforcedProfile.profileId,
          tool: rpcTool,
          clampedByToken: enforcedProfile.clampedByToken,
        })
      }

      mcpProtocol2026.recordHeaderRoutingMetric({
        method: rpcMethod,
        toolOrTarget: rpcTool ?? incomingTargetName,
        protocolVersion: MCP_PROTOCOL_2026_VERSION,
        durationMs: Date.now() - mcpReqStarted,
      })

      if (caller.tokenId && redactedResponse.length > 0) {
        const approxOutputTokens = Math.ceil(redactedResponse.length / 4)
        const extraUsd = Number(((approxOutputTokens / 1_000_000) * 0.4).toFixed(6))
        if (extraUsd > 0) {
          await stores.tokens
            .recordSpend(caller.tokenId, extraUsd, {
              toolName: rpcTool ?? incomingMethod,
              clientName: externalClientName,
            })
            .catch(() => undefined)
        }
      }

      await finishExternalHeartbeat(!responseHadError, rpcTool ?? incomingMethod)
      res.send(redactedResponse)
      await server.close().catch(() => undefined)
    } catch (error) {
      res.status(500).json({
        jsonrpc: '2.0',
        error: { code: -32603, message: describeError(error) },
        id: null,
      })
    }
  })

  app.get('/api/mcp/sessions', requireScope('traces:read'), (_req, res) => {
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
      },
    })
  })

  app.get('/api/mcp/profiles', requireScope('traces:read'), async (req, res) => {
    try {
      const stdioEntry = resolve(__dirname, 'agent-env-mcp-server', 'src', 'index.ts')
      const publicBaseUrl = process.env.APP_URL?.trim() || `${req.protocol}://${req.headers.host ?? 'localhost:3000'}`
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
          stdioSnippet: renderHostConfig('json', stdioEntry, { profile: profile.id }),
        }
      })

      sendRedactedJson(res, 200, {
        profiles,
        toolGroups: TOOL_GROUPS.map((g) => ({
          group: g.group,
          count: g.tools.length,
          tools: g.tools,
        })),
        extraBridgeToolCount,
        cursorToolLimit: CURSOR_TOOL_LIMIT,
        estimatedTokensPerToolSchema: ESTIMATED_TOKENS_PER_TOOL_SCHEMA,
        mcpHttpBaseUrl,
        stdioEntryPath: stdioEntry,
      })
    } catch (error) {
      sendRedactedJson(res, 500, { error: describeError(error) })
    }
  })

  // --- Overview & Diagnostics ---
  app.get('/api/overview', requireScope('traces:read'), async (req, res) => {
    try {
      const caller = (req as Request & { caller: AuthenticatedCaller }).caller
      const [
        memories,
        skills,
        tasks,
        taskCounts,
        traceSummary,
        handovers,
        runs,
        pendingApprovals,
        reflections,
        evalSuites,
        evalResults,
        graphEdges,
        hostedApps,
        sources,
        secrets,
        tokens,
        inferenceState,
      ] = await Promise.all([
        stores.memory.list(),
        stores.skills.list(),
        stores.tasks.list({ limit: 100 }),
        stores.tasks.counts(),
        stores.traces.summary(),
        stores.handovers.list(20),
        stores.runs.list(20),
        stores.policies.listApprovals({ status: 'pending' }),
        stores.reflections.list(),
        stores.evals.listSuites(),
        stores.evals.listResults({ limit: 30 }),
        stores.graph.listEdges(),
        stores.apps.list(),
        stores.sources.list(),
        stores.secrets.list(),
        stores.tokens.list(),
        stores.inference.list(),
      ])

      const defaultProvider =
        inferenceState.providers.find((p) => p.id === inferenceState.defaultProviderId) ??
        inferenceState.providers[0] ??
        null

      const stdioEntry = resolve(__dirname, 'agent-env-mcp-server', 'src', 'index.ts')
      const publicBaseUrl = process.env.APP_URL?.trim() || `${req.protocol}://${req.headers.host ?? 'localhost:3000'}`

      sendRedactedJson(res, 200, {
        caller,
        geminiConfigured: isGeminiConfigured(),
        aiConfigured: inferenceState.anyConfigured,
        activeInferenceProvider: defaultProvider
          ? {
              id: defaultProvider.id,
              name: defaultProvider.name,
              apiFormat: defaultProvider.apiFormat,
              defaultModel: defaultProvider.defaultModel,
              configured: defaultProvider.configured,
            }
          : null,
        toolGroups: TOOL_GROUPS,
        totalTools: TOOL_GROUPS.reduce((sum, g) => sum + g.tools.length, 0),
        endpoints: {
          mcpHttpUrl: `${publicBaseUrl.replace(/\/+$/, '')}/mcp`,
          stdioSnippet: renderHostConfig('json', stdioEntry),
        },
        counts: {
          memories: memories.length,
          skills: skills.length,
          tasks: taskCounts,
          traces: traceSummary,
          handovers: handovers.length,
          runs: runs.length,
          activeRuns: runs.filter((r) => ['queued', 'running', 'awaiting_approval', 'cancelling'].includes(r.status)).length,
          pendingApprovals: pendingApprovals.length,
          reflections: reflections.length,
          evalSuites: evalSuites.length,
          evalPassRate:
            evalResults.length > 0
              ? Math.round((evalResults.filter((r) => r.passed).length / evalResults.length) * 100)
              : null,
          graphEdges: graphEdges.length,
          sources: sources.length,
          secrets: secrets.length,
          tokens: tokens.filter((t) => t.active).length,
          dockerAvailable: hostedApps.engine.available,
        },
        recentRuns: runs.slice(0, 6),
        pendingApprovals: pendingApprovals.slice(0, 6),
        openTasks: tasks.filter((t) => t.status !== 'done').slice(0, 8),
        recentReflections: reflections.slice(0, 4),
      })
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
  app.get('/api/runs', requireScope('traces:read'), async (_req, res) => {
    const runs = await stores.runs.list(60)
    sendRedactedJson(res, 200, { runs })
  })

  app.get('/api/runs/:id', requireScope('traces:read'), async (req, res) => {
    const run = await stores.runs.get(req.params.id!)
    if (!run) {
      sendRedactedJson(res, 404, { error: `Nie znaleziono procesu ${req.params.id}.` })
      return
    }
    const [traces, approvals, allSnapshots, reflections, allEvalResults, artifacts] = await Promise.all([
      stores.traces.read({ sessionId: run.sessionId, limit: 200 }),
      stores.policies.listApprovals({ sessionId: run.sessionId }),
      stores.snapshots.list(80),
      stores.reflections.list(run.sessionId),
      stores.evals.listResults({ limit: 120 }),
      stores.artifacts.list({ sessionId: run.sessionId, limit: 50 }),
    ])
    const snapshots = allSnapshots.filter((s) => s.runId === run.id || s.sessionId === run.sessionId)
    const evalRuns = allEvalResults.filter((er) => er.runId === run.id || er.sessionId === run.sessionId)
    sendRedactedJson(res, 200, { run, traces, approvals, snapshots, reflections, evalRuns, artifacts })
  })

  app.post('/api/runs', requireScope('admin'), async (req, res) => {
    const schema = z.object({
      idempotencyKey: z.string().max(120).optional(),
      title: z.string().min(2).max(160),
      prompt: z.string().min(4).max(12_000),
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
      const { replayForkId, ...runPayload } = parsed.data
      const result = await runner.startRun(runPayload)
      if (replayForkId && result.run?.id) {
        await dojoReplayStore.attachLiveRun(replayForkId, result.run.id)
        hub.publish('replay_updated', { forkId: replayForkId, liveDojoRunId: result.run.id })
      }
      sendRedactedJson(res, result.created ? 201 : 200, result)
    } catch (error) {
      sendRedactedJson(res, 500, { error: describeError(error) })
    }
  })

  app.post('/api/runs/:id/cancel', requireScope('admin'), async (req, res) => {
    try {
      const updated = await runner.requestCancel(req.params.id!)
      sendRedactedJson(res, 200, { run: updated })
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  // --- Batch Runner (Parallel DAG Agent Workflows in Dojo) & Global Resource Governor ---
  app.get('/api/batches', requireScope('traces:read'), async (req, res) => {
    const limitRaw = Number.parseInt(String(req.query.limit ?? '40'), 10)
    const limit = Number.isFinite(limitRaw) ? Math.max(1, Math.min(limitRaw, 100)) : 40
    const batches = await batchRunner.list(limit)
    sendRedactedJson(res, 200, { batches })
  })

  app.get('/api/batches/resource-governor', requireScope('traces:read'), async (_req, res) => {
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

  app.patch('/api/batches/resource-governor/config', requireScope('admin'), async (req, res) => {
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

  app.get('/api/dojo/auto-scale', requireScope('traces:read'), async (_req, res) => {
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

  app.patch('/api/dojo/auto-scale', requireScope('admin'), async (req, res) => {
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

  app.post('/api/dojo/auto-scale/simulate', requireScope('traces:read'), async (req, res) => {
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

  app.post('/api/batches/load-balancer/evaluate', requireScope('traces:read'), async (req, res) => {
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

  app.get('/api/batches/:id', requireScope('traces:read'), async (req, res) => {
    const detail = await batchRunner.get(req.params.id!)
    if (!detail) {
      sendRedactedJson(res, 404, { error: `Nie znaleziono batcha ${req.params.id}.` })
      return
    }
    sendRedactedJson(res, 200, detail)
  })

  app.post('/api/batches', requireScope('admin'), async (req, res) => {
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

  app.post('/api/batches/:id/start', requireScope('admin'), async (req, res) => {
    try {
      const batch = await batchRunner.startBatch(req.params.id!)
      sendRedactedJson(res, 200, { batch })
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.post('/api/batches/:id/cancel', requireScope('admin'), async (req, res) => {
    try {
      const batch = await batchRunner.cancelBatch(req.params.id!)
      sendRedactedJson(res, 200, { batch })
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.post('/api/batches/:id/retry', requireScope('admin'), async (req, res) => {
    try {
      const batch = await batchRunner.retryFailed(req.params.id!)
      sendRedactedJson(res, 200, { batch })
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.delete('/api/batches/:id', requireScope('admin'), async (req, res) => {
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

  app.post('/api/tools/invoke', requireScope('admin'), async (req, res) => {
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
        enforcePolicyGates: !parsed.data.bypassApprovalGate,
        onApprovalRequired: (approvalId, tool, reason) => {
          hub.publish('approval_updated', { approvalId, tool, status: 'pending', reason })
        },
      })
      await server.connect(serverTransport)
      closeServer = () => server.close()
      client = new Client({ name: 'operator-tool-bench', version: '0.2.0' })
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
      const latestTraces = await stores.traces.read({ sessionId, tool: parsed.data.tool, limit: 1 })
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
      sendRedactedJson(res, 500, { error: describeError(error) })
    } finally {
      await client?.close().catch(() => undefined)
      await closeServer?.().catch(() => undefined)
    }
  })

  app.get('/api/tools/catalog', requireScope('traces:read'), async (_req, res) => {
    let client: Client | null = null
    let closeServer: (() => Promise<void>) | null = null
    try {
      const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair()
      const { server } = buildMcpServerInstance(stores, { enforcePolicyGates: false })
      await server.connect(serverTransport)
      closeServer = () => server.close()
      client = new Client({ name: 'catalog-reader', version: stores.config.version })
      await client.connect(clientTransport)
      const [{ tools }, bridgeServers, traceAnalysis, recentTraceEvents] = await Promise.all([
        client.listTools(),
        stores.bridge.list(),
        stores.traces.analyze({ limit: 1000 }),
        stores.traces.read({ limit: 240 }),
      ])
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
      const policyMap = new Map<string, { action: string; riskLevel: string }>()
      for (const t of tools) {
        const evalRes = await stores.policies.evaluateToolCall(t.name, {})
        policyMap.set(t.name, { action: evalRes.action, riskLevel: evalRes.riskLevel })
      }
      sendRedactedJson(res, 200, {
        groups: TOOL_GROUPS,
        bridgeNativeToolsCount: tools.filter((t) => t.name.startsWith('bridge_')).length,
        tools: tools.map((t) => {
          const toolStat = statsByTool.get(t.name)
          const healedDoc = stores.mcpValueBooster.getCachedHealedDocstring(t.name)
          const descText = t.description ?? ''
          const schemaText = t.inputSchema ? JSON.stringify(t.inputSchema) : '{}'
          const estimatedSchemaTokens = Math.max(24, Math.ceil((descText.length + schemaText.length) / 4))
          return {
            name: t.name,
            title: t.title ?? t.name,
            description: descText,
            originalDescription: healedDoc?.originalDescription ?? null,
            isHealed: Boolean(healedDoc),
            isMacroTool: t.name.startsWith('macro_') && t.name !== 'macro_tool_execute',
            estimatedSchemaTokens,
            inputSchema: t.inputSchema,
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
        bridgeServers,
      })
    } catch (error) {
      sendRedactedJson(res, 500, { error: describeError(error) })
    } finally {
      await client?.close().catch(() => undefined)
      await closeServer?.().catch(() => undefined)
    }
  })

  // --- Live MCP Resources & Prompts Explorer ---
  async function withInMemoryMcpClient<T>(fn: (client: Client) => Promise<T>): Promise<T> {
    let client: Client | null = null
    let closeServer: (() => Promise<void>) | null = null
    try {
      const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair()
      const { server } = buildMcpServerInstance(stores, { enforcePolicyGates: false })
      await server.connect(serverTransport)
      closeServer = () => server.close()
      client = new Client({ name: 'operator-inspector', version: stores.config.version })
      await client.connect(clientTransport)
      return await fn(client)
    } finally {
      await client?.close().catch(() => undefined)
      await closeServer?.().catch(() => undefined)
    }
  }

  app.get('/api/mcp/resources', requireScope('traces:read'), async (_req, res) => {
    try {
      const data = await withInMemoryMcpClient(async (client) => {
        const [resList, tmplList] = await Promise.all([
          client.listResources(),
          client.listResourceTemplates().catch(() => ({ resourceTemplates: [] })),
        ])
        return {
          resources: resList.resources ?? [],
          resourceTemplates: tmplList.resourceTemplates ?? [],
        }
      })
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
      const result = await withInMemoryMcpClient((client) => client.readResource({ uri: parsed.data.uri }))
      sendRedactedJson(res, 200, { uri: parsed.data.uri, contents: result.contents ?? [] })
    } catch (error) {
      sendRedactedJson(res, 404, { error: describeError(error) })
    }
  })

  app.get('/api/mcp/prompts', requireScope('traces:read'), async (_req, res) => {
    try {
      const result = await withInMemoryMcpClient((client) => client.listPrompts())
      sendRedactedJson(res, 200, { prompts: result.prompts ?? [] })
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
      const result = await withInMemoryMcpClient((client) =>
        client.getPrompt({ name: parsed.data.name, arguments: parsed.data.arguments }),
      )
      sendRedactedJson(res, 200, {
        name: parsed.data.name,
        description: result.description ?? null,
        messages: result.messages ?? [],
      })
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  // --- Context Budget Guard (Auto Spill-to-Artifact, Loop Breaker & Read Cache) ---
  app.get('/api/mcp/guards', requireScope('traces:read'), async (_req, res) => {
    try {
      const status = await stores.contextGuard.getStatus()
      sendRedactedJson(res, 200, status)
    } catch (error) {
      sendRedactedJson(res, 500, { error: describeError(error) })
    }
  })

  app.patch('/api/mcp/guards/config', requireScope('admin'), async (req, res) => {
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

  app.post('/api/mcp/guards/reset', requireScope('admin'), async (req, res) => {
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
      const [artifacts, stats] = await Promise.all([
        stores.artifacts.list({ sessionId, tool, limit }),
        stores.artifacts.stats(),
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
      const result = await stores.artifacts.grep(req.params.id!, parsed.data)
      if (!result) {
        sendRedactedJson(res, 404, { error: 'Nie znaleziono artefaktu.' })
        return
      }
      sendRedactedJson(res, 200, result)
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.delete('/api/artifacts/:id', requireScope('admin'), async (req, res) => {
    try {
      const removed = await stores.artifacts.remove(req.params.id!)
      if (removed) hub.publish('context_guard_updated', { action: 'artifact_deleted', artifactId: req.params.id })
      sendRedactedJson(res, removed ? 200 : 404, { removed })
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  // --- Optimization Journal & Agent Insight Engine ---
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

  app.post('/api/optimization-journal/analyze', requireScope('admin'), async (_req, res) => {
    try {
      const findings = await stores.optimizationJournal.analyzeTracesAndGenerateInsights(stores.traces)
      hub.publish('optimization_journal_updated', { action: 'analyzed', findingsCount: findings.length })
      sendRedactedJson(res, 200, { analyzedAt: new Date().toISOString(), totalFindings: findings.length, findings })
    } catch (error) {
      sendRedactedJson(res, 500, { error: describeError(error) })
    }
  })

  const optimizationPdfSectionEnum = z.enum([
    'executive_summary',
    'refactorings_ledger',
    'macro_patterns',
    'insight_findings',
    'finops_roi',
  ])

  app.get('/api/optimization-journal/export-pdf/history', requireScope('traces:read'), async (_req, res) => {
    try {
      const history = await stores.optimizationJournal.getPdfExportHistory(20)
      sendRedactedJson(res, 200, { history })
    } catch (error) {
      sendRedactedJson(res, 500, { error: describeError(error) })
    }
  })

  app.post('/api/optimization-journal/export-pdf', requireScope('traces:read'), async (req, res) => {
    const schema = z.object({
      reportTitle: z.string().trim().min(3).max(160).optional(),
      skillSlug: z.string().trim().max(120).optional(),
      includedSections: z.array(optimizationPdfSectionEnum).min(1).max(5).optional(),
      includeDiffExcerpts: z.boolean().optional(),
      generatedBy: z.string().trim().max(120).optional(),
      limit: z.number().int().min(1).max(100).optional(),
    })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, {
        error: 'Nieprawidłowe parametry eksportu PDF dziennika optymalizacji agentów.',
        details: parsed.error.flatten(),
      })
      return
    }
    try {
      const report = await stores.optimizationJournal.exportOptimizationJournalPdfReport(
        {
          traces: stores.traces,
          runs: stores.runs,
          patternAnalyzer: stores.patternAnalyzer,
          roiEngine: stores.roiEngine,
          artifacts: stores.artifacts,
          goals: stores.goals,
        },
        parsed.data,
      )
      hub.publish('optimization_journal_updated', {
        action: 'exported_pdf',
        exportId: report.exportId,
        pageCount: report.compiledPdfDocument.pageCount,
        reportSha256: report.reportSha256,
      })
      sendRedactedJson(res, 200, report)
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.get('/api/optimization-journal/export-pdf/download', requireScope('traces:read'), async (req, res) => {
    try {
      const skillSlug =
        typeof req.query.skillSlug === 'string' && req.query.skillSlug.trim()
          ? req.query.skillSlug.trim()
          : undefined
      const includeDiffExcerpts =
        typeof req.query.includeDiffExcerpts === 'string'
          ? req.query.includeDiffExcerpts !== 'false'
          : true
      const allowedSet = new Set([
        'executive_summary',
        'refactorings_ledger',
        'macro_patterns',
        'insight_findings',
        'finops_roi',
      ])
      const rawSections =
        typeof req.query.sections === 'string' && req.query.sections.trim()
          ? req.query.sections
              .split(',')
              .map((s) => s.trim())
              .filter((s): s is z.infer<typeof optimizationPdfSectionEnum> => allowedSet.has(s))
          : undefined

      const report = await stores.optimizationJournal.exportOptimizationJournalPdfReport(
        {
          traces: stores.traces,
          runs: stores.runs,
          patternAnalyzer: stores.patternAnalyzer,
          roiEngine: stores.roiEngine,
          artifacts: stores.artifacts,
          goals: stores.goals,
        },
        {
          skillSlug,
          includedSections: rawSections && rawSections.length > 0 ? rawSections : undefined,
          includeDiffExcerpts,
        },
      )
      const pdfBuffer = Buffer.from(report.compiledPdfDocument.base64Pdf, 'base64')
      res.setHeader('Content-Type', 'application/pdf')
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="${report.compiledPdfDocument.fileName}"`,
      )
      res.setHeader('X-MCP-Export-Id', report.exportId)
      res.setHeader('X-MCP-Report-SHA256', report.reportSha256)
      res.status(200).send(pdfBuffer)
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  // --- Agent Pattern Analyzer & Macro-Tools ---
  app.get('/api/pattern-analyzer', requireScope('traces:read'), async (_req, res) => {
    try {
      const report = await stores.patternAnalyzer.analyze(stores.traces, stores.runs)
      sendRedactedJson(res, 200, report)
    } catch (error) {
      sendRedactedJson(res, 500, { error: describeError(error) })
    }
  })

  app.post('/api/pattern-analyzer/macros', requireScope('admin'), async (req, res) => {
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
      sendRedactedJson(res, 201, { macro })
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.post('/api/pattern-analyzer/macros/:id/execute', requireScope('admin'), async (req, res) => {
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
      client = new Client({ name: 'macro-tool-executor', version: stores.config.version })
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

  app.delete('/api/pattern-analyzer/macros/:id', requireScope('admin'), async (req, res) => {
    try {
      const removed = await stores.patternAnalyzer.deleteMacro(req.params.id!)
      sendRedactedJson(res, removed ? 200 : 404, { removed })
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  // --- Executive FinOps ROI & Purchase Justification Ledger + Cross-Agent Semantic Tool Cache ---
  app.get('/api/roi/business-case', requireScope('traces:read'), async (_req, res) => {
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

  app.patch('/api/roi/config', requireScope('admin'), async (req, res) => {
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

  app.post('/api/roi/cache/store', requireScope('admin'), async (req, res) => {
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

  app.delete('/api/roi/cache', requireScope('admin'), async (req, res) => {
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

  // --- Policies & Approval Gates ---
  app.get('/api/policies', requireScope('traces:read'), async (req, res) => {
    const status = typeof req.query.status === 'string' ? (req.query.status as 'pending' | 'approved' | 'rejected' | 'expired') : undefined
    const [rules, approvals] = await Promise.all([
      stores.policies.listRules(),
      stores.policies.listApprovals(status ? { status } : undefined),
    ])
    sendRedactedJson(res, 200, { rules, approvals })
  })

  app.put('/api/policies/:id', requireScope('admin'), async (req, res) => {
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

  app.post('/api/approvals/:id/decide', requireScope('admin'), async (req, res) => {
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
      const recentTraces = await stores.traces.read({ limit: 350 })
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
  app.get('/api/skills', requireScope('memory:read'), async (_req, res) => {
    const skills = await stores.skills.list()
    sendRedactedJson(res, 200, { skills })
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

  app.post('/api/skills/reindex-vectors', requireScope('admin'), async (_req, res) => {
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

  app.post('/api/skills/pruning/consolidate', requireScope('admin'), async (req, res) => {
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
        { runId, sessionId, limitRuns },
      )
      sendRedactedJson(res, 200, report)
    } catch (error) {
      sendRedactedJson(res, 500, { error: describeError(error) })
    }
  })

  app.post('/api/profiler/apply', requireScope('admin'), async (req, res) => {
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
      const sessions = await listTimelineSessions(stores, limit)
      sendRedactedJson(res, 200, { sessions })
    } catch (error) {
      sendRedactedJson(res, 500, { error: describeError(error) })
    }
  })

  app.get('/api/timeline/sessions/:id', requireScope('traces:read'), async (req, res) => {
    try {
      const detail = await buildAgentTimelineDetail(stores, req.params.id!)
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
  app.get('/api/collaborations', requireScope('traces:read'), async (_req, res) => {
    const sessions = await collabStore.list(50)
    sendRedactedJson(res, 200, { sessions })
  })

  app.get('/api/collaborations/:id', requireScope('traces:read'), async (req, res) => {
    const session = await collabStore.get(req.params.id!)
    if (!session) {
      sendRedactedJson(res, 404, { error: `Nie znaleziono sesji współpracy "${req.params.id}".` })
      return
    }
    const approvals = await stores.policies.listApprovals({ sessionId: session.sessionId })
    sendRedactedJson(res, 200, { session, approvals })
  })

  app.post('/api/collaborations', requireScope('admin'), async (req, res) => {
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

  app.post('/api/collaborations/:id/message', requireScope('admin'), async (req, res) => {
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

  app.post('/api/collaborations/:id/cancel', requireScope('admin'), async (req, res) => {
    try {
      const session = await collabRunner.requestCancel(req.params.id!)
      sendRedactedJson(res, 200, { session })
    } catch (error) {
      sendRedactedJson(res, 404, { error: describeError(error) })
    }
  })

  // --- Agent Interaction Log (Multi-Agent Dialogue, Full-Text Search & Status/Tag Facets) ---
  app.get('/api/interaction-logs', requireScope('traces:read'), async (req, res) => {
    const statusEnum = z.enum(['completed', 'in_progress', 'pending_approval', 'warning', 'error'])
    const boolFlagSchema = z
      .enum(['true', 'false', '1', '0'])
      .transform((v) => v === 'true' || v === '1')
    const querySchema = z.object({
      collaborationId: z.string().trim().max(120).optional(),
      projectId: z.string().trim().max(120).optional(),
      speaker: z.string().trim().max(120).optional(),
      speakerRole: z.enum(['alpha', 'beta', 'operator', 'system', 'orchestrator_agent']).optional(),
      tool: z.string().trim().max(120).optional(),
      kind: z.string().trim().max(240).optional(),
      status: statusEnum.optional(),
      statuses: z.string().trim().max(160).optional(),
      tags: z.string().trim().max(400).optional(),
      tagMode: z.enum(['all', 'any']).optional(),
      source: z.enum(['collab_runner', 'orchestrator', 'manual_mcp', 'collab_backfill']).optional(),
      q: z.string().trim().max(300).optional(),
      searchMode: z.enum(['all_terms', 'any_term', 'exact_phrase']).optional(),
      searchScope: z.enum(['all', 'content_args', 'agents_tools', 'artifacts']).optional(),
      dateFrom: z.string().trim().max(64).optional(),
      dateTo: z.string().trim().max(64).optional(),
      minTokens: z.coerce.number().int().min(0).max(10_000_000).optional(),
      maxTokens: z.coerce.number().int().min(0).max(10_000_000).optional(),
      minDurationMs: z.coerce.number().int().min(0).max(3_600_000).optional(),
      maxDurationMs: z.coerce.number().int().min(0).max(3_600_000).optional(),
      onlyWithTool: boolFlagSchema.optional(),
      onlyWithSharedMemory: boolFlagSchema.optional(),
      onlyWithPaths: boolFlagSchema.optional(),
      onlyMeasuredDuration: boolFlagSchema.optional(),
      sortBy: z.enum(['newest', 'oldest', 'relevance', 'tokens', 'duration_desc', 'duration_asc']).optional(),
      limit: z.coerce.number().int().min(1).max(500).optional(),
    })

    const rawQuery: Record<string, unknown> = {}
    for (const key of [
      'collaborationId',
      'projectId',
      'speaker',
      'speakerRole',
      'tool',
      'kind',
      'status',
      'statuses',
      'tags',
      'tagMode',
      'source',
      'q',
      'searchMode',
      'searchScope',
      'dateFrom',
      'dateTo',
      'minTokens',
      'maxTokens',
      'minDurationMs',
      'maxDurationMs',
      'onlyWithTool',
      'onlyWithSharedMemory',
      'onlyWithPaths',
      'onlyMeasuredDuration',
      'sortBy',
      'limit',
    ]) {
      const val = req.query[key]
      if (typeof val === 'string' && val.trim() !== '') {
        rawQuery[key] = val.trim()
      }
    }

    const parsed = querySchema.safeParse(rawQuery)
    if (!parsed.success) {
      sendRedactedJson(res, 400, {
        error: parsed.error.issues[0]?.message ?? 'Nieprawidłowe parametry filtrowania logów interakcji.',
      })
      return
    }

    if (
      parsed.data.minTokens !== undefined &&
      parsed.data.maxTokens !== undefined &&
      parsed.data.minTokens > parsed.data.maxTokens
    ) {
      sendRedactedJson(res, 400, { error: 'Minimalna liczba tokenów nie może przekraczać maksymalnej.' })
      return
    }
    if (
      parsed.data.minDurationMs !== undefined &&
      parsed.data.maxDurationMs !== undefined &&
      parsed.data.minDurationMs > parsed.data.maxDurationMs
    ) {
      sendRedactedJson(res, 400, { error: 'Minimalny czas wykonania (ms) nie może przekraczać maksymalnego.' })
      return
    }

    const statusesList: Array<'completed' | 'in_progress' | 'pending_approval' | 'warning' | 'error'> = []
    if (parsed.data.status) statusesList.push(parsed.data.status)
    if (parsed.data.statuses) {
      for (const token of parsed.data.statuses.split(',')) {
        const clean = token.trim()
        if (!clean) continue
        const s = statusEnum.safeParse(clean)
        if (!s.success) {
          sendRedactedJson(res, 400, { error: `Nieprawidłowy status logu interakcji: ${clean}` })
          return
        }
        statusesList.push(s.data)
      }
    }

    const tagsList = parsed.data.tags
      ? parsed.data.tags
          .split(',')
          .map((t) => t.trim())
          .filter(Boolean)
          .slice(0, 20)
      : undefined

    try {
      res.setHeader('Cache-Control', 'no-store')
      const result = await stores.interactionLogs.query({
        collaborations: collabStore,
        orchestrator: stores.orchestrator,
        collaborationId: parsed.data.collaborationId,
        projectId: parsed.data.projectId,
        speaker: parsed.data.speaker,
        speakerRole: parsed.data.speakerRole,
        tool: parsed.data.tool,
        kind: parsed.data.kind,
        statuses: statusesList.length > 0 ? Array.from(new Set(statusesList)) : undefined,
        tags: tagsList,
        tagMode: parsed.data.tagMode,
        source: parsed.data.source,
        search: parsed.data.q,
        searchMode: parsed.data.searchMode,
        searchScope: parsed.data.searchScope,
        dateFrom: parsed.data.dateFrom,
        dateTo: parsed.data.dateTo,
        minTokens: parsed.data.minTokens,
        maxTokens: parsed.data.maxTokens,
        minDurationMs: parsed.data.minDurationMs,
        maxDurationMs: parsed.data.maxDurationMs,
        onlyWithTool: parsed.data.onlyWithTool,
        onlyWithSharedMemory: parsed.data.onlyWithSharedMemory,
        onlyWithPaths: parsed.data.onlyWithPaths,
        onlyMeasuredDuration: parsed.data.onlyMeasuredDuration,
        sortBy: parsed.data.sortBy,
        limit: parsed.data.limit ?? 200,
      })
      sendRedactedJson(res, 200, result)
    } catch (error) {
      sendRedactedJson(res, 500, { error: describeError(error) })
    }
  })

  const savedQueryFiltersSchema = z.object({
    q: z.string().trim().max(300).optional(),
    searchMode: z.enum(['all_terms', 'any_term', 'exact_phrase']).optional(),
    searchScope: z.enum(['all', 'content_args', 'agents_tools', 'artifacts']).optional(),
    sortBy: z.enum(['newest', 'oldest', 'relevance', 'tokens', 'duration_desc', 'duration_asc']).optional(),
    statuses: z
      .array(z.enum(['completed', 'in_progress', 'pending_approval', 'warning', 'error']))
      .max(5)
      .optional(),
    tags: z.array(z.string().trim().min(1).max(48)).max(20).optional(),
    tagMode: z.enum(['all', 'any']).optional(),
    collaborationId: z.string().trim().max(120).optional(),
    projectId: z.string().trim().max(120).optional(),
    kind: z.string().trim().max(120).optional(),
    source: z.enum(['', 'collab_runner', 'orchestrator', 'manual_mcp', 'collab_backfill']).optional(),
    speaker: z.string().trim().max(120).optional(),
    speakerRole: z.enum(['', 'alpha', 'beta', 'operator', 'system', 'orchestrator_agent']).optional(),
    tool: z.string().trim().max(120).optional(),
    minDurationMs: z.number().int().min(0).max(3_600_000).nullable().optional(),
    maxDurationMs: z.number().int().min(0).max(3_600_000).nullable().optional(),
    minTokens: z.number().int().min(0).max(10_000_000).nullable().optional(),
    maxTokens: z.number().int().min(0).max(10_000_000).nullable().optional(),
    onlyWithTool: z.boolean().optional(),
    onlyWithSharedMemory: z.boolean().optional(),
    onlyWithPaths: z.boolean().optional(),
    onlyMeasuredDuration: z.boolean().optional(),
    timeWindow: z.enum(['all', '1h', '24h', '7d']).optional(),
    highlightPhrases: z.array(z.string().trim().min(2).max(80)).max(12).optional(),
  })

  app.get('/api/interaction-logs/saved-queries', requireScope('traces:read'), async (_req, res) => {
    try {
      res.setHeader('Cache-Control', 'no-store')
      const queries = await stores.interactionLogs.listSavedQueries()
      sendRedactedJson(res, 200, { queries })
    } catch (error) {
      sendRedactedJson(res, 500, { error: describeError(error) })
    }
  })

  app.post('/api/interaction-logs/saved-queries', requireScope('traces:write'), async (req, res) => {
    const bodySchema = z.object({
      id: z.string().trim().max(80).optional(),
      name: z.string().trim().min(2, 'Nazwa zapytania musi mieć min. 2 znaki.').max(80),
      description: z.string().trim().max(240).optional(),
      pinned: z.boolean().optional(),
      filters: savedQueryFiltersSchema.default({}),
    })
    const parsed = bodySchema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, {
        error: parsed.error.issues[0]?.message ?? 'Nieprawidłowe dane zapisanego zapytania.',
      })
      return
    }
    const f = parsed.data.filters
    if (
      typeof f.minDurationMs === 'number' &&
      typeof f.maxDurationMs === 'number' &&
      f.minDurationMs > f.maxDurationMs
    ) {
      sendRedactedJson(res, 400, { error: 'Minimalny czas wykonania (ms) nie może przekraczać maksymalnego.' })
      return
    }
    if (typeof f.minTokens === 'number' && typeof f.maxTokens === 'number' && f.minTokens > f.maxTokens) {
      sendRedactedJson(res, 400, { error: 'Minimalna liczba tokenów nie może przekraczać maksymalnej.' })
      return
    }
    try {
      res.setHeader('Cache-Control', 'no-store')
      const saved = await stores.interactionLogs.saveQuery({
        id: parsed.data.id,
        name: parsed.data.name,
        description: parsed.data.description,
        pinned: parsed.data.pinned,
        filters: parsed.data.filters,
      })
      hub.publish('interaction_log_updated', { savedQueryId: saved.query.id })
      sendRedactedJson(res, saved.created ? 201 : 200, saved)
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.patch('/api/interaction-logs/saved-queries/:id', requireScope('traces:write'), async (req, res) => {
    const idParam = typeof req.params.id === 'string' ? req.params.id.trim() : ''
    if (!idParam || idParam.length > 80 || !/^[a-zA-Z0-9._:-]+$/.test(idParam)) {
      sendRedactedJson(res, 400, { error: 'Nieprawidłowy identyfikator zapisanego zapytania.' })
      return
    }
    const bodySchema = z.object({
      name: z.string().trim().min(2).max(80).optional(),
      description: z.string().trim().max(240).optional(),
      pinned: z.boolean().optional(),
      filters: savedQueryFiltersSchema.optional(),
      incrementUsage: z.boolean().optional(),
    })
    const parsed = bodySchema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, {
        error: parsed.error.issues[0]?.message ?? 'Nieprawidłowe dane aktualizacji zapytania.',
      })
      return
    }
    try {
      res.setHeader('Cache-Control', 'no-store')
      const updated = await stores.interactionLogs.updateSavedQuery(idParam, parsed.data)
      if (!updated) {
        sendRedactedJson(res, 404, { error: 'Nie znaleziono zapisanego zapytania.' })
        return
      }
      hub.publish('interaction_log_updated', { savedQueryId: updated.id })
      sendRedactedJson(res, 200, { query: updated })
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.delete('/api/interaction-logs/saved-queries/:id', requireScope('traces:write'), async (req, res) => {
    const idParam = typeof req.params.id === 'string' ? req.params.id.trim() : ''
    if (!idParam || idParam.length > 80 || !/^[a-zA-Z0-9._:-]+$/.test(idParam)) {
      sendRedactedJson(res, 400, { error: 'Nieprawidłowy identyfikator zapisanego zapytania.' })
      return
    }
    try {
      res.setHeader('Cache-Control', 'no-store')
      const outcome = await stores.interactionLogs.deleteSavedQuery(idParam)
      if (!outcome.deleted) {
        sendRedactedJson(res, 404, { error: 'Nie znaleziono zapisanego zapytania.' })
        return
      }
      hub.publish('interaction_log_updated', { deletedSavedQueryId: idParam })
      sendRedactedJson(res, 200, outcome)
    } catch (error) {
      sendRedactedJson(res, 500, { error: describeError(error) })
    }
  })

  app.patch('/api/interaction-logs/:id/tags', requireScope('traces:write'), async (req, res) => {
    const idParam = typeof req.params.id === 'string' ? req.params.id.trim() : ''
    if (!idParam || idParam.length > 160 || !/^[a-zA-Z0-9._:-]+$/.test(idParam)) {
      sendRedactedJson(res, 400, { error: 'Nieprawidłowy identyfikator wpisu logu interakcji.' })
      return
    }
    const bodySchema = z.object({
      tags: z.array(z.string().trim().min(1).max(48)).max(20),
    })
    const parsed = bodySchema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, {
        error: parsed.error.issues[0]?.message ?? 'Nieprawidłowa lista tagów (max 20, do 48 znaków).',
      })
      return
    }
    try {
      res.setHeader('Cache-Control', 'no-store')
      const updated = await stores.interactionLogs.updateEntryTags(idParam, parsed.data.tags)
      hub.publish('interaction_log_updated', { entryId: idParam, tags: updated.tags })
      sendRedactedJson(res, 200, updated)
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  // --- Dojo Task Scheduler Service (Persistent Cron / Offline Orchestrator Execution) ---
  app.get('/api/dojo-scheduler/tasks', requireScope('traces:read'), async (req, res) => {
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

  app.post('/api/dojo-scheduler/tasks', requireScope('admin'), async (req, res) => {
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

  app.patch('/api/dojo-scheduler/tasks/:id', requireScope('admin'), async (req, res) => {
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

  app.post('/api/dojo-scheduler/tasks/:id/trigger', requireScope('admin'), async (req, res) => {
    try {
      const outcome = await dojoSchedulerService.triggerTaskNow(req.params.id!, 'manual_ui')
      sendRedactedJson(res, 200, outcome)
    } catch (error) {
      sendRedactedJson(res, 404, { error: describeError(error) })
    }
  })

  app.post('/api/dojo-scheduler/tick', requireScope('admin'), async (_req, res) => {
    try {
      const outcome = await dojoSchedulerService.tickDueTasks(Date.now(), 'cron_tick')
      sendRedactedJson(res, 200, outcome)
    } catch (error) {
      sendRedactedJson(res, 500, { error: describeError(error) })
    }
  })

  app.delete('/api/dojo-scheduler/tasks/:id', requireScope('admin'), async (req, res) => {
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

  app.post('/api/skills/skill-builder/validate-sandbox', requireScope('admin'), async (req, res) => {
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

  app.post('/api/skills', requireScope('admin'), async (req, res) => {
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

  app.delete('/api/skills/:slug', requireScope('admin'), async (req, res) => {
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

  app.post('/api/skills/:slug/rollback', requireScope('admin'), async (req, res) => {
    const schema = z.object({ targetVersion: z.string().min(1).max(20) })
    const parsed = schema.safeParse(req.body)
    if (!parsed.success) {
      sendRedactedJson(res, 400, { error: 'Wskaż docelową wersję (np. v1).' })
      return
    }
    try {
      const caller = (req as Request & { caller: AuthenticatedCaller }).caller
      const result = await stores.skills.rollback(req.params.slug!, parsed.data.targetVersion, caller.label)
      sendRedactedJson(res, 200, result)
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  // --- Eval Suites & Benchmarks ---
  app.get('/api/evals', requireScope('memory:read'), async (req, res) => {
    const skillSlug = typeof req.query.skillSlug === 'string' ? req.query.skillSlug : undefined
    const [suites, results] = await Promise.all([
      stores.evals.listSuites(skillSlug),
      stores.evals.listResults({ skillSlug, limit: 60 }),
    ])
    sendRedactedJson(res, 200, { suites, results })
  })

  app.post('/api/evals/suites', requireScope('admin'), async (req, res) => {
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

  app.delete('/api/evals/suites/:id', requireScope('admin'), async (req, res) => {
    const deleted = await stores.evals.deleteSuite(req.params.id!)
    sendRedactedJson(res, deleted ? 200 : 404, { deleted })
  })

  app.post('/api/evals/suites/:id/run', requireScope('admin'), async (req, res) => {
    const schema = z.object({
      skillVersion: z.string().max(20).optional(),
      idempotencyKey: z.string().max(120).optional(),
    })
    const parsed = schema.safeParse(req.body ?? {})
    const suite = await stores.evals.getSuite(req.params.id!)
    if (!suite) {
      sendRedactedJson(res, 404, { error: 'Nie znaleziono zestawu ewaluacyjnego.' })
      return
    }
    try {
      const started = await runner.startRun({
        idempotencyKey: parsed.success ? parsed.data.idempotencyKey : undefined,
        title: `Benchmark: ${suite.name} (${parsed.success && parsed.data.skillVersion ? parsed.data.skillVersion : 'latest'})`,
        prompt: suite.prompt,
        skillSlug: suite.targetSkillSlug,
        skillVersion: parsed.success ? (parsed.data.skillVersion ?? null) : null,
        evalSuiteId: suite.id,
        allowedToolGroups: suite.allowedToolGroups,
        maxSteps: suite.maxSteps,
        maxDurationMs: suite.timeoutMs,
      })

      // Wait asynchronously and persist evaluation assertions when the run finishes
      void runner
        .waitForCompletion(started.run.id, suite.timeoutMs + 15_000)
        .then(async (completedRun) => {
          const evalRecord = await evaluateRunAgainstSuite(stores, suite, completedRun)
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
    const sessionId = typeof req.query.sessionId === 'string' && req.query.sessionId ? req.query.sessionId : undefined
    const tool = typeof req.query.tool === 'string' && req.query.tool ? req.query.tool : undefined
    const status = req.query.status === 'ok' || req.query.status === 'error' ? req.query.status : undefined
    const limit = Number.parseInt(String(req.query.limit ?? '200'), 10) || 200

    const [events, handoverList] = await Promise.all([
      stores.traces.read({ sessionId, tool, status, limit }),
      stores.handovers.list(500),
    ])
    const analysis = await stores.traces.analyze(
      { sessionId, tool, status, limit: 1000 },
      new Set(handoverList.map((h) => h.sessionId)),
    )
    sendRedactedJson(res, 200, { events, analysis })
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
    const events = await stores.traces.read({ limit: 2000 })
    const event = events.find((e) => e.id === targetId) ?? null
    if (!event) {
      sendRedactedJson(res, 404, { error: `Nie znaleziono śladu ${targetId}.` })
      return
    }
    const sessionArtifacts = await stores.artifacts.list({ sessionId: event.sessionId, limit: 50 })
    sendRedactedJson(res, 200, { event, sessionArtifacts })
  })

  app.get('/api/agents/health', requireScope('traces:read'), async (req, res) => {
    try {
      const agent = typeof req.query.agent === 'string' && req.query.agent.trim() ? req.query.agent.trim() : undefined
      const rawDays = Number.parseInt(String(req.query.days ?? '30'), 10)
      const days = Number.isFinite(rawDays) ? Math.min(Math.max(rawDays, 7), 90) : 30
      const report = await buildAgentHealthReport(stores, { agent, days })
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
      const report = await buildPerformanceHeatmapReport(stores, { days, skill })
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

  app.put('/api/snapshots/config', requireScope('admin'), async (req, res) => {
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

  app.post('/api/snapshots', requireScope('admin'), async (req, res) => {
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

  app.post('/api/snapshots/:id/restore', requireScope('admin'), async (req, res) => {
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

  app.delete('/api/snapshots/:id', requireScope('admin'), async (req, res) => {
    try {
      const deleted = await stores.snapshots.delete(req.params.id!)
      sendRedactedJson(res, deleted ? 200 : 404, { deleted })
    } catch (error) {
      sendRedactedJson(res, 500, { error: describeError(error) })
    }
  })

  app.get('/api/reflections', requireScope('traces:read'), async (req, res) => {
    const sessionId = typeof req.query.sessionId === 'string' && req.query.sessionId ? req.query.sessionId : undefined
    const reports = await stores.reflections.list(sessionId)
    sendRedactedJson(res, 200, { reports })
  })

  app.post('/api/reflections/generate', requireScope('admin'), async (req, res) => {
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
      })
      hub.publish('reflection_created', { reportId: report.id, sessionId: report.sessionId })
      sendRedactedJson(res, 201, { report })
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.post('/api/reflections/:id/proposals/:proposalId/decide', requireScope('admin'), async (req, res) => {
    const schema = z.object({ decision: z.enum(['apply', 'reject']) })
    const parsed = schema.safeParse(req.body)
    if (!parsed.success) {
      sendRedactedJson(res, 400, { error: 'Wymagana decyzja: apply lub reject.' })
      return
    }
    try {
      const caller = (req as Request & { caller: AuthenticatedCaller }).caller
      const report = await stores.reflections.get(req.params.id!)
      if (!report) {
        sendRedactedJson(res, 404, { error: 'Nie znaleziono raportu refleksji.' })
        return
      }
      const proposal = report.proposals.find((p) => p.id === req.params.proposalId)
      if (!proposal) {
        sendRedactedJson(res, 404, { error: 'Nie znaleziono propozycji w raporcie.' })
        return
      }

      if (parsed.data.decision === 'reject') {
        const updated = await stores.reflections.updateProposalStatus(report.id, proposal.id, 'rejected', null)
        sendRedactedJson(res, 200, { report: updated })
        return
      }

      let appliedVersionId: string | null = null
      if (proposal.kind === 'skill_patch') {
        const existingSkill = await stores.skills.read(proposal.targetName)
        const saved = await stores.skills.save({
          name: existingSkill?.name ?? proposal.targetName,
          description: proposal.proposedDescription ?? existingSkill?.description ?? proposal.title,
          instructions: proposal.proposedContent,
          overwrite: true,
          author: caller.label,
          reason: `Zastosowano wnioski z refleksji ${report.id}: ${proposal.title}`,
          reflectionId: report.id,
        })
        appliedVersionId = saved.version.versionId
        await stores.graph.addEdge({
          fromKind: 'reflection',
          fromId: report.id,
          toKind: 'skill',
          toId: saved.record.slug,
          relation: 'improves_skill',
          note: `Utworzono wersję ${saved.version.versionId}`,
          author: caller.label,
        })
      } else {
        const mem = await stores.memory.set(
          proposal.targetName,
          proposal.proposedContent,
          proposal.tags ?? ['reflection', 'lesson-learned'],
          'overwrite',
          { author: caller.label, sessionId: report.sessionId },
        )
        appliedVersionId = 'memory'
        await stores.graph.addEdge({
          fromKind: 'reflection',
          fromId: report.id,
          toKind: 'memory',
          toId: mem.key,
          relation: 'evidences_finding',
          note: proposal.title,
          author: caller.label,
        })
      }

      const updated = await stores.reflections.updateProposalStatus(report.id, proposal.id, 'applied', appliedVersionId)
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
      sendRedactedJson(res, 200, { report: updated, appliedVersionId })
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  // --- Knowledge Graph & Memory ---
  app.get('/api/graph', requireScope('memory:read'), async (_req, res) => {
    const snapshot = await buildGraphSnapshot(stores)
    sendRedactedJson(res, 200, snapshot)
  })

  app.post('/api/graph/edges', requireScope('admin'), async (req, res) => {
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

  app.delete('/api/graph/edges/:id', requireScope('admin'), async (req, res) => {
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

  // --- Memory CRUD ---
  app.get('/api/memory', requireScope('memory:read'), async (req, res) => {
    const q = typeof req.query.q === 'string' ? req.query.q.trim() : ''
    if (q) {
      const search = await stores.memory.search({ query: q, limit: 50, offset: 0 })
      const full = await Promise.all(search.hits.map((h) => stores.memory.get(h.key)))
      sendRedactedJson(res, 200, { items: full.filter(Boolean) })
      return
    }
    const items = await stores.memory.list()
    sendRedactedJson(res, 200, { items })
  })

  app.post('/api/memory', requireScope('admin'), async (req, res) => {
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

  app.delete('/api/memory', requireScope('admin'), async (req, res) => {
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
  app.get('/api/tasks', requireScope('traces:read'), async (_req, res) => {
    const [items, counts, handovers] = await Promise.all([
      stores.tasks.list({ limit: 200 }),
      stores.tasks.counts(),
      stores.handovers.list(50),
    ])
    sendRedactedJson(res, 200, { items, counts, handovers })
  })

  app.post('/api/tasks', requireScope('admin'), async (req, res) => {
    const schema = z.object({
      title: z.string().min(1).max(240),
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

  app.patch('/api/tasks/:id', requireScope('admin'), async (req, res) => {
    const schema = z.object({
      status: z.enum(TASK_STATUSES).optional(),
      title: z.string().min(1).max(240).optional(),
      note: z.string().max(2000).optional(),
    })
    const parsed = schema.safeParse(req.body)
    if (!parsed.success) {
      sendRedactedJson(res, 400, { error: 'Nieprawidłowa aktualizacja zadania.' })
      return
    }
    const caller = (req as Request & { caller: AuthenticatedCaller }).caller
    const updated = await stores.tasks.update(req.params.id!, {
      ...parsed.data,
      agent: caller.label,
    })
    if (!updated) {
      sendRedactedJson(res, 404, { error: 'Nie znaleziono zadania.' })
      return
    }
    sendRedactedJson(res, 200, { task: updated.task, before: updated.before })
  })

  app.delete('/api/tasks/:id', requireScope('admin'), async (req, res) => {
    const removed = await stores.tasks.remove(req.params.id!)
    sendRedactedJson(res, removed ? 200 : 404, { removed })
  })

  // --- Verifiable Goals & Execution Plans ---
  const goalVerifyDeps = {
    config: stores.config,
    memory: stores.memory,
    skills: stores.skills,
    tasks: stores.tasks,
    evals: stores.evals,
  }

  app.get('/api/goals', requireScope('traces:read'), async (req, res) => {
    try {
      const statusRaw = typeof req.query.status === 'string' ? req.query.status : undefined
      const status =
        statusRaw && (GOAL_STATUSES as readonly string[]).includes(statusRaw)
          ? (statusRaw as (typeof GOAL_STATUSES)[number])
          : undefined
      const [items, counts] = await Promise.all([stores.goals.list({ status, limit: 100 }), stores.goals.counts()])
      sendRedactedJson(res, 200, { items, counts })
    } catch (error) {
      sendRedactedJson(res, 500, { error: describeError(error) })
    }
  })

  app.post('/api/goals', requireScope('admin'), async (req, res) => {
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

  app.get('/api/goals/:id', requireScope('traces:read'), async (req, res) => {
    const goal = await stores.goals.get(req.params.id!)
    if (!goal) {
      sendRedactedJson(res, 404, { error: 'Nie znaleziono celu.' })
      return
    }
    sendRedactedJson(res, 200, { goal })
  })

  app.patch('/api/goals/:id', requireScope('admin'), async (req, res) => {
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

  app.post('/api/goals/:id/verify', requireScope('admin'), async (req, res) => {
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

  app.post('/api/goals/:id/checkpoints', requireScope('admin'), async (req, res) => {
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

  app.get('/api/goals/:id/brief', requireScope('traces:read'), async (req, res) => {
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

  app.delete('/api/goals/:id', requireScope('admin'), async (req, res) => {
    const removed = await stores.goals.remove(req.params.id!)
    if (removed) hub.publish('goals_updated', { action: 'deleted', goalId: req.params.id })
    sendRedactedJson(res, removed ? 200 : 404, { removed })
  })

  // --- Workspace Explorer & Sources ---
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
      const fullPath = resolveInside(stores.config.workspaceDir, relPath)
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
    const [sources, catalogInfo] = await Promise.all([
      stores.sources.list(),
      stores.sources.catalogInfo(),
    ])
    sendRedactedJson(res, 200, {
      sources: sources.map((s) => ({
        ...s,
        cachedCount: catalogInfo.get(s.id)?.count ?? null,
      })),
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
      const skills = query
        ? entries.filter((s) => s.name.toLowerCase().includes(query) || s.description.toLowerCase().includes(query))
        : entries
      sendRedactedJson(res, 200, { source, fetchedAt: result.catalog.fetchedAt, skills: skills.slice(0, 80) })
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.post('/api/sources/:id/import', requireScope('admin'), async (req, res) => {
    const schema = z.object({
      name: z.string().min(1).max(120),
      overwrite: z.boolean().default(true),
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
      const catalogRes = await loadCatalog({
        source,
        store: stores.sources,
        config: stores.config,
        refresh: false,
      })
      const entry = entryFor(catalogRes.catalog.entries, parsed.data.name)
      if (!entry) {
        sendRedactedJson(res, 404, { error: `Nie znaleziono skilla "${parsed.data.name}" w tym źródle.` })
        return
      }
      const imported = await importSkillEntry({
        source,
        entry,
        skills: stores.skills,
        config: stores.config,
        agent: caller.label,
        overwrite: parsed.data.overwrite,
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
    const publicBaseUrl = process.env.APP_URL?.trim() || `${req.protocol}://${req.headers.host ?? 'localhost:3000'}`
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

  app.post('/api/tokens', requireScope('admin'), async (req, res) => {
    const schema = z.object({
      label: z.string().min(1).max(80),
      role: z.enum(['admin', 'agent']).default('agent'),
      scopes: z.array(z.enum(SCOPES)).optional(),
      mcpProfile: z.enum(MCP_PROFILE_IDS).nullable().optional(),
      mcpAllowedGroups: z.array(z.string().min(1).max(40)).max(32).nullable().optional(),
      defaultSessionId: z.string().max(64).nullable().optional(),
      expiresInDays: z.number().int().min(1).max(3650).nullable().optional(),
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

  app.delete('/api/tokens/:id', requireScope('admin'), async (req, res) => {
    const revoked = await stores.tokens.revoke(req.params.id!)
    if (!revoked) {
      sendRedactedJson(res, 404, { error: 'Nie znaleziono tokenu.' })
      return
    }
    sendRedactedJson(res, 200, { token: revoked })
  })

  app.post('/api/secrets', requireScope('admin'), async (req, res) => {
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

  app.delete('/api/secrets/:name', requireScope('admin'), async (req, res) => {
    const removed = await stores.secrets.remove(req.params.name!)
    sendRedactedJson(res, removed ? 200 : 404, { removed })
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

  app.post('/api/cloudflare/projects', requireScope('admin'), async (req, res) => {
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

  app.post('/api/cloudflare/deploy', requireScope('admin'), async (req, res) => {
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

  app.delete('/api/cloudflare/projects/:name/deployments/:deploymentId', requireScope('admin'), async (req, res) => {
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

  app.delete('/api/cloudflare/projects/:name', requireScope('admin'), async (req, res) => {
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

  app.post('/api/cloudflare/export-report', requireScope('memory:read'), async (req, res) => {
    const schema = z.object({
      format: z.enum(['pdf', 'csv', 'both']).default('pdf'),
      projectName: z.string().max(100).nullable().optional(),
      statusFilter: z.enum(['all', 'succeeded', 'failed', 'in_progress', 'canceled']).default('all'),
      environmentFilter: z.enum(['all', 'production', 'preview']).default('all'),
      searchQuery: z.string().max(200).default(''),
    })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, {
        error: parsed.error.issues[0]?.message ?? 'Nieprawidłowe parametry eksportu raportu Cloudflare Pages.',
      })
      return
    }

    try {
      const caller = (req as Request & { caller: AuthenticatedCaller }).caller
      const status = await stores.pages.getStatus(false)
      const localDeployments = await stores.pagesStore.list(undefined, 500)

      let projects: Awaited<ReturnType<typeof stores.pages.listProjects>> = []
      let remoteDeployments: Awaited<ReturnType<typeof stores.pages.listDeployments>>['deployments'] = []

      if (status.configured) {
        try {
          projects = await stores.pages.listProjects()
          const targetProj = parsed.data.projectName?.trim()
          if (targetProj) {
            const depData = await stores.pages.listDeployments(targetProj)
            remoteDeployments = depData.deployments
          } else {
            const settled = await Promise.allSettled(
              projects.slice(0, 10).map((proj) => stores.pages.listDeployments(proj.name)),
            )
            for (const item of settled) {
              if (item.status === 'fulfilled') {
                remoteDeployments.push(...item.value.deployments)
              }
            }
          }
        } catch {
          // Graceful fallback to local MCP deployment records when remote Cloudflare API is unreachable
        }
      }

      const report = generateCloudflarePagesStatisticsReport({
        request: {
          format: parsed.data.format,
          projectName: parsed.data.projectName ?? null,
          statusFilter: parsed.data.statusFilter,
          environmentFilter: parsed.data.environmentFilter,
          searchQuery: parsed.data.searchQuery,
        },
        generatedBy: caller?.label ?? 'operator',
        status,
        projects,
        remoteDeployments,
        localDeployments,
      })

      const safePayload = redactMessage({ report })
      if (safePayload.report.pdf && report.pdf) {
        // Preserve binary PDF Base64 stream integrity (already redacted prior to PDF compilation)
        safePayload.report.pdf.base64 = report.pdf.base64
      }
      res
        .status(200)
        .setHeader('Content-Type', 'application/json; charset=utf-8')
        .setHeader('Cache-Control', 'no-store')
        .send(JSON.stringify(safePayload))
    } catch (error) {
      sendRedactedJson(res, 500, { error: describeError(error) })
    }
  })

  // --- Git Repository Controls ---
  app.get('/api/git/status', requireScope('memory:read'), async (_req, res) => {
    try {
      const [status, branches, log] = await Promise.all([
        stores.git.status(),
        stores.git.listBranches(),
        stores.git.log(25),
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
      const result = await stores.git.diff({ path: pathArg, staged })
      sendRedactedJson(res, 200, result)
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.post('/api/git/init', requireScope('admin'), async (req, res) => {
    const schema = z.object({ defaultBranch: z.string().min(1).max(80).default('main') })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, { error: 'Nieprawidłowa nazwa gałęzi domyślnej.' })
      return
    }
    try {
      const outcome = await stores.git.initRepo(parsed.data.defaultBranch)
      hub.publish('git_updated', { action: 'init', branch: outcome.branch })
      sendRedactedJson(res, 200, outcome)
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.post('/api/git/branch', requireScope('admin'), async (req, res) => {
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
      const outcome = await stores.git.branchMutation(parsed.data)
      hub.publish('git_updated', { action: outcome.action, branch: outcome.branch })
      sendRedactedJson(res, 200, outcome)
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.post('/api/git/commit', requireScope('admin'), async (req, res) => {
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
      const outcome = await stores.git.commit({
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

  app.post('/api/sqlite/databases', requireScope('admin'), async (req, res) => {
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

  app.delete('/api/sqlite/databases/:name', requireScope('admin'), async (req, res) => {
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

  app.post('/api/sqlite/databases/:name/execute', requireScope('admin'), async (req, res) => {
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

  // --- External MCP Bridge ---
  app.get('/api/mcp-bridge/servers', requireScope('traces:read'), async (_req, res) => {
    const servers = await stores.bridge.list()
    sendRedactedJson(res, 200, { servers })
  })

  app.post('/api/mcp-bridge/servers', requireScope('admin'), async (req, res) => {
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
      sendRedactedJson(res, 201, { server: finalServer, syncWarning })
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.patch('/api/mcp-bridge/servers/:id', requireScope('admin'), async (req, res) => {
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
      sendRedactedJson(res, 200, { server: serverRecord })
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.post('/api/mcp-bridge/servers/:id/sync', requireScope('admin'), async (req, res) => {
    try {
      const serverRecord = await stores.bridge.sync(req.params.id!)
      hub.publish('mcp_bridge_updated', {
        action: serverRecord.pinStatus === 'drift_detected' ? 'drift_detected' : 'synced',
        serverId: serverRecord.id,
        tools: serverRecord.tools.length,
        pinStatus: serverRecord.pinStatus,
        driftCount: serverRecord.driftEvents.length,
      })
      sendRedactedJson(res, 200, { server: serverRecord })
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.post('/api/mcp-bridge/servers/:id/repin', requireScope('admin'), async (req, res) => {
    try {
      const serverRecord = await stores.bridge.repin(req.params.id!)
      hub.publish('mcp_bridge_updated', {
        action: 'repinned',
        serverId: serverRecord.id,
        pinStatus: serverRecord.pinStatus,
        pinnedFingerprint: serverRecord.pinnedFingerprint,
      })
      sendRedactedJson(res, 200, { server: serverRecord })
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.post('/api/mcp-bridge/servers/:id/call', requireScope('admin'), async (req, res) => {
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
    try {
      const outcome = await stores.bridge.callTool(req.params.id!, parsed.data.toolName, parsed.data.arguments)
      const durationMs = Date.now() - started
      const extraSecrets = await stores.secrets.rawValues().catch(() => [])
      const post = await stores.contextGuard.processAfterToolCall({
        sessionId,
        agent: caller.label,
        tool: `bridge:${outcome.serverName}:${outcome.toolName}`,
        args: parsed.data.arguments,
        readOnlyHint: false,
        result: {
          isError: outcome.isError,
          content: [{ type: 'text', text: outcome.text }],
        },
        extraSecrets,
      })
      const finalText =
        (post.result.content ?? [])
          .filter((c) => c.type === 'text' && typeof c.text === 'string')
          .map((c) => c.text!)
          .join('\n') || outcome.text
      const traceEvent = stores.traces.record({
        sessionId,
        agent: caller.label,
        kind: 'tool',
        tool: `bridge:${outcome.serverName}:${outcome.toolName}`,
        status: outcome.isError ? 'error' : 'ok',
        durationMs,
        args: JSON.stringify(parsed.data.arguments).slice(0, 500),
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
        },
      })
    } catch (error) {
      const durationMs = Date.now() - started
      const errMsg = describeError(error)
      stores.traces.record({
        sessionId,
        agent: caller.label,
        kind: 'tool',
        tool: `bridge:${req.params.id}:${parsed.data.toolName}`,
        status: 'error',
        durationMs,
        args: JSON.stringify(parsed.data.arguments).slice(0, 500),
        error: errMsg.slice(0, 400),
      })
      await stores.traces.waitForPending()
      sendRedactedJson(res, 400, { error: errMsg })
    }
  })

  app.delete('/api/mcp-bridge/servers/:id', requireScope('admin'), async (req, res) => {
    try {
      const outcome = await stores.bridge.remove(req.params.id!)
      hub.publish('mcp_bridge_updated', { action: 'removed', serverId: outcome.id })
      sendRedactedJson(res, 200, outcome)
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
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
      client = new Client({ name: 'automation-runner', version: stores.config.version })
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

  // --- Automations REST API ---
  app.get('/api/automations', requireScope('traces:read'), async (_req, res) => {
    const all = await stores.automations.listAll()
    sendRedactedJson(res, 200, {
      ...all,
      webhooks: all.webhooks.map(({ secretHash: _omit, ...pub }) => pub),
    })
  })

  app.post('/api/automations/cron', requireScope('admin'), async (req, res) => {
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

  app.patch('/api/automations/cron/:id', requireScope('admin'), async (req, res) => {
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

  app.post('/api/automations/cron/:id/run', requireScope('admin'), async (req, res) => {
    const job = await stores.automations.getCronJob(req.params.id!)
    if (!job) {
      sendRedactedJson(res, 404, { error: 'Nie znaleziono zadania cron.' })
      return
    }
    const result = await runCronJobNow(job)
    sendRedactedJson(res, 200, result)
  })

  app.delete('/api/automations/cron/:id', requireScope('admin'), async (req, res) => {
    try {
      const outcome = await stores.automations.deleteCronJob(req.params.id!)
      hub.publish('automation_triggered', { action: 'cron_deleted', sourceId: outcome.id })
      sendRedactedJson(res, 200, outcome)
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.post('/api/automations/webhooks', requireScope('admin'), async (req, res) => {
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

  app.delete('/api/automations/webhooks/:id', requireScope('admin'), async (req, res) => {
    try {
      const outcome = await stores.automations.deleteWebhook(req.params.id!)
      hub.publish('automation_triggered', { action: 'webhook_deleted', sourceId: outcome.id })
      sendRedactedJson(res, 200, outcome)
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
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

  // --- Interactive Browser Sessions REST API (MCP Browser Studio) ---
  app.get('/api/browser/sessions', requireScope('traces:read'), async (_req, res) => {
    const info = await browserInfo(stores.config.browserBin, stores.config.browserTimeoutMs)
    sendRedactedJson(res, 200, {
      browserAvailable: info.available,
      browserCommand: info.command,
      browserVersion: info.version,
      isHeadlessShell: Boolean(info.isHeadlessShell),
      browserHint: info.available ? null : info.hint,
      toolsCount: 21,
      capabilities: [
        'cdp-live-viewport',
        'set-of-marks-refs',
        'network-waterfall',
        'console-capture',
        'responsive-emulation',
        'structured-extract',
        'atomic-macros',
        'visual-regression-diff',
        'ssrf-guard',
      ],
      sessions: stores.browserSessions.listSessions(),
    })
  })

  app.post('/api/browser/sessions', requireScope('admin'), async (req, res) => {
    const schema = z.object({
      url: z.string().min(1).max(2000),
      preset: z.enum(['desktop', 'wide', 'tablet', 'mobile', 'custom']).default('desktop'),
      width: z.number().int().min(320).max(1920).optional(),
      height: z.number().int().min(240).max(1200).optional(),
      waitMs: z.number().int().min(150).max(15_000).default(1000),
      includeScreenshot: z.boolean().default(true),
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

  app.get('/api/browser/sessions/:id/devtools', requireScope('traces:read'), async (req, res) => {
    try {
      const consoleLevel = typeof req.query.consoleLevel === 'string' ? req.query.consoleLevel : 'all'
      const networkFilter = typeof req.query.networkFilter === 'string' ? req.query.networkFilter : undefined
      const failedOnly = req.query.failedOnly === 'true' || req.query.failedOnly === '1'
      const limitRaw = Number(req.query.limit ?? 100)
      const limit = Number.isFinite(limitRaw) ? Math.max(1, Math.min(limitRaw, 200)) : 100
      const devtools = await stores.browserSessions.getDevToolsSnapshot(req.params.id!, {
        consoleLevel,
        networkFilter,
        failedOnly,
        limit,
      })
      sendRedactedJson(res, 200, devtools)
    } catch (error) {
      sendRedactedJson(res, 404, { error: describeError(error) })
    }
  })

  app.post('/api/browser/sessions/:id/action', requireScope('admin'), async (req, res) => {
    const macroStepSchema = z.object({
      action: z.enum([
        'navigate',
        'click',
        'hover',
        'type',
        'select',
        'press_key',
        'scroll',
        'wait_for',
        'extract',
        'viewport',
        'back',
        'forward',
        'reload',
      ]),
      url: z.string().max(2000).optional(),
      target: z.string().max(400).optional(),
      selector: z.string().max(400).optional(),
      ref: z.string().max(32).optional(),
      text: z.string().max(4000).optional(),
      clear: z.boolean().optional(),
      submit: z.boolean().optional(),
      value: z.string().max(400).optional(),
      label: z.string().max(400).optional(),
      checked: z.boolean().optional(),
      key: z.string().max(40).optional(),
      direction: z.enum(['up', 'down', 'top', 'bottom']).optional(),
      amountPx: z.number().int().min(50).max(5000).optional(),
      mode: z.enum(['markdown', 'links', 'tables', 'forms', 'metadata', 'headings', 'a11y_tree', 'selector_text']).optional(),
      preset: z.enum(['desktop', 'wide', 'tablet', 'mobile', 'custom']).optional(),
      width: z.number().int().min(320).max(1920).optional(),
      height: z.number().int().min(240).max(1200).optional(),
      timeoutMs: z.number().int().min(200).max(20_000).optional(),
      waitMs: z.number().int().min(50).max(15_000).optional(),
    })

    const schema = z.object({
      action: z.enum([
        'navigate',
        'back',
        'forward',
        'reload',
        'click',
        'hover',
        'type',
        'select',
        'press_key',
        'scroll',
        'wait_for',
        'viewport',
        'inspect',
        'screenshot',
        'extract',
        'clear_cookies',
        'macro',
      ]),
      url: z.string().max(2000).optional(),
      target: z.string().max(400).optional(),
      selector: z.string().max(400).optional(),
      ref: z.string().max(32).optional(),
      x: z.number().min(0).max(3840).optional(),
      y: z.number().min(0).max(2160).optional(),
      text: z.string().max(4000).optional(),
      clear: z.boolean().optional(),
      submit: z.boolean().optional(),
      value: z.string().max(400).optional(),
      label: z.string().max(400).optional(),
      checked: z.boolean().optional(),
      key: z.string().max(40).optional(),
      direction: z.enum(['up', 'down', 'top', 'bottom']).optional(),
      amountPx: z.number().int().min(50).max(5000).optional(),
      preset: z.enum(['desktop', 'wide', 'tablet', 'mobile', 'custom']).optional(),
      width: z.number().int().min(320).max(1920).optional(),
      height: z.number().int().min(240).max(1200).optional(),
      mobile: z.boolean().optional(),
      fullPage: z.boolean().optional(),
      mode: z.enum(['markdown', 'links', 'tables', 'forms', 'metadata', 'headings', 'a11y_tree', 'selector_text']).optional(),
      timeoutMs: z.number().int().min(200).max(20_000).optional(),
      waitMs: z.number().int().min(50).max(15_000).optional(),
      includeScreenshot: z.boolean().default(true),
      steps: z.array(macroStepSchema).max(20).optional(),
      stopOnError: z.boolean().optional(),
    })

    const parsed = schema.safeParse(req.body)
    if (!parsed.success) {
      sendRedactedJson(res, 400, { error: parsed.error.issues[0]?.message ?? 'Nieprawidłowa akcja sesji przeglądarki.' })
      return
    }
    try {
      const sessionId = req.params.id!
      const d = parsed.data
      if (d.action === 'screenshot') {
        const shot = await stores.browserSessions.captureSessionScreenshot(sessionId, undefined, {
          fullPage: d.fullPage,
          returnBase64: true,
        })
        sendRedactedJson(res, 200, { screenshot: shot })
        return
      }
      if (d.action === 'extract') {
        const extracted = await stores.browserSessions.extract(sessionId, {
          mode: d.mode ?? 'markdown',
          selector: d.selector ?? d.target,
        })
        sendRedactedJson(res, 200, { extracted })
        return
      }
      if (d.action === 'clear_cookies') {
        const outcome = await stores.browserSessions.clearCookies(sessionId)
        sendRedactedJson(res, 200, outcome)
        return
      }
      if (d.action === 'macro') {
        if (!d.steps || d.steps.length === 0) throw new Error('Wymagana lista kroków "steps".')
        const macroResult = await stores.browserSessions.runMacro(sessionId, d.steps, {
          includeScreenshot: d.includeScreenshot,
          stopOnError: d.stopOnError,
        })
        sendRedactedJson(res, 200, { macroResult, snapshot: macroResult.finalSnapshot })
        return
      }

      let snapshot
      if (d.action === 'navigate') {
        if (!d.url) throw new Error('Wymagany parametr "url".')
        snapshot = await stores.browserSessions.navigate(sessionId, {
          url: d.url,
          waitMs: d.waitMs,
          includeScreenshot: d.includeScreenshot,
        })
      } else if (d.action === 'back' || d.action === 'forward' || d.action === 'reload') {
        snapshot = await stores.browserSessions.history(sessionId, {
          direction: d.action,
          waitMs: d.waitMs,
          includeScreenshot: d.includeScreenshot,
        })
      } else if (d.action === 'click') {
        snapshot = await stores.browserSessions.click(sessionId, {
          ref: d.ref,
          target: d.target,
          selector: d.selector,
          x: d.x,
          y: d.y,
          waitMs: d.waitMs,
          includeScreenshot: d.includeScreenshot,
        })
      } else if (d.action === 'hover') {
        snapshot = await stores.browserSessions.hover(sessionId, {
          ref: d.ref,
          target: d.target,
          selector: d.selector,
          includeScreenshot: d.includeScreenshot,
        })
      } else if (d.action === 'type') {
        snapshot = await stores.browserSessions.type(sessionId, {
          ref: d.ref,
          target: d.target,
          selector: d.selector,
          text: d.text ?? '',
          clear: d.clear,
          submit: d.submit,
          waitMs: d.waitMs,
          includeScreenshot: d.includeScreenshot,
        })
      } else if (d.action === 'select') {
        snapshot = await stores.browserSessions.selectOption(sessionId, {
          ref: d.ref,
          target: d.target,
          selector: d.selector,
          value: d.value,
          label: d.label,
          checked: d.checked,
          waitMs: d.waitMs,
          includeScreenshot: d.includeScreenshot,
        })
      } else if (d.action === 'press_key') {
        if (!d.key) throw new Error('Wymagany parametr "key".')
        snapshot = await stores.browserSessions.pressKey(sessionId, {
          key: d.key,
          waitMs: d.waitMs,
          includeScreenshot: d.includeScreenshot,
        })
      } else if (d.action === 'scroll') {
        snapshot = await stores.browserSessions.scroll(sessionId, {
          direction: d.direction,
          amountPx: d.amountPx,
          ref: d.ref,
          target: d.target,
          selector: d.selector,
          includeScreenshot: d.includeScreenshot,
        })
      } else if (d.action === 'wait_for') {
        snapshot = await stores.browserSessions.waitFor(sessionId, {
          text: d.text,
          selector: d.selector ?? d.target,
          timeoutMs: d.timeoutMs,
          includeScreenshot: d.includeScreenshot,
        })
      } else if (d.action === 'viewport') {
        snapshot = await stores.browserSessions.setViewport(sessionId, {
          preset: d.preset,
          width: d.width,
          height: d.height,
          mobile: d.mobile,
          includeScreenshot: d.includeScreenshot,
        })
      } else {
        snapshot = await stores.browserSessions.inspect(sessionId, {
          selector: d.selector,
          includeScreenshot: d.includeScreenshot,
        })
      }
      sendRedactedJson(res, 200, { snapshot })
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.delete('/api/browser/sessions/:id', requireScope('admin'), async (req, res) => {
    const outcome = await stores.browserSessions.closeSession(req.params.id!)
    sendRedactedJson(res, 200, outcome)
  })

  // --- Visual Regression Baselines & Pixel/DOM Diff REST API ---
  app.get('/api/browser/baselines', requireScope('traces:read'), async (_req, res) => {
    try {
      const baselines = await stores.browserSessions.listVisualBaselines()
      sendRedactedJson(res, 200, { count: baselines.length, baselines })
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.post('/api/browser/sessions/:id/visual-baseline', requireScope('admin'), async (req, res) => {
    const schema = z.object({
      name: z.string().min(1).max(80),
    })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, { error: 'Podaj nazwę punktu odniesienia (name).' })
      return
    }
    try {
      const baseline = await stores.browserSessions.saveVisualBaseline(req.params.id!, parsed.data)
      sendRedactedJson(res, 201, { baseline })
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.post('/api/browser/sessions/:id/visual-diff', requireScope('admin'), async (req, res) => {
    const schema = z.object({
      name: z.string().min(1).max(80),
      maxDiffPercent: z.number().min(0).max(100).default(1.0),
      pixelTolerance: z.number().int().min(0).max(128).default(14),
      includeImages: z.boolean().default(true),
    })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, { error: 'Podaj poprawną nazwę baseline i parametry diff.' })
      return
    }
    try {
      const report = await stores.browserSessions.diffAgainstBaseline(req.params.id!, parsed.data)
      sendRedactedJson(res, 200, { report })
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.delete('/api/browser/baselines/:name', requireScope('admin'), async (req, res) => {
    try {
      const outcome = await stores.browserSessions.deleteVisualBaseline(req.params.name!)
      sendRedactedJson(res, outcome.deleted ? 200 : 404, outcome)
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  // --- Multi-Provider AI Inference REST API ---
  app.get('/api/inference/providers', requireScope('traces:read'), async (_req, res) => {
    const [state, secretMeta] = await Promise.all([stores.inference.list(), stores.secrets.list()])
    sendRedactedJson(res, 200, {
      ...state,
      availableSecrets: secretMeta.map((s) => s.name),
    })
  })

  app.post('/api/inference/providers', requireScope('admin'), async (req, res) => {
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

  app.patch('/api/inference/providers/:id', requireScope('admin'), async (req, res) => {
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

  app.post('/api/inference/providers/:id/default', requireScope('admin'), async (req, res) => {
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

  app.post('/api/inference/providers/:id/test', requireScope('admin'), async (req, res) => {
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
          totalTokens: result.ok ? 48 : 0,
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

  app.post('/api/inference/complete', requireScope('admin'), async (req, res) => {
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

  app.post('/api/inference/latency-monitor/probe', requireScope('admin'), async (req, res) => {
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

  app.delete('/api/inference/providers/:id', requireScope('admin'), async (req, res) => {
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

  app.post('/api/rag/ingest', requireScope('admin'), async (req, res) => {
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

  app.post('/api/rag/index-workspace', requireScope('admin'), async (req, res) => {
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

  app.delete('/api/rag/documents/:id', requireScope('admin'), async (req, res) => {
    const deleted = await stores.rag.deleteDocument(req.params.id!)
    if (deleted) hub.publish('rag_updated', { action: 'doc_deleted', docId: req.params.id! })
    sendRedactedJson(res, deleted ? 200 : 404, { deleted })
  })

  app.delete('/api/rag/collections/:name', requireScope('admin'), async (req, res) => {
    const removedCount = await stores.rag.deleteCollection(req.params.name!)
    if (removedCount > 0) hub.publish('rag_updated', { action: 'collection_deleted', collection: req.params.name! })
    sendRedactedJson(res, 200, { removedCount })
  })

  // --- Multi-Step Workflows & Pipelines ---
  app.get('/api/workflows', requireScope('traces:read'), async (_req, res) => {
    const [workflows, runs] = await Promise.all([
      stores.workflows.list(),
      stores.workflows.listRuns(undefined, 40),
    ])
    sendRedactedJson(res, 200, { workflows, runs })
  })

  app.post('/api/workflows', requireScope('admin'), async (req, res) => {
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

  app.post('/api/workflows/:id/run', requireScope('admin'), async (req, res) => {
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
        const client = new Client({ name: 'mcp-aio-workflow-runner', version: '0.6.0' })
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

  app.delete('/api/workflows/:id', requireScope('admin'), async (req, res) => {
    const deleted = await stores.workflows.delete(req.params.id!)
    if (deleted) hub.publish('workflows_updated', { action: 'deleted', workflowId: req.params.id! })
    sendRedactedJson(res, deleted ? 200 : 404, { deleted })
  })

  // --- Professional 12-Domain Workflow Catalog & Task Matcher ---
  app.get('/api/workflows/catalog', requireScope('traces:read'), async (_req, res) => {
    const saved = await stores.workflows.list()
    const installedIds = saved.map((w) => w.id)
    sendRedactedJson(res, 200, {
      totalDomains: PROFESSIONAL_WORKFLOW_CATALOG.length,
      installedIds,
      catalog: PROFESSIONAL_WORKFLOW_CATALOG,
    })
  })

  app.post('/api/workflows/match', requireScope('traces:read'), async (req, res) => {
    const schema = z.object({
      task: z.string().min(2).max(2000),
      domain: z
        .enum([
          'all',
          'engineering',
          'qa_e2e',
          'security',
          'frontend_ux',
          'backend_api',
          'devops_release',
          'debugging',
          'data_sql',
          'web_research',
          'ai_evals',
          'architecture_docs',
          'incident_response',
        ])
        .default('all'),
      limit: z.number().int().min(1).max(12).default(4),
    })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, { error: 'Opisz zadanie (min. 2 znaki), aby dobrać workflow.' })
      return
    }
    const matches = matchProfessionalWorkflows(parsed.data.task, {
      domainFilter: parsed.data.domain as ProfessionalWorkflowDomain | 'all',
      limit: parsed.data.limit,
    })
    sendRedactedJson(res, 200, {
      task: parsed.data.task,
      totalCatalogDomains: PROFESSIONAL_WORKFLOW_CATALOG.length,
      matches,
    })
  })

  app.post('/api/workflows/catalog/install', requireScope('admin'), async (req, res) => {
    const schema = z.object({
      templateId: z.string().min(1).max(80),
      customName: z.string().max(120).optional(),
    })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, { error: 'Wymagany parametr templateId.' })
      return
    }
    const tpl = PROFESSIONAL_WORKFLOW_CATALOG.find((w) => w.id === parsed.data.templateId)
    if (!tpl) {
      sendRedactedJson(res, 404, { error: `Nie znaleziono szablonu workflow "${parsed.data.templateId}".` })
      return
    }
    try {
      const caller = (req as Request & { caller: AuthenticatedCaller }).caller
      const workflow = await stores.workflows.save({
        id: tpl.id,
        name: parsed.data.customName?.trim() || tpl.name,
        description: tpl.description,
        tags: tpl.tags,
        steps: tpl.steps,
        author: caller.label,
      })
      hub.publish('workflows_updated', { action: 'installed', workflowId: workflow.id })
      sendRedactedJson(res, 201, { installed: true, workflow })
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.post('/api/workflows/auto-execute', requireScope('admin'), async (req, res) => {
    const schema = z.object({
      task: z.string().min(3).max(2000),
      domain: z
        .enum([
          'all',
          'engineering',
          'qa_e2e',
          'security',
          'frontend_ux',
          'backend_api',
          'devops_release',
          'debugging',
          'data_sql',
          'web_research',
          'ai_evals',
          'architecture_docs',
          'incident_response',
        ])
        .default('all'),
      templateId: z.string().max(80).optional(),
      inputs: z.record(z.string(), z.string()).optional(),
      runVerificationGate: z.boolean().default(true),
      runTypecheckInGate: z.boolean().default(false),
      runBuildInGate: z.boolean().default(false),
    })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, { error: parsed.error.issues[0]?.message ?? 'Podaj opis zadania (min. 3 znaki).' })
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
        const client = new Client({ name: 'mcp-aio-auto-pipeline', version: '1.0.0' })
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

      const report = await runAutoMatchedWorkflowPipeline(
        {
          config: stores.config,
          browserSessions: stores.browserSessions,
          workflows: stores.workflows,
          inference: stores.inference,
          invokeTool,
          startAgentRun: startWorkflowAgentRun,
        },
        {
          task: parsed.data.task,
          domain: parsed.data.domain as ProfessionalWorkflowDomain | 'all',
          templateId: parsed.data.templateId,
          inputs: parsed.data.inputs,
          runVerificationGate: parsed.data.runVerificationGate,
          runTypecheckInGate: parsed.data.runTypecheckInGate,
          runBuildInGate: parsed.data.runBuildInGate,
          triggeredBy: caller.label,
        },
      )
      hub.publish('workflows_updated', {
        action: 'auto_executed',
        workflowId: report.matchedTemplate.id,
        runId: report.workflowRun.id,
        status: report.overallStatus,
      })
      sendRedactedJson(res, 200, { report })
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  // --- Work Verification & Automated Testing Suite REST API ---
  app.post('/api/verification/gate', requireScope('admin'), async (req, res) => {
    const schema = z.object({
      runTypecheck: z.boolean().default(true),
      runBuild: z.boolean().default(false),
      runSecurity: z.boolean().default(true),
      runDiff: z.boolean().default(true),
      targetDir: z.string().max(240).optional(),
      httpUrl: z.string().max(2000).optional(),
      browserUrl: z.string().max(2000).optional(),
      expectedText: z.string().max(400).optional(),
    })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, { error: parsed.error.issues[0]?.message ?? 'Nieprawidłowe parametry bramki weryfikacji.' })
      return
    }
    try {
      const report = await runMasterWorkGate(
        { config: stores.config, browserSessions: stores.browserSessions },
        parsed.data,
      )
      sendRedactedJson(res, 200, { report })
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.post('/api/verification/http', requireScope('admin'), async (req, res) => {
    const schema = z.object({
      url: z.string().min(1).max(2000),
      method: z.enum(['GET', 'HEAD', 'POST']).default('GET'),
      expectedStatus: z.number().int().min(100).max(599).default(200),
      maxLatencyMs: z.number().int().min(100).max(30_000).default(5000),
      containsText: z.string().max(400).optional(),
      jsonFields: z.array(z.string().max(120)).max(20).optional(),
    })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, { error: parsed.error.issues[0]?.message ?? 'Nieprawidłowe parametry testu HTTP.' })
      return
    }
    try {
      const report = await runHttpContractVerification(parsed.data)
      sendRedactedJson(res, 200, { report })
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.post('/api/verification/browser-e2e', requireScope('admin'), async (req, res) => {
    const schema = z.object({
      url: z.string().min(1).max(2000),
      expectedText: z.string().max(400).optional(),
      requiredSelectors: z.array(z.string().max(200)).max(10).optional(),
      checkResponsive: z.boolean().default(true),
      includeScreenshot: z.boolean().default(true),
    })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, { error: parsed.error.issues[0]?.message ?? 'Nieprawidłowe parametry testu Chromium E2E.' })
      return
    }
    try {
      const report = await runBrowserE2EVerification(stores.browserSessions, stores.config, parsed.data)
      sendRedactedJson(res, 200, { report })
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.post('/api/verification/accessibility', requireScope('admin'), async (req, res) => {
    const schema = z.object({
      url: z.string().min(1).max(2000),
    })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, { error: 'Podaj poprawny URL do audytu dostępności WCAG.' })
      return
    }
    try {
      const report = await runAccessibilityAudit(stores.browserSessions, stores.config, parsed.data)
      sendRedactedJson(res, 200, { report })
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.post('/api/verification/security', requireScope('admin'), async (req, res) => {
    const schema = z.object({
      targetDir: z.string().max(240).optional(),
      maxFiles: z.number().int().min(10).max(500).default(250),
    })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, { error: 'Nieprawidłowe parametry skanu bezpieczeństwa.' })
      return
    }
    try {
      const report = await runSecurityStaticVerification(stores.config.workspaceDir, parsed.data)
      sendRedactedJson(res, 200, { report })
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.post('/api/verification/mcp-health', requireScope('admin'), async (_req, res) => {
    try {
      const report = await runMcpToolsSelfTest(stores)
      sendRedactedJson(res, 200, { report })
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.post('/api/verification/repo-hygiene', requireScope('admin'), async (req, res) => {
    const schema = z.object({
      scanGitHistory: z.boolean().default(true),
      maxFiles: z.number().int().min(20).max(600).default(300),
    })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, { error: 'Nieprawidłowe parametry audytu repozytorium.' })
      return
    }
    try {
      const report = await runRepoSecretsAndHygieneAudit(stores.config.workspaceDir, parsed.data)
      sendRedactedJson(res, 200, { report })
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.post('/api/mcp/recommend-plan', requireScope('traces:read'), async (req, res) => {
    const schema = z.object({
      task: z.string().min(3).max(2000),
      maxTools: z.number().int().min(4).max(30).default(14),
    })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, { error: 'Opisz zadanie (min. 3 znaki), aby zaplanować minimalny zestaw narzędzi MCP.' })
      return
    }
    const plan = recommendMinimalMcpToolPlan(parsed.data.task, { maxTools: parsed.data.maxTools })
    sendRedactedJson(res, 200, { plan })
  })

  app.post('/api/verification/tests', requireScope('admin'), async (req, res) => {
    const schema = z.object({
      runner: z.enum(['npm_test', 'vitest', 'node_test', 'tsx_file']).default('npm_test'),
      testFile: z.string().max(400).optional(),
      timeoutMs: z.number().int().min(5000).max(180_000).default(90_000),
    })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, { error: 'Nieprawidłowe parametry uruchomienia testów.' })
      return
    }
    try {
      const report = await runSafeTestSuiteVerification(stores.config.workspaceDir, parsed.data)
      sendRedactedJson(res, 200, { report })
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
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

  app.post('/api/prompts', requireScope('admin'), async (req, res) => {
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

  app.delete('/api/prompts/:slug', requireScope('admin'), async (req, res) => {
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

  app.post('/api/processes/start', requireScope('admin'), async (req, res) => {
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

  app.post('/api/processes/:id/stop', requireScope('admin'), async (req, res) => {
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

  app.post('/api/sandboxes', requireScope('admin'), async (req, res) => {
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

  app.post('/api/sandboxes/:id/run', requireScope('admin'), async (req, res) => {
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

  app.post('/api/sandboxes/:id/files', requireScope('admin'), async (req, res) => {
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

  app.post('/api/sandboxes/:id/reset', requireScope('admin'), async (req, res) => {
    try {
      const sandbox = await stores.sandboxes.resetSandbox(req.params.id!)
      const files = await stores.sandboxes.listFiles(sandbox.id)
      hub.publish('sandboxes_updated', { action: 'reset', sandboxId: sandbox.id })
      sendRedactedJson(res, 200, { sandbox, files })
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.delete('/api/sandboxes/:id', requireScope('admin'), async (req, res) => {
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

  app.post('/api/training/checkpoints', requireScope('admin'), async (req, res) => {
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
  app.get('/api/skill-matrix', requireScope('traces:read'), async (_req, res) => {
    try {
      const report = await stores.teamSkillMatrix.evaluateMatrix({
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

  app.post('/api/skill-matrix/requirements', requireScope('admin'), async (req, res) => {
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

  app.post('/api/skill-matrix/auto-assign-training', requireScope('admin'), async (req, res) => {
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
          orchestrator: stores.orchestrator,
          optimizationJournal: stores.optimizationJournal,
          onRecordTrainingCheckpoint: async (params) => {
            const checkpoint = await trainingSessions.recordCheckpoint({
              skillSlug: params.skillSlug,
              title: `[Auto-Assign Training] ${params.agentName} → ${params.skillName} (${params.previousScore}% → ${params.newScore}%)`,
              sessionId: `ses_train_${params.agentId}`,
              failureCategory: 'missing_tool_group',
              failureSymptom: `Wykryto lukę kompetencyjną w Team Skill Matrix: agent ${params.agentName} posiadał biegłość ${params.previousScore}% dla wymaganego skilla "${params.skillSlug}".`,
              rootCauseAnalysis: `Automatyczne przypisanie sesji treningowej rozszerzyło uprawnienia o brakujące grupy narzędzi MCP i dostroiło procedurę wykonawczą SKILL.md (${params.skillVersion}).`,
              fromSkillVersion: 'v1',
              toSkillVersion: params.skillVersion,
              beforeParams: {
                skillSlug: params.skillSlug,
                skillVersion: 'v1',
                providerId: 'gemini',
                model: 'gemini-4-hydrogen',
                maxSteps: 8,
                maxTokenBudget: 12000,
                maxDurationMs: 60000,
                allowedToolGroups: params.beforeToolGroups.length > 0 ? params.beforeToolGroups : ['environment', 'memory'],
              },
              afterParams: {
                skillSlug: params.skillSlug,
                skillVersion: params.skillVersion,
                providerId: 'gemini',
                model: 'gemini-4-hydrogen',
                maxSteps: 6,
                maxTokenBudget: 7200,
                maxDurationMs: 40000,
                allowedToolGroups: params.afterToolGroups.length > 0 ? params.afterToolGroups : ['environment', 'files', 'memory'],
              },
              metricsBefore: {
                successRatePct: Math.max(25, params.previousScore),
                avgTokensUsed: 5800,
                avgDurationMs: 14200,
                toolErrorsCount: 2,
              },
              metricsAfter: {
                successRatePct: params.newScore,
                avgTokensUsed: 3100,
                avgDurationMs: 7400,
                toolErrorsCount: 0,
              },
              author: caller.label,
            })
            return { checkpointId: checkpoint.id }
          },
        },
      )
      const report = await stores.teamSkillMatrix.evaluateMatrix({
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

  // --- All-in-One MCP 2.0 Readiness, Semantic Tool Search v2 & Agent Autopilot Brief ---
  app.get('/api/mcp/all-in-one/readiness', requireScope('traces:read'), async (req, res) => {
    try {
      res.setHeader('Cache-Control', 'no-store')
      const origin = getRequestOrigin(req)
      const catalog = collectDispatchableToolCatalog(stores)
      const report = await stores.autopilot.evaluateAllInOneReadiness(catalog)
      sendRedactedJson(res, 200, {
        ...report,
        wellKnownUrl: `${origin}/.well-known/mcp.json`,
        recommendedGatewayUrl: `${origin}/mcp?profile=gateway`,
      })
    } catch (error) {
      sendRedactedJson(res, 500, { error: describeError(error) })
    }
  })

  app.post('/api/mcp/all-in-one/search', requireScope('traces:read'), async (req, res) => {
    const schema = z.object({
      query: z.string().trim().min(1).max(300),
      group: z.string().trim().max(48).optional(),
      onlyReadOnly: z.boolean().optional().default(false),
      excludeDestructive: z.boolean().optional().default(false),
      limit: z.number().int().min(1).max(25).optional().default(10),
    })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, {
        error: parsed.error.issues[0]?.message ?? 'Nieprawidłowe zapytanie wyszukiwania semantycznego MCP.',
      })
      return
    }
    try {
      res.setHeader('Cache-Control', 'no-store')
      const catalog = collectDispatchableToolCatalog(stores)
      const { candidates } = await assembleSemanticSearchCandidates({
        liveCatalog: catalog,
        includeBridged: true,
        bridge: stores.bridge,
      })
      const result = runSemanticToolSearch(candidates, {
        query: parsed.data.query,
        group: parsed.data.group && parsed.data.group !== 'all' ? parsed.data.group : undefined,
        onlyReadOnly: parsed.data.onlyReadOnly,
        excludeDestructive: parsed.data.excludeDestructive,
        limit: parsed.data.limit,
      })
      sendRedactedJson(res, 200, {
        query: parsed.data.query,
        queryTokens: result.queryTokens,
        expandedSynonyms: result.expandedSynonyms,
        ttlMs: result.ttlMs,
        totalCatalogCandidates: candidates.length,
        matchCount: result.matches.length,
        matches: result.matches.map((hit) => ({
          name: hit.tool,
          group: hit.group,
          source: hit.source === 'bridge' ? 'bridged_remote' : 'builtin',
          bridgeServerName: hit.bridgeServer?.name ?? null,
          title: hit.title,
          description: hit.description.slice(0, 320),
          parameters: [...hit.requiredParams, ...hit.optionalParams],
          requiredParameters: hit.requiredParams,
          annotations: hit.annotations,
          relevanceScore: hit.relevanceScore,
          matchedTerms: hit.matchedTerms,
          callHint: hit.callHint,
          gatewayDispatchHint: hit.gatewayDispatchHint,
        })),
      })
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.post('/api/mcp/all-in-one/autopilot-brief', requireScope('traces:read'), async (req, res) => {
    const schema = z.object({
      task: z.string().trim().min(3).max(2000),
      candidatePaths: z.array(z.string().trim().min(1).max(260)).max(20).optional().default([]),
      maxTools: z.number().int().min(2).max(15).optional().default(6),
      maxContextTokens: z.number().int().min(400).max(8000).optional().default(1800),
      onlyReadOnly: z.boolean().optional().default(false),
    })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, {
        error: parsed.error.issues[0]?.message ?? 'Nieprawidłowe parametry pakietu startowego Autopilota MCP.',
      })
      return
    }
    try {
      res.setHeader('Cache-Control', 'no-store')
      const caller = (req as Request & { caller: AuthenticatedCaller }).caller
      const catalog = collectDispatchableToolCatalog(stores)
      const brief = await stores.autopilot.buildMissionBrief(
        {
          task: parsed.data.task,
          agentId: caller.label || 'operator-console',
          sessionId: caller.defaultSessionId ?? 'ui_autopilot_brief',
          candidatePaths: parsed.data.candidatePaths,
          maxTools: parsed.data.maxTools,
          maxContextTokens: parsed.data.maxContextTokens,
          onlyReadOnly: parsed.data.onlyReadOnly,
        },
        catalog,
      )
      sendRedactedJson(res, 200, { brief })
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.post('/api/mcp/all-in-one/autopilot-optimize', requireScope('admin'), async (req, res) => {
    const schema = z.object({
      autoHealTopTools: z.number().int().min(1).max(15).optional().default(6),
    })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, {
        error: parsed.error.issues[0]?.message ?? 'Nieprawidłowa liczba narzędzi do wzbogacenia.',
      })
      return
    }
    try {
      res.setHeader('Cache-Control', 'no-store')
      const origin = getRequestOrigin(req)
      const initialCatalog = collectDispatchableToolCatalog(stores)
      await stores.autopilot.evaluateAllInOneReadiness(initialCatalog, {
        autoHealTopTools: parsed.data.autoHealTopTools,
      })
      // Rebuild catalog snapshot so newly healed [WHEN]/[PARAMS]/[RECOVERY] docstrings are reflected immediately
      const refreshedCatalog = collectDispatchableToolCatalog(stores)
      const report = await stores.autopilot.evaluateAllInOneReadiness(refreshedCatalog)
      sendRedactedJson(res, 200, {
        ...report,
        wellKnownUrl: `${origin}/.well-known/mcp.json`,
        recommendedGatewayUrl: `${origin}/mcp?profile=gateway`,
      })
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.post('/api/mcp/all-in-one/pipeline-run', requireScope('admin'), async (req, res) => {
    const stepSchema = z.object({
      id: z.string().trim().min(1).max(48).regex(/^[a-zA-Z0-9_-]+$/).optional(),
      tool: z.string().trim().min(1).max(120),
      args: z.record(z.string(), z.unknown()).optional().default({}),
      dependsOn: z.array(z.string().trim().min(1).max(48).regex(/^[a-zA-Z0-9_-]+$/)).max(8).optional(),
      when: BatchWhenConditionSchema.optional(),
      pick: z.array(z.string().trim().min(1).max(80)).max(20).optional(),
      retry: BatchStepRetrySchema.optional(),
      onError: z.enum(['fail', 'skip', 'fallback']).optional(),
      fallback: BatchStepFallbackSchema.optional(),
      timeoutMs: z.number().int().min(100).max(30_000).optional(),
      assert: BatchWhenConditionSchema.optional(),
      saveAs: z.string().trim().min(1).max(64).regex(/^[a-zA-Z0-9._:/-]+$/).optional(),
    })
    const schema = z.object({
      label: z.string().trim().min(1).max(120).optional().default('ui-dag-pipeline'),
      steps: z.array(stepSchema).min(1).max(12),
      parallelReadOnly: z.boolean().optional().default(true),
      stopOnError: z.boolean().optional().default(true),
      dryRun: z.boolean().optional().default(true),
      atomicWorkspacePaths: z.array(z.string().trim().min(1).max(260)).max(20).optional().default([]),
      sessionId: z.string().trim().min(1).max(64).regex(/^[a-zA-Z0-9._:-]+$/).optional(),
    })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, {
        error: parsed.error.issues[0]?.message ?? 'Nieprawidłowa definicja potoku DAG MCP.',
      })
      return
    }
    const caller = (req as Request & { caller: AuthenticatedCaller }).caller
    const built = buildMcpServerInstance(stores, {
      sessionId: parsed.data.sessionId ?? caller.defaultSessionId ?? `ui_dag_${Date.now().toString(36)}`,
      agent: caller.label || 'operator-console',
      enforcePolicyGates: true,
    })
    try {
      res.setHeader('Cache-Control', 'no-store')
      const report = await stores.autopilot.runTransactionalPipeline(
        {
          label: parsed.data.label,
          steps: parsed.data.steps,
          parallelReadOnly: parsed.data.parallelReadOnly,
          stopOnError: parsed.data.stopOnError,
          dryRun: parsed.data.dryRun,
          atomicWorkspacePaths: parsed.data.atomicWorkspacePaths,
          agentId: built.agent,
          sessionId: built.sessionId,
        },
        built.dispatchCatalog,
        built.invokeGuardedTool,
      )
      sendRedactedJson(res, 200, { report })
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    } finally {
      await built.server.close().catch(() => undefined)
    }
  })

  app.post('/api/mcp/all-in-one/verify-and-seal', requireScope('admin'), async (req, res) => {
    const schema = z.object({
      summary: z.string().trim().min(5).max(4000),
      changedPaths: z.array(z.string().trim().min(1).max(260)).max(25).optional(),
      goalId: z.string().trim().min(1).max(80).optional(),
      memoryKey: z.string().trim().min(1).max(160).optional(),
      vaultSlug: z.string().trim().min(2).max(120).regex(/^[a-z0-9-]+$/).optional(),
      vaultTitle: z.string().trim().min(3).max(180).optional(),
      vaultCategory: z.enum(['architecture', 'security', 'runbook', 'contract', 'optimization']).optional(),
      tags: z.array(z.string().trim().min(1).max(48)).max(12).optional(),
    })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, {
        error: parsed.error.issues[0]?.message ?? 'Nieprawidłowe parametry weryfikacji i pieczęci SHA-256.',
      })
      return
    }
    try {
      res.setHeader('Cache-Control', 'no-store')
      const caller = (req as Request & { caller: AuthenticatedCaller }).caller
      const report = await stores.autopilot.verifyAndSealWork({
        ...parsed.data,
        agentId: caller.label || 'operator-console',
        sessionId: caller.defaultSessionId ?? 'ui_verify_seal',
      })
      sendRedactedJson(res, 200, { report })
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.get('/api/mcp/all-in-one/scratchpad', requireScope('traces:read'), async (_req, res) => {
    try {
      res.setHeader('Cache-Control', 'no-store')
      const extraSecrets = await stores.secrets.rawValues().catch(() => [])
      sendRedactedJson(res, 200, {
        stats: getCodeModeScratchpadStats(),
        sessions: listCodeModeScratchpadSessions(extraSecrets),
      })
    } catch (error) {
      sendRedactedJson(res, 500, { error: describeError(error) })
    }
  })

  app.delete('/api/mcp/all-in-one/scratchpad/:sessionId', requireScope('admin'), async (req, res) => {
    try {
      res.setHeader('Cache-Control', 'no-store')
      const sessionId = String(req.params.sessionId ?? '').trim()
      if (!sessionId) {
        sendRedactedJson(res, 400, { error: 'Brak identyfikatora sesji scratchpada.' })
        return
      }
      const cleared = clearCodeModeScratchpadSession(sessionId)
      const extraSecrets = await stores.secrets.rawValues().catch(() => [])
      sendRedactedJson(res, 200, {
        ...cleared,
        stats: getCodeModeScratchpadStats(),
        sessions: listCodeModeScratchpadSessions(extraSecrets),
      })
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.post('/api/mcp/all-in-one/scratchpad/:sessionId/snapshot', requireScope('admin'), async (req, res) => {
    const schema = z.object({
      name: z
        .string()
        .trim()
        .min(1)
        .max(48)
        .regex(/^[a-zA-Z0-9._:-]+$/, 'Nazwa snapshotu wymaga 1..48 znaków alfanumerycznych (. _ : -).'),
    })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, {
        error: parsed.error.issues[0]?.message ?? 'Nieprawidłowa nazwa snapshotu scratchpada.',
      })
      return
    }
    try {
      res.setHeader('Cache-Control', 'no-store')
      const sessionId = String(req.params.sessionId ?? '').trim()
      if (!sessionId) {
        sendRedactedJson(res, 400, { error: 'Brak identyfikatora sesji scratchpada.' })
        return
      }
      const extraSecrets = await stores.secrets.rawValues().catch(() => [])
      const created = createSessionScratchpadSnapshot(sessionId, parsed.data.name, extraSecrets)
      if (!created.ok) {
        sendRedactedJson(res, 400, { error: created.error })
        return
      }
      sendRedactedJson(res, 200, {
        ...created,
        snapshots: listSessionScratchpadSnapshots(sessionId),
        sessions: listCodeModeScratchpadSessions(extraSecrets),
      })
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.post('/api/mcp/all-in-one/scratchpad/:sessionId/restore', requireScope('admin'), async (req, res) => {
    const schema = z.object({
      name: z
        .string()
        .trim()
        .min(1)
        .max(48)
        .regex(/^[a-zA-Z0-9._:-]+$/, 'Nieprawidłowa nazwa snapshotu scratchpada.'),
    })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, {
        error: parsed.error.issues[0]?.message ?? 'Nieprawidłowa nazwa snapshotu scratchpada.',
      })
      return
    }
    try {
      res.setHeader('Cache-Control', 'no-store')
      const sessionId = String(req.params.sessionId ?? '').trim()
      if (!sessionId) {
        sendRedactedJson(res, 400, { error: 'Brak identyfikatora sesji scratchpada.' })
        return
      }
      const extraSecrets = await stores.secrets.rawValues().catch(() => [])
      const restored = restoreSessionScratchpadSnapshot(sessionId, parsed.data.name, extraSecrets)
      if (!restored.ok) {
        sendRedactedJson(res, 404, { error: restored.error })
        return
      }
      sendRedactedJson(res, 200, {
        ...restored,
        snapshots: listSessionScratchpadSnapshots(sessionId),
        sessions: listCodeModeScratchpadSessions(extraSecrets),
      })
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.get('/api/mcp/all-in-one/scratchpad/:sessionId/diff', requireScope('traces:read'), async (req, res) => {
    try {
      res.setHeader('Cache-Control', 'no-store')
      const sessionId = String(req.params.sessionId ?? '').trim()
      const snapshotName = typeof req.query.snapshot === 'string' ? req.query.snapshot.trim() : ''
      if (!sessionId || !snapshotName) {
        sendRedactedJson(res, 400, {
          error: 'Podaj identyfikator sesji oraz parametr zapytania ?snapshot=<nazwa>.',
        })
        return
      }
      if (!/^[a-zA-Z0-9._:-]{1,48}$/.test(snapshotName)) {
        sendRedactedJson(res, 400, { error: 'Nieprawidłowa nazwa snapshotu scratchpada.' })
        return
      }
      const extraSecrets = await stores.secrets.rawValues().catch(() => [])
      const diffRes = diffSessionScratchpadSnapshot(sessionId, snapshotName, extraSecrets)
      if (!diffRes.ok) {
        sendRedactedJson(res, 404, { error: diffRes.error })
        return
      }
      sendRedactedJson(res, 200, diffRes)
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.post('/api/mcp/all-in-one/scratchpad/promote', requireScope('memory:write'), async (req, res) => {
    const schema = z.object({
      sessionId: z.string().trim().min(1).max(80),
      key: z
        .string()
        .trim()
        .min(1)
        .max(64)
        .regex(/^[a-zA-Z0-9._:/-]+$/, 'Nieprawidłowy klucz scratchpada.'),
      memoryKey: z
        .string()
        .trim()
        .min(1)
        .max(120)
        .regex(/^[a-zA-Z0-9._:/-]+$/, 'Nieprawidłowy klucz pamięci docelowej.')
        .optional(),
      tags: z.array(z.string().trim().min(1).max(40)).max(10).optional().default([]),
    })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, {
        error: parsed.error.issues[0]?.message ?? 'Nieprawidłowe parametry promocji scratchpada.',
      })
      return
    }
    try {
      res.setHeader('Cache-Control', 'no-store')
      const extraSecrets = await stores.secrets.rawValues().catch(() => [])
      const entry = readSessionScratchpadEntry(parsed.data.sessionId, parsed.data.key, extraSecrets)
      if (!entry) {
        sendRedactedJson(res, 404, {
          error: `Nie znaleziono klucza "${parsed.data.key}" w scratchpadzie sesji "${parsed.data.sessionId}".`,
        })
        return
      }
      const targetMemoryKey =
        parsed.data.memoryKey ?? `scratchpad/${parsed.data.key.replace(/[^a-zA-Z0-9._/-]/g, '_')}`
      const tags = Array.from(new Set(['scratchpad-promoted', ...parsed.data.tags])).slice(0, 10)
      const serializedValue =
        typeof entry.value === 'string' ? entry.value : JSON.stringify(entry.value, null, 2)
      const caller = (req as Request & { caller?: AuthenticatedCaller }).caller
      const saved = await stores.memory.set(
        targetMemoryKey,
        serializedValue.slice(0, 30_000),
        tags,
        'overwrite',
        { author: caller?.label ?? 'scratchpad-promote' },
      )
      recordGatewayMetric('scratchpadPromotions', 1)
      sendRedactedJson(res, 200, {
        ok: true,
        sessionId: parsed.data.sessionId,
        sourceKey: parsed.data.key,
        memoryKey: saved.key,
        tags: saved.tags,
        bytes: entry.bytes,
        savedAt: saved.updatedAt,
      })
    } catch (error) {
      sendRedactedJson(res, 500, { error: describeError(error) })
    }
  })

  app.get('/api/mcp/all-in-one/telemetry', requireScope('traces:read'), async (_req, res) => {
    try {
      res.setHeader('Cache-Control', 'no-store')
      const recipes = await stores.autopilot.listRecipes()
      sendRedactedJson(res, 200, {
        telemetry: getGatewayExecutionTelemetry(),
        scratchpad: getCodeModeScratchpadStats(),
        affinity: getGatewayToolAffinitySummary(8),
        recipesSummary: {
          total: recipes.length,
          builtin: recipes.filter((r) => r.builtin).length,
          custom: recipes.filter((r) => !r.builtin).length,
        },
      })
    } catch (error) {
      sendRedactedJson(res, 500, { error: describeError(error) })
    }
  })

  app.get('/api/mcp/all-in-one/affinity', requireScope('traces:read'), async (req, res) => {
    try {
      res.setHeader('Cache-Control', 'no-store')
      const rawLimit = Number(req.query.limit)
      const limit = Number.isFinite(rawLimit) ? Math.min(Math.max(Math.floor(rawLimit), 1), 50) : 20
      sendRedactedJson(res, 200, getGatewayToolAffinitySummary(limit))
    } catch (error) {
      sendRedactedJson(res, 500, { error: describeError(error) })
    }
  })

  app.delete('/api/mcp/all-in-one/affinity', requireScope('admin'), async (_req, res) => {
    try {
      res.setHeader('Cache-Control', 'no-store')
      const cleared = resetGatewayToolAffinity()
      sendRedactedJson(res, 200, {
        ok: true,
        ...cleared,
        affinity: getGatewayToolAffinitySummary(12),
      })
    } catch (error) {
      sendRedactedJson(res, 500, { error: describeError(error) })
    }
  })

  app.post('/api/mcp/all-in-one/code-mode-exec', requireScope('admin'), async (req, res) => {
    const schema = z.object({
      code: z.string().min(1).max(24_000),
      timeoutMs: z.number().int().min(100).max(15_000).optional().default(8_000),
      maxCalls: z.number().int().min(1).max(20).optional().default(12),
      sessionId: z
        .string()
        .trim()
        .min(1)
        .max(64)
        .regex(/^[a-zA-Z0-9._:-]+$/)
        .optional(),
    })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, {
        error: parsed.error.issues[0]?.message ?? 'Nieprawidłowe parametry wykonania Code Mode 2.3.',
      })
      return
    }
    const caller = (req as Request & { caller: AuthenticatedCaller }).caller
    const resolvedSessionId =
      parsed.data.sessionId ?? caller.defaultSessionId ?? `workbench_cm_${Date.now().toString(36)}`
    const built = buildMcpServerInstance(stores, {
      sessionId: resolvedSessionId,
      agent: caller.label || 'operator-console',
      enforcePolicyGates: true,
    })
    try {
      res.setHeader('Cache-Control', 'no-store')
      const outcome = await executeCodeModeSandbox(
        {
          sessionId: built.sessionId,
          invokeGuardedTool: built.invokeGuardedTool,
          isToolDispatchable: (toolName) => built.dispatchCatalog.some((entry) => entry.name === toolName),
          listDispatchableCatalog: () => built.dispatchCatalog,
          maxOutputChars: stores.config.maxOutputChars,
          secrets: stores.secrets,
        },
        {
          code: parsed.data.code,
          timeoutMs: parsed.data.timeoutMs,
          maxCalls: parsed.data.maxCalls,
        },
      )
      const text = outcome.content.map((c) => c.text).join('\n')
      sendRedactedJson(res, 200, {
        isError: Boolean(outcome.isError),
        sessionId: built.sessionId,
        payload: outcome.structuredContent ?? null,
        text,
      })
    } catch (error) {
      sendRedactedJson(res, 500, { error: describeError(error) })
    } finally {
      await built.server.close().catch(() => undefined)
    }
  })

  app.get('/api/mcp/all-in-one/history', requireScope('traces:read'), async (req, res) => {
    try {
      res.setHeader('Cache-Control', 'no-store')
      const modeRaw = typeof req.query.mode === 'string' ? req.query.mode.trim() : ''
      const mode =
        modeRaw === 'single' || modeRaw === 'batch' || modeRaw === 'code_mode' ? modeRaw : undefined
      const sessionId = typeof req.query.sessionId === 'string' ? req.query.sessionId.trim() : undefined
      const limitRaw = typeof req.query.limit === 'string' ? Number(req.query.limit) : 25
      const limit = Number.isFinite(limitRaw) ? Math.min(Math.max(Math.floor(limitRaw), 1), 60) : 25
      const entries = listGatewayExecutionHistory({ mode, sessionId, limit })
      sendRedactedJson(res, 200, { count: entries.length, entries })
    } catch (error) {
      sendRedactedJson(res, 500, { error: describeError(error) })
    }
  })

  app.delete('/api/mcp/all-in-one/history', requireScope('admin'), async (req, res) => {
    try {
      res.setHeader('Cache-Control', 'no-store')
      const sessionId = typeof req.query.sessionId === 'string' ? req.query.sessionId.trim() : undefined
      const cleared = clearGatewayExecutionHistory(sessionId)
      sendRedactedJson(res, 200, {
        ...cleared,
        entries: listGatewayExecutionHistory({ limit: 25 }),
      })
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.get('/api/mcp/all-in-one/history/compare', requireScope('traces:read'), async (req, res) => {
    try {
      res.setHeader('Cache-Control', 'no-store')
      const idA = typeof req.query.a === 'string' ? req.query.a.trim() : ''
      const idB = typeof req.query.b === 'string' ? req.query.b.trim() : ''
      if (!idA || !idB) {
        sendRedactedJson(res, 400, { error: 'Podaj parametry zapytania ?a=<idA>&b=<idB> do porównania wykonań.' })
        return
      }
      if (!/^[a-zA-Z0-9_-]{3,80}$/.test(idA) || !/^[a-zA-Z0-9_-]{3,80}$/.test(idB)) {
        sendRedactedJson(res, 400, { error: 'Nieprawidłowy format identyfikatora wykonania (gwx_*).' })
        return
      }
      const extraSecrets = await stores.secrets.rawValues().catch(() => [])
      const comparison = compareGatewayExecutionHistory(idA, idB, extraSecrets)
      if (!comparison.ok) {
        sendRedactedJson(res, 404, { error: comparison.error })
        return
      }
      sendRedactedJson(res, 200, comparison)
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.post('/api/mcp/all-in-one/history/:id/replay', requireScope('admin'), async (req, res) => {
    const bodySchema = z.object({
      dryRun: z.boolean().optional().default(false),
      sessionId: z
        .string()
        .trim()
        .min(1)
        .max(64)
        .regex(/^[a-zA-Z0-9._:-]+$/)
        .optional(),
    })
    const parsed = bodySchema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, {
        error: parsed.error.issues[0]?.message ?? 'Nieprawidłowe parametry odtwarzania historii bramy.',
      })
      return
    }
    const entryId = String(req.params.id ?? '').trim()
    if (!entryId || !/^[a-zA-Z0-9_-]{3,80}$/.test(entryId)) {
      sendRedactedJson(res, 400, { error: 'Nieprawidłowy identyfikator wpisu historii wykonania.' })
      return
    }
    const entry = getGatewayExecutionHistoryEntry(entryId)
    if (!entry) {
      sendRedactedJson(res, 404, { error: `Nie znaleziono wpisu historii wykonania "${entryId}".` })
      return
    }

    const caller = (req as Request & { caller: AuthenticatedCaller }).caller
    const resolvedSessionId =
      parsed.data.sessionId ?? caller.defaultSessionId ?? entry.sessionId ?? `replay_${Date.now().toString(36)}`
    const built = buildMcpServerInstance(stores, {
      sessionId: resolvedSessionId,
      agent: caller.label || 'operator-console',
      enforcePolicyGates: true,
    })

    try {
      res.setHeader('Cache-Control', 'no-store')
      const rp = entry.replayPayload
      let isError = false
      let payload: Record<string, unknown> | null = null
      let text = ''

      if (rp.mode === 'code_mode') {
        const outcome = await executeCodeModeSandbox(
          {
            sessionId: built.sessionId,
            invokeGuardedTool: built.invokeGuardedTool,
            isToolDispatchable: (toolName) => built.dispatchCatalog.some((c) => c.name === toolName),
            listDispatchableCatalog: () => built.dispatchCatalog,
            maxOutputChars: stores.config.maxOutputChars,
            secrets: stores.secrets,
          },
          {
            code: rp.code,
            timeoutMs: rp.timeoutMs,
            maxCalls: rp.maxCalls,
          },
        )
        isError = Boolean(outcome.isError)
        payload = outcome.structuredContent ?? null
        text = outcome.content.map((c) => c.text).join('\n')
      } else if (rp.mode === 'batch') {
        const outcome = await built.invokeGuardedTool('tool_dispatch', {
          batch: rp.steps,
          parallelReadOnly: rp.parallelReadOnly,
          stopOnError: rp.stopOnError,
          dryRun: parsed.data.dryRun,
        })
        isError = Boolean(outcome.isError)
        payload = outcome.structuredContent ?? null
        text = outcome.text
      } else {
        const outcome = await built.invokeGuardedTool('tool_dispatch', {
          tool: rp.tool,
          args: rp.args,
          dryRun: parsed.data.dryRun,
        })
        isError = Boolean(outcome.isError)
        payload = outcome.structuredContent ?? null
        text = outcome.text
      }

      recordGatewayMetric('historyReplays', 1)
      sendRedactedJson(res, 200, {
        ok: !isError,
        isError,
        replayedFromId: entry.id,
        mode: rp.mode,
        dryRun: rp.mode === 'code_mode' ? false : parsed.data.dryRun,
        sessionId: built.sessionId,
        payload,
        text,
      })
    } catch (error) {
      sendRedactedJson(res, 500, { error: describeError(error) })
    } finally {
      await built.server.close().catch(() => undefined)
    }
  })

  app.post('/api/mcp/all-in-one/history/:id/promote-recipe', requireScope('admin'), async (req, res) => {
    const entryId = String(req.params.id ?? '').trim()
    if (!entryId || !/^[a-zA-Z0-9_-]{3,80}$/.test(entryId)) {
      sendRedactedJson(res, 400, { error: 'Nieprawidłowy identyfikator wpisu historii wykonania.' })
      return
    }
    const entry = getGatewayExecutionHistoryEntry(entryId)
    if (!entry) {
      sendRedactedJson(res, 404, { error: `Nie znaleziono wpisu historii wykonania "${entryId}".` })
      return
    }
    const rp = entry.replayPayload
    if (rp.mode === 'code_mode') {
      sendRedactedJson(res, 400, {
        error: 'Promocja do przepisu DAG obsługuje wykonania trybu batch oraz single.',
      })
      return
    }
    const bodySchema = z.object({
      slug: z
        .string()
        .trim()
        .min(2)
        .max(80)
        .regex(/^[a-z0-9][a-z0-9-]{1,79}$/, 'Slug wymaga małych liter, cyfr i myślników.')
        .optional(),
      title: z.string().trim().min(3).max(120).optional(),
      description: z.string().trim().min(5).max(400).optional(),
      category: z.enum(['recon', 'security', 'verification', 'memory', 'custom']).optional().default('custom'),
      tags: z.array(z.string().trim().min(1).max(32)).max(10).optional(),
      autoParameterize: z.boolean().optional().default(true),
    })
    const parsed = bodySchema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, {
        error: parsed.error.issues[0]?.message ?? 'Nieprawidłowe parametry promocji wpisu do przepisu DAG.',
      })
      return
    }

    const stepSchema = z.object({
      id: z.string().trim().min(1).max(48).regex(/^[a-zA-Z0-9_-]+$/).optional(),
      tool: z.string().trim().min(1).max(120),
      args: z.record(z.string(), z.unknown()).optional().default({}),
      dependsOn: z.array(z.string().trim().min(1).max(48).regex(/^[a-zA-Z0-9_-]+$/)).max(8).optional(),
      when: BatchWhenConditionSchema.optional(),
      pick: z.array(z.string().trim().min(1).max(80)).max(20).optional(),
      retry: BatchStepRetrySchema.optional(),
      onError: z.enum(['fail', 'skip', 'fallback']).optional(),
      fallback: BatchStepFallbackSchema.optional(),
      timeoutMs: z.number().int().min(100).max(30_000).optional(),
      assert: BatchWhenConditionSchema.optional(),
      saveAs: z.string().trim().min(1).max(64).regex(/^[a-zA-Z0-9._:/-]+$/).optional(),
    })

    const rawSteps =
      rp.mode === 'batch'
        ? rp.steps
        : [{ id: 's1', tool: rp.tool, args: rp.args }]
    const validatedStepsResult = z.array(stepSchema).min(1).max(12).safeParse(rawSteps)
    if (!validatedStepsResult.success) {
      sendRedactedJson(res, 400, {
        error: `Nie można przekształcić kroków historii w przepis DAG: ${validatedStepsResult.error.issues[0]?.message ?? 'niepoprawna struktura kroków'}`,
      })
      return
    }

    const parameterized = parsed.data.autoParameterize
      ? autoParameterizeStepsForRecipe(validatedStepsResult.data)
      : { steps: validatedStepsResult.data, parameters: [] }

    const defaultSlug = `promoted-${entry.id.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 56)}`
    const slug = parsed.data.slug ?? defaultSlug
    const toolsSummary = entry.tools.slice(0, 2).join(', ') || rp.mode
    const title = (parsed.data.title ?? `Przepis z historii: ${toolsSummary}`).slice(0, 120)
    const description = (
      parsed.data.description ??
      `Automatycznie wypromowany z wykonania ${entry.id} (${entry.summary}).`
    ).slice(0, 400)
    const tags = Array.from(
      new Set([
        'promoted-history',
        rp.mode,
        ...(parameterized.parameters.length > 0 ? ['auto-parameterized'] : []),
        ...(parsed.data.tags ?? []),
      ]),
    ).slice(0, 10)

    try {
      res.setHeader('Cache-Control', 'no-store')
      const recipe = await stores.autopilot.saveRecipe({
        slug,
        title,
        description,
        category: parsed.data.category,
        parallelReadOnly: rp.mode === 'batch' ? rp.parallelReadOnly : true,
        stopOnError: rp.mode === 'batch' ? rp.stopOnError : true,
        parameters: parameterized.parameters,
        steps: parameterized.steps,
        tags,
      })
      recordGatewayMetric('historyRecipePromotions', 1)
      const recipes = await stores.autopilot.listRecipes()
      sendRedactedJson(res, 201, {
        ok: true,
        promotedFromId: entry.id,
        autoParameterizedCount: parameterized.parameters.length,
        recipe,
        recipes,
      })
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.get('/api/mcp/all-in-one/idempotency', requireScope('traces:read'), async (req, res) => {
    try {
      res.setHeader('Cache-Control', 'no-store')
      const sessionId = typeof req.query.sessionId === 'string' ? req.query.sessionId.trim() : undefined
      const limitRaw = typeof req.query.limit === 'string' ? Number(req.query.limit) : 50
      const limit = Number.isFinite(limitRaw) ? Math.min(Math.max(Math.floor(limitRaw), 1), 128) : 50
      const entries = listIdempotencyCacheEntries({ sessionId, limit })
      sendRedactedJson(res, 200, { count: entries.length, entries })
    } catch (error) {
      sendRedactedJson(res, 500, { error: describeError(error) })
    }
  })

  app.delete('/api/mcp/all-in-one/idempotency', requireScope('admin'), async (req, res) => {
    try {
      res.setHeader('Cache-Control', 'no-store')
      const sessionId = typeof req.query.sessionId === 'string' ? req.query.sessionId.trim() : undefined
      const key = typeof req.query.key === 'string' ? req.query.key.trim() : undefined
      const result = clearIdempotencyCache({ sessionId, idempotencyKey: key })
      sendRedactedJson(res, 200, {
        ...result,
        entries: listIdempotencyCacheEntries({ limit: 50 }),
      })
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.get('/api/mcp/all-in-one/recipes', requireScope('traces:read'), async (_req, res) => {
    try {
      res.setHeader('Cache-Control', 'no-store')
      const recipes = await stores.autopilot.listRecipes()
      sendRedactedJson(res, 200, { count: recipes.length, recipes })
    } catch (error) {
      sendRedactedJson(res, 500, { error: describeError(error) })
    }
  })

  app.post('/api/mcp/all-in-one/recipes', requireScope('admin'), async (req, res) => {
    const stepSchema = z.object({
      id: z.string().trim().min(1).max(48).regex(/^[a-zA-Z0-9_-]+$/).optional(),
      tool: z.string().trim().min(1).max(120),
      args: z.record(z.string(), z.unknown()).optional().default({}),
      dependsOn: z.array(z.string().trim().min(1).max(48).regex(/^[a-zA-Z0-9_-]+$/)).max(8).optional(),
      when: BatchWhenConditionSchema.optional(),
      pick: z.array(z.string().trim().min(1).max(80)).max(20).optional(),
      retry: BatchStepRetrySchema.optional(),
      onError: z.enum(['fail', 'skip', 'fallback']).optional(),
      fallback: BatchStepFallbackSchema.optional(),
      timeoutMs: z.number().int().min(100).max(30_000).optional(),
      assert: BatchWhenConditionSchema.optional(),
      saveAs: z.string().trim().min(1).max(64).regex(/^[a-zA-Z0-9._:/-]+$/).optional(),
    })
    const paramSchema = z.object({
      name: z.string().trim().min(1).max(48).regex(/^[a-zA-Z0-9_-]+$/),
      description: z.string().trim().min(1).max(200),
      required: z.boolean().optional().default(false),
      defaultValue: z.string().max(300).optional(),
    })
    const schema = z.object({
      slug: z.string().trim().min(2).max(80).regex(/^[a-z0-9][a-z0-9-]{1,79}$/),
      title: z.string().trim().min(3).max(120),
      description: z.string().trim().min(5).max(400),
      category: z.enum(['recon', 'security', 'verification', 'memory', 'custom']).optional().default('custom'),
      parallelReadOnly: z.boolean().optional().default(true),
      stopOnError: z.boolean().optional().default(true),
      parameters: z.array(paramSchema).max(12).optional().default([]),
      steps: z.array(stepSchema).min(1).max(12),
      atomicWorkspacePaths: z.array(z.string().trim().min(1).max(260)).max(20).optional(),
      tags: z.array(z.string().trim().min(1).max(32)).max(10).optional(),
    })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, {
        error: parsed.error.issues[0]?.message ?? 'Nieprawidłowa definicja przepisu DAG.',
      })
      return
    }
    try {
      res.setHeader('Cache-Control', 'no-store')
      const recipe = await stores.autopilot.saveRecipe(parsed.data)
      const recipes = await stores.autopilot.listRecipes()
      sendRedactedJson(res, 200, { ok: true, recipe, recipes })
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.post('/api/mcp/all-in-one/recipes/:slug/run', requireScope('admin'), async (req, res) => {
    const slug = String(req.params.slug ?? '').trim().toLowerCase()
    if (!slug || !/^[a-z0-9][a-z0-9-]{1,79}$/.test(slug)) {
      sendRedactedJson(res, 400, { error: 'Nieprawidłowy slug przepisu DAG.' })
      return
    }
    const schema = z.object({
      inputs: z.record(z.string(), z.unknown()).optional().default({}),
      dryRun: z.boolean().optional().default(true),
    })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, {
        error: parsed.error.issues[0]?.message ?? 'Nieprawidłowe parametry uruchomienia przepisu DAG.',
      })
      return
    }
    const caller = (req as Request & { caller: AuthenticatedCaller }).caller
    const built = buildMcpServerInstance(stores, {
      sessionId: caller.defaultSessionId ?? `ui_recipe_${Date.now().toString(36)}`,
      agent: caller.label || 'operator-console',
      enforcePolicyGates: true,
    })
    try {
      res.setHeader('Cache-Control', 'no-store')
      const outcome = await stores.autopilot.runRecipe(
        slug,
        parsed.data.inputs,
        {
          dryRun: parsed.data.dryRun,
          agentId: built.agent,
          sessionId: built.sessionId,
        },
        built.dispatchCatalog,
        built.invokeGuardedTool,
      )
      sendRedactedJson(res, 200, outcome)
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    } finally {
      await built.server.close().catch(() => undefined)
    }
  })

  app.delete('/api/mcp/all-in-one/recipes/:slug', requireScope('admin'), async (req, res) => {
    const slug = String(req.params.slug ?? '').trim().toLowerCase()
    if (!slug || !/^[a-z0-9][a-z0-9-]{1,79}$/.test(slug)) {
      sendRedactedJson(res, 400, { error: 'Nieprawidłowy slug przepisu DAG.' })
      return
    }
    try {
      res.setHeader('Cache-Control', 'no-store')
      const result = await stores.autopilot.deleteRecipe(slug)
      const recipes = await stores.autopilot.listRecipes()
      sendRedactedJson(res, 200, { ...result, recipes })
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.post('/api/mcp-booster/heal-docstring', requireScope('admin'), async (req, res) => {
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

  app.post('/api/mcp-booster/transactions/begin', requireScope('admin'), async (req, res) => {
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

  app.post('/api/mcp-booster/transactions/:id/commit', requireScope('admin'), async (req, res) => {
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

  app.post('/api/mcp-booster/transactions/:id/rollback', requireScope('admin'), async (req, res) => {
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

  app.post('/api/mcp-booster/batch-pipeline', requireScope('admin'), async (req, res) => {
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
        pipeClient = new Client({ name: 'mcp-batch-pipeline', version: '0.2.0' })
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

  app.post('/api/mcp-booster/watchdog-scan', requireScope('admin'), async (req, res) => {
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
  app.get('/api/timeline/replays', requireScope('traces:read'), async (req, res) => {
    try {
      const sessionId =
        typeof req.query.sessionId === 'string' && req.query.sessionId.trim() ? req.query.sessionId.trim() : undefined
      const forks = await dojoReplayStore.listForks(sessionId)
      sendRedactedJson(res, 200, { forks })
    } catch (error) {
      sendRedactedJson(res, 500, { error: describeError(error) })
    }
  })

  app.get('/api/timeline/sessions/:id/replays', requireScope('traces:read'), async (req, res) => {
    try {
      const detail = await buildAgentTimelineDetail(stores, req.params.id!)
      const targetSessionId = detail?.sessionId ?? req.params.id!
      const forks = await dojoReplayStore.listForks(targetSessionId)
      sendRedactedJson(res, 200, { sessionId: targetSessionId, forks })
    } catch (error) {
      sendRedactedJson(res, 500, { error: describeError(error) })
    }
  })

  app.post('/api/timeline/sessions/:id/replay', requireScope('admin'), async (req, res) => {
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

  app.post('/api/memory-fusion/cross-pollinate', requireScope('admin'), async (req, res) => {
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

  app.post('/api/memory-fusion/auto-fuse', requireScope('admin'), async (req, res) => {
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
  app.get('/api/traces/prompt-optimizer', requireScope('traces:read'), async (_req, res) => {
    try {
      const report = await tracePromptOptimizer.buildReport(stores)
      sendRedactedJson(res, 200, report)
    } catch (error) {
      sendRedactedJson(res, 500, { error: describeError(error) })
    }
  })

  app.post('/api/traces/prompt-optimizer/optimize', requireScope('traces:read'), async (req, res) => {
    const schema = z.object({
      prompt: z.string().trim().min(4, 'Wpisz treść promptu do optymalizacji (min. 4 znaki).').max(15_000),
      skillSlug: z.string().max(120).nullable().optional(),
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
  app.get('/api/orchestrator/projects', requireScope('traces:read'), async (_req, res) => {
    try {
      const projects = await stores.orchestrator.listProjects()
      sendRedactedJson(res, 200, { projects })
    } catch (error) {
      sendRedactedJson(res, 500, { error: describeError(error) })
    }
  })

  app.post('/api/orchestrator/projects', requireScope('admin'), async (req, res) => {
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

  app.patch('/api/orchestrator/projects/:id', requireScope('admin'), async (req, res) => {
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

  app.delete('/api/orchestrator/projects/:id', requireScope('admin'), async (req, res) => {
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

  app.post('/api/orchestrator/projects/:id/workstreams', requireScope('admin'), async (req, res) => {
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

  app.delete('/api/orchestrator/projects/:id/workstreams/:wsId', requireScope('admin'), async (req, res) => {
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

  app.post('/api/orchestrator/projects/:id/auto-partition', requireScope('admin'), async (req, res) => {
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

  app.post('/api/orchestrator/projects/:id/contracts', requireScope('admin'), async (req, res) => {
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

  app.post('/api/orchestrator/projects/:id/messages', requireScope('admin'), async (req, res) => {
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

  app.post('/api/orchestrator/projects/:id/messages/:msgId/resolve', requireScope('admin'), async (req, res) => {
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

  app.get('/api/orchestrator/projects/:id/peer-reviews', requireScope('traces:read'), async (req, res) => {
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

  app.post('/api/orchestrator/projects/:id/workstreams/:wsId/launch-dojo', requireScope('admin'), async (req, res) => {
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
  app.get('/api/orchestrator/governor', requireScope('traces:read'), async (req, res) => {
    try {
      const projectId = typeof req.query.projectId === 'string' && req.query.projectId.trim() ? req.query.projectId.trim() : undefined
      const report = await resourceGovernor.computeReport(projectId)
      sendRedactedJson(res, 200, report)
    } catch (error) {
      sendRedactedJson(res, 500, { error: describeError(error) })
    }
  })

  app.patch('/api/orchestrator/projects/:id/governor', requireScope('admin'), async (req, res) => {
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

  app.post('/api/orchestrator/projects/:id/governor/enforce', requireScope('admin'), async (req, res) => {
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

  app.post('/api/orchestrator/projects/:id/governor/restore', requireScope('admin'), async (req, res) => {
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

  app.post('/api/orchestrator/projects/:id/trigger-scheduled', requireScope('admin'), async (req, res) => {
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

  app.patch('/api/cost-attribution/budgets', requireScope('admin'), async (req, res) => {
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

  app.post('/api/cost-attribution/predictor/tasks', requireScope('traces:write'), async (req, res) => {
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

  app.patch('/api/cost-attribution/predictor/thresholds', requireScope('admin'), async (req, res) => {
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

  app.post('/api/cost-attribution/predictor/alerts/:id/acknowledge', requireScope('admin'), async (req, res) => {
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

      sendRedactedJson(res, 200, {
        entries: filtered,
        integrity,
        ephemeralMemoryCandidates: memoryKeys.slice(0, 25).map((m) => ({
          key: m.key,
          excerpt: m.value.slice(0, 180),
          tags: Array.isArray(m.tags) ? m.tags : [],
          author: m.author,
          updatedAt: m.updatedAt,
        })),
      })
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

  app.post('/api/knowledge-vault/commit', requireScope('memory:write'), async (req, res) => {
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

  app.post('/api/knowledge-vault/promote-memory', requireScope('memory:write'), async (req, res) => {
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

  app.post('/api/knowledge-vault/verify', requireScope('memory:read'), async (_req, res) => {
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

  app.patch('/api/resource-notifications/config', requireScope('admin'), async (req, res) => {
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

  app.post('/api/resource-notifications/simulate', requireScope('admin'), async (req, res) => {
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

  app.post('/api/resource-notifications/:id/pause-task', requireScope('admin'), async (req, res) => {
    try {
      const caller = (req as Request & { caller: AuthenticatedCaller }).caller
      const result = await stores.resourceNotifications.pauseTaskFromNotification(
        req.params.id!,
        {
          runs: stores.runs,
          orchestrator: stores.orchestrator,
          onPauseRun: async (runId: string) => {
            await runner.requestCancel(runId)
          },
        },
        caller.label || 'operator',
      )
      if (!result.paused || !result.notification) {
        sendRedactedJson(res, 404, { error: result.confirmationMessage })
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
      hub.publish('orchestrator_updated', {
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

  app.post('/api/agent-setup/apply', requireScope('admin'), async (req, res) => {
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

  app.post('/api/dojo/templates', requireScope('traces:write'), async (req, res) => {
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

  app.post('/api/dojo/templates/import', requireScope('traces:write'), async (req, res) => {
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

  app.post('/api/dojo/templates/:id/deploy', requireScope('traces:write'), async (req, res) => {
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

  app.delete('/api/dojo/templates/:id', requireScope('admin'), async (req, res) => {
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

  app.get('/api/overview/executive-summary', requireScope('traces:read'), async (_req, res) => {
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

  app.get('/api/dojo/compare', requireScope('traces:read'), async (req, res) => {
    try {
      const runAId = typeof req.query.runAId === 'string' && req.query.runAId.trim() ? req.query.runAId.trim() : null
      const runBId = typeof req.query.runBId === 'string' && req.query.runBId.trim() ? req.query.runBId.trim() : null
      const report = await stores.dojoComparison.compareRuns(stores.runs, stores.traces, {
        runAId,
        runBId,
      })
      sendRedactedJson(res, 200, report)
    } catch (error) {
      sendRedactedJson(res, 500, { error: describeError(error) })
    }
  })

  app.get('/api/dojo/health-guardian', requireScope('traces:read'), async (_req, res) => {
    try {
      const result = await stores.healthGuardian.scanRunsForStuckProcesses(stores.runs, stores.traces, {
        autoTriggerResetAndRetry: false,
      })
      sendRedactedJson(res, 200, result)
    } catch (error) {
      sendRedactedJson(res, 500, { error: describeError(error) })
    }
  })

  app.get('/api/dojo/health-guardian/logs', requireScope('traces:read'), async (req, res) => {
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

  app.post('/api/dojo/health-guardian/scan', requireScope('traces:write'), async (req, res) => {
    try {
      const autoTrigger =
        typeof req.body?.autoTriggerResetAndRetry === 'boolean' ? req.body.autoTriggerResetAndRetry : undefined
      const launchLiveRun = Boolean(req.body?.launchLiveRun)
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

  app.post('/api/dojo/health-guardian/config', requireScope('traces:write'), async (req, res) => {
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

  app.post('/api/dojo/health-guardian/reset-retry', requireScope('traces:write'), async (req, res) => {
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
      const launchLiveRun = Boolean(req.body?.launchLiveRun)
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

  app.post('/api/dojo/health-guardian/simulate-stuck', requireScope('traces:write'), async (_req, res) => {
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

  const efficiencyExportSectionsEnum = z.enum([
    'summary_kpis',
    'pillars_matrix',
    'hypotheses_ledger',
    'checkpoint_queues',
    'idempotency_ledger',
    'recent_operations',
  ])

  app.get('/api/agent-efficiency/export/history', requireScope('traces:read'), async (_req, res) => {
    try {
      const history = stores.efficiencyHub.getEfficiencyAuditExportHistory()
      sendRedactedJson(res, 200, { history })
    } catch (error) {
      sendRedactedJson(res, 500, { error: describeError(error) })
    }
  })

  app.post('/api/agent-efficiency/export', requireScope('traces:read'), async (req, res) => {
    const schema = z.object({
      format: z.enum(['json', 'csv', 'both']).optional(),
      includedSections: z.array(efficiencyExportSectionsEnum).max(6).optional(),
      includeUtf8Bom: z.boolean().optional(),
      generatedBy: z.string().max(120).optional(),
    })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, {
        error: 'Nieprawidłowe parametry eksportu raportu audytu efektywności AI.',
        details: parsed.error.flatten(),
      })
      return
    }
    try {
      const caller = (req as Request & { caller?: AuthenticatedCaller }).caller
      const bundle = await stores.efficiencyHub.exportFullEfficiencyAuditReport({
        format: parsed.data.format ?? 'both',
        includedSections: parsed.data.includedSections,
        includeUtf8Bom: parsed.data.includeUtf8Bom,
        generatedBy: parsed.data.generatedBy ?? caller?.label ?? 'operator-console',
      })
      hub.publish('agent_efficiency_updated', {
        pillar: 'efficiency_audit_export',
        exportId: bundle.exportId,
        format: bundle.format,
        reportSha256: bundle.reportSha256,
      })
      sendRedactedJson(res, 200, bundle)
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.get('/api/agent-efficiency/export/download', requireScope('traces:read'), async (req, res) => {
    const formatParam = req.query.format === 'csv' ? 'csv' : 'json'
    const includeUtf8Bom = req.query.bom === '1' || req.query.bom === 'true'
    const rawSections =
      typeof req.query.sections === 'string' && req.query.sections.trim().length > 0
        ? req.query.sections
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean)
        : undefined
    const parsedSections = rawSections
      ? z.array(efficiencyExportSectionsEnum).safeParse(rawSections)
      : null
    if (parsedSections && !parsedSections.success) {
      sendRedactedJson(res, 400, {
        error: 'Nieprawidłowa lista sekcji w parametrze query sections.',
      })
      return
    }
    try {
      const caller = (req as Request & { caller?: AuthenticatedCaller }).caller
      const bundle = await stores.efficiencyHub.exportFullEfficiencyAuditReport({
        format: formatParam,
        includedSections: parsedSections?.success ? parsedSections.data : undefined,
        includeUtf8Bom,
        generatedBy: caller?.label ?? 'operator-download',
      })
      res.setHeader('X-MCP-Export-Id', bundle.exportId)
      res.setHeader('X-MCP-Report-SHA256', bundle.reportSha256)
      if (formatParam === 'csv') {
        res.setHeader('Content-Type', 'text/csv; charset=utf-8')
        res.setHeader('Content-Disposition', `attachment; filename="${bundle.csvFileName}"`)
        res.status(200).send(bundle.csvContent)
        return
      }
      res.setHeader('Content-Type', 'application/json; charset=utf-8')
      res.setHeader('Content-Disposition', `attachment; filename="${bundle.jsonFileName}"`)
      res.status(200).send(bundle.jsonContent)
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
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

  app.post('/api/dojo/multimodal-intake', requireScope('traces:write'), async (req, res) => {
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

  app.post('/api/dojo/multimodal-intake/:id/toggle-pin', requireScope('traces:write'), async (req, res) => {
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

  app.delete('/api/dojo/multimodal-intake/:id', requireScope('traces:write'), async (req, res) => {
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

  app.post('/api/dojo/multimodal-intake/inject-prompt', requireScope('traces:read'), async (req, res) => {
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

  app.post('/api/dojo/drift-detector/analyze', requireScope('traces:write'), async (req, res) => {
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

  app.post('/api/dojo/drift-detector/:id/reanchor', requireScope('traces:write'), async (req, res) => {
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
  app.get('/api/workspace/memory-sweeper', requireScope('memory:read'), async (_req, res) => {
    try {
      const overview = await stores.sweeperPrioritizer.getSweeperOverview({
        memory: stores.memory,
        graph: stores.graph,
        runs: stores.runs,
        traces: stores.traces,
        goals: stores.goals,
      })
      sendRedactedJson(res, 200, overview)
    } catch (error) {
      sendRedactedJson(res, 500, { error: describeError(error) })
    }
  })

  app.post('/api/workspace/memory-sweeper/sweep', requireScope('memory:write'), async (req, res) => {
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

  app.post('/api/workspace/memory-sweeper/restore/:archiveId', requireScope('memory:write'), async (req, res) => {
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

  app.post('/api/workspace/memory-sweeper/toggle-pin', requireScope('memory:write'), async (req, res) => {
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

  app.patch('/api/workspace/memory-sweeper/config', requireScope('memory:write'), async (req, res) => {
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

  app.post('/api/orchestrator/task-prioritizer/apply', requireScope('traces:write'), async (req, res) => {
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

  app.post('/api/orchestrator/task-prioritizer/rl-feedback', requireScope('traces:write'), async (req, res) => {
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
  app.get('/api/dojo/compliance-auditor', requireScope('traces:read'), async (_req, res) => {
    try {
      const report = await stores.complianceBrainstorming.getComplianceReport()
      sendRedactedJson(res, 200, report)
    } catch (error) {
      sendRedactedJson(res, 500, { error: describeError(error) })
    }
  })

  app.post('/api/dojo/compliance-auditor/scan', requireScope('traces:write'), async (req, res) => {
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
      hub.publish('compliance_auditor_updated', {
        action: 'manual_scan_completed',
        complianceScorePct: report.complianceScorePct,
        totalOpenCount: report.totalOpenCount,
        highlightedRuleIds: report.highlightedRuleIds,
      })
      sendRedactedJson(res, 200, report)
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.post('/api/dojo/compliance-auditor/findings/:id/remediate', requireScope('traces:write'), async (req, res) => {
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

  app.patch('/api/dojo/compliance-auditor/config', requireScope('traces:write'), async (req, res) => {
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

  app.post('/api/brainstorming/boards', requireScope('traces:write'), async (req, res) => {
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

  app.put('/api/brainstorming/boards/:id', requireScope('traces:write'), async (req, res) => {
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

  app.delete('/api/brainstorming/boards/:id', requireScope('traces:write'), async (req, res) => {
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

  app.post('/api/brainstorming/boards/:id/notes', requireScope('traces:write'), async (req, res) => {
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

  app.patch('/api/brainstorming/boards/:id/notes/:noteId', requireScope('traces:write'), async (req, res) => {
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

  app.delete('/api/brainstorming/boards/:id/notes/:noteId', requireScope('traces:write'), async (req, res) => {
    try {
      const board = await stores.complianceBrainstorming.deleteStickyNote(req.params.id!, req.params.noteId!)
      hub.publish('brainstorming_updated', { action: 'note_deleted', boardId: req.params.id!, noteId: req.params.noteId! })
      sendRedactedJson(res, 200, { board })
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.post('/api/brainstorming/boards/:id/arrows', requireScope('traces:write'), async (req, res) => {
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

  app.delete('/api/brainstorming/boards/:id/arrows/:arrowId', requireScope('traces:write'), async (req, res) => {
    try {
      const board = await stores.complianceBrainstorming.deleteArrow(req.params.id!, req.params.arrowId!)
      hub.publish('brainstorming_updated', { action: 'arrow_deleted', boardId: req.params.id!, arrowId: req.params.arrowId! })
      sendRedactedJson(res, 200, { board })
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.post('/api/brainstorming/boards/:id/serialize', requireScope('traces:write'), async (req, res) => {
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

  app.get('/api/coordination-hub', requireScope('traces:read'), async (_req, res) => {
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

  app.post('/api/coordination-hub/blackboard', requireScope('traces:write'), async (req, res) => {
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

  app.post('/api/coordination-hub/locks/acquire', requireScope('traces:write'), async (req, res) => {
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

  app.post('/api/coordination-hub/locks/release', requireScope('traces:write'), async (req, res) => {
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

  app.post('/api/coordination-hub/consensus/propose', requireScope('traces:write'), async (req, res) => {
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

  app.post('/api/coordination-hub/consensus/vote', requireScope('traces:write'), async (req, res) => {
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

  app.post('/api/coordination-hub/bundles/assemble', requireScope('traces:write'), async (req, res) => {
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

  app.post('/api/coordination-hub/bundles/match-task', requireScope('traces:read'), async (req, res) => {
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

  app.post('/api/coordination-hub/presence', requireScope('traces:write'), async (req, res) => {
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

  app.post('/api/coordination-hub/auction', requireScope('traces:write'), async (req, res) => {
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

  app.get('/api/coordination-hub/playbooks', requireScope('traces:read'), async (_req, res) => {
    try {
      const playbooks = await stores.coordinationHub.listPlaybooks()
      sendRedactedJson(res, 200, { playbooks })
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.post('/api/coordination-hub/playbooks', requireScope('traces:write'), async (req, res) => {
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

  app.post('/api/coordination-hub/handoff-capsules', requireScope('traces:write'), async (req, res) => {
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

  app.post('/api/coordination-hub/env-doctor', requireScope('traces:write'), async (req, res) => {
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

  app.get('/api/coordination-hub/universal-registry', requireScope('traces:read'), async (req, res) => {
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

  app.post('/api/coordination-hub/universal-registry/register', requireScope('traces:write'), async (req, res) => {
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
          authorAgentId: parsed.data.authorAgentId ?? caller?.label ?? 'operator',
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

  app.post('/api/coordination-hub/universal-registry/resolve-deps', requireScope('traces:write'), async (req, res) => {
    const schema = z.object({
      slug: z.string().min(2).max(100),
      autoInstallToSkillStore: z.boolean().optional(),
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

  app.post('/api/coordination-hub/universal-registry/record-usage', requireScope('traces:write'), async (req, res) => {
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

  app.post('/api/coordination-hub/universal-registry/pull', requireScope('traces:write'), async (req, res) => {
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

  app.post('/api/coordination-hub/universal-registry/verify', requireScope('traces:write'), async (req, res) => {
    const schema = z.object({
      slug: z.string().min(2).max(100),
      verifierAgentId: z.string().min(2).max(80),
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
      const entry = await stores.coordinationHub.verifyUniversalRegistrySkill(parsed.data)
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

  app.get('/api/coordination-hub/env-packs', requireScope('traces:read'), async (_req, res) => {
    try {
      const packs = await stores.coordinationHub.listSharedTeamEnvironmentPacks()
      sendRedactedJson(res, 200, { count: packs.length, packs })
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.post('/api/coordination-hub/env-packs/assemble', requireScope('traces:write'), async (req, res) => {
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

  app.post('/api/coordination-hub/federate-toolbelt', requireScope('traces:write'), async (req, res) => {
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

  app.post('/api/dojo/skill-suggestions', requireScope('traces:read'), async (req, res) => {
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

  app.post('/api/dojo/skill-suggestions/apply', requireScope('traces:write'), async (req, res) => {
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

  app.post('/api/coordination-hub/swarm-help', requireScope('traces:write'), async (req, res) => {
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

  app.post('/api/coordination-hub/swarm-help/:id/resolve', requireScope('traces:write'), async (req, res) => {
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

  app.post('/api/coordination-hub/sync-checkpoints', requireScope('traces:write'), async (req, res) => {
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
  app.get('/api/state-sync/status', requireScope('traces:read'), async (req, res) => {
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
      sendRedactedJson(res, 200, status)
    } catch (error) {
      sendRedactedJson(res, 500, { error: describeError(error) })
    }
  })

  app.post('/api/state-sync/broadcast', requireScope('traces:write'), async (req, res) => {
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

  app.post('/api/state-sync/sessions/sync', requireScope('traces:write'), async (req, res) => {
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

  app.post('/api/dojo/personas', requireScope('admin'), async (req, res) => {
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

  app.patch('/api/dojo/personas/:slug/auto-inject', requireScope('admin'), async (req, res) => {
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

  app.delete('/api/dojo/personas/:slug', requireScope('admin'), async (req, res) => {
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

  app.post('/api/mcp/plugin-scaffolder/generate', requireScope('traces:read'), async (req, res) => {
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

  app.post('/api/mcp/plugin-scaffolder/materialize', requireScope('admin'), async (req, res) => {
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

  app.get('/api/dojo/session-report/history', requireScope('traces:read'), async (_req, res) => {
    try {
      const history = await stores.coordinationHub.listSessionReportExportHistory()
      sendRedactedJson(res, 200, { history })
    } catch (error) {
      sendRedactedJson(res, 500, { error: describeError(error) })
    }
  })

  app.post('/api/dojo/session-report/export', requireScope('traces:read'), async (req, res) => {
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

  app.get('/api/dojo/session-report/download/:runId', requireScope('traces:read'), async (req, res) => {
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
  app.get('/api/mcp/fleet-overview', requireScope('traces:read'), async (_req, res) => {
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

  app.post('/api/mcp/fleet-overview/probe', requireScope('traces:read'), async (req, res) => {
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

  app.post('/api/mcp/fleet-overview/heartbeat-poll', requireScope('traces:read'), async (_req, res) => {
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
        for (const alert of result.newlyTriggeredAlerts.slice(0, 3)) {
          void stores.coordinationHub
            .dispatchCriticalSystemEvent({
              eventType:
                alert.alertKind === 'server_disconnected'
                  ? 'mcp_server_disconnected'
                  : 'mcp_high_latency_spike',
              severity: alert.severity === 'critical' ? 'critical' : 'warning',
              title: `Alarm Floty MCP: ${alert.serverName}`,
              summary: alert.reason,
              sourceSubsystem: 'MCP Fleet Heartbeat Monitor',
              details: {
                alertId: alert.alertId,
                serverId: alert.serverId,
                serverName: alert.serverName,
                consecutiveFailures: alert.consecutiveFailures,
                lastKnownRttMs: alert.lastKnownRttMs,
              },
              triggeredBy: 'fleet-heartbeat-daemon',
            })
            .catch(() => {})
        }
      }
      sendRedactedJson(res, 200, result)
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.patch('/api/mcp/fleet-overview/heartbeat-config', requireScope('traces:read'), async (req, res) => {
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

  app.post('/api/mcp/fleet-overview/simulate-fault', requireScope('traces:read'), async (req, res) => {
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

  app.post('/api/mcp/fleet-overview/alerts/:alertId/action', requireScope('traces:read'), async (req, res) => {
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

  app.post('/api/workflows/routing-flowchart/step-trace', requireScope('traces:read'), async (req, res) => {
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
  app.get('/api/orchestrator/projects/:id/autonomous-swarm', requireScope('traces:read'), async (req, res) => {
    try {
      const swarm = await stores.coordinationHub.getAutonomousSwarmStatusReport(
        {
          orchestrator: stores.orchestrator,
        },
        req.params.id,
      )
      sendRedactedJson(res, 200, { swarm })
    } catch (error) {
      sendRedactedJson(res, 404, { error: describeError(error) })
    }
  })

  app.post('/api/orchestrator/projects/:id/autonomous-swarm/execute', requireScope('admin'), async (req, res) => {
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
          runs: stores.runs,
          traces: stores.traces,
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
      sendRedactedJson(res, 400, { error: describeError(error) })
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

  app.post('/api/brainstorming/boards/:id/routing-telemetry/pulse', requireScope('traces:write'), async (req, res) => {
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
  app.get('/api/orchestrator/autonomous-swarm/analytics', requireScope('traces:read'), async (req, res) => {
    try {
      const projectId = typeof req.query.projectId === 'string' ? req.query.projectId : undefined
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

  app.post('/api/evals/benchmarks/run', requireScope('traces:write'), async (req, res) => {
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

  app.post('/api/mcp/fleet-overview/jsonrpc-telemetry/capture', requireScope('traces:read'), async (req, res) => {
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

  app.post('/api/mcp/fleet-overview/export-report', requireScope('traces:read'), async (req, res) => {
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
  app.get('/api/behavior-audit', requireScope('traces:read'), async (_req, res) => {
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

  app.post('/api/behavior-audit/scan', requireScope('traces:write'), async (req, res) => {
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

  app.post('/api/behavior-audit/findings/:id/remediate', requireScope('traces:write'), async (req, res) => {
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

  app.patch('/api/behavior-audit/config', requireScope('traces:write'), async (req, res) => {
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

  // --- Suite 60: MCP Fleet 24-Hour Historical Ping Latency Trends REST API ---
  app.get('/api/mcp/fleet-overview/ping-history-24h', requireScope('traces:read'), async (req, res) => {
    try {
      const serverId =
        typeof req.query.serverId === 'string' && req.query.serverId.trim().length > 0
          ? req.query.serverId.trim()
          : undefined
      const pingHistory = await stores.coordinationHub.getMcpFleetPingLatency24hReport(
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
      sendRedactedJson(res, 200, { pingHistory })
    } catch (error) {
      sendRedactedJson(res, 500, { error: describeError(error) })
    }
  })

  // --- Suite 70y: MCP Fleet Real-Time Request Intensity & Latency Telemetry API (Recharts) ---
  const realtimeTrafficQuerySchema = z.object({
    windowSeconds: z
      .enum(['60', '300', '900'])
      .optional()
      .transform((val) => (val ? (Number(val) as 60 | 300 | 900) : 300)),
    buckets: z
      .string()
      .regex(/^\d+$/, 'buckets musi być liczbą całkowitą (12–60)')
      .optional()
      .transform((val) => (val !== undefined ? Number(val) : 24))
      .refine((n) => Number.isInteger(n) && n >= 12 && n <= 60, {
        message: 'buckets musi mieścić się w zakresie 12–60',
      }),
    serverId: z
      .string()
      .trim()
      .max(120)
      .regex(/^[a-zA-Z0-9._:-]+$/, 'Nieprawidłowy format serverId')
      .optional(),
  })

  app.get('/api/mcp/fleet-overview/realtime-traffic', requireScope('traces:read'), async (req, res) => {
    try {
      const parsed = realtimeTrafficQuerySchema.safeParse({
        windowSeconds: typeof req.query.windowSeconds === 'string' ? req.query.windowSeconds.trim() : undefined,
        buckets: typeof req.query.buckets === 'string' ? req.query.buckets.trim() : undefined,
        serverId:
          typeof req.query.serverId === 'string' && req.query.serverId.trim().length > 0
            ? req.query.serverId.trim()
            : undefined,
      })
      if (!parsed.success) {
        return sendRedactedJson(res, 400, {
          error: parsed.error.issues[0]?.message ?? 'Nieprawidłowe parametry zapytania telemetrii',
        })
      }

      const traffic = await stores.coordinationHub.getMcpFleetRealtimeTrafficLatencyReport(
        {
          traces: stores.traces,
          bridge: stores.bridge,
          runs: stores.runs,
        },
        {
          windowSeconds: parsed.data.windowSeconds,
          buckets: parsed.data.buckets,
          serverId: parsed.data.serverId,
          externalSessions: [...externalMcpSessions.values()],
        },
      )
      res.setHeader('Cache-Control', 'no-store')
      sendRedactedJson(res, 200, { traffic })
    } catch (error) {
      sendRedactedJson(res, 500, { error: describeError(error) })
    }
  })

  // --- Suite 60: Project Orchestrator Automated Code Patch Peer Review Queue REST API ---
  app.get('/api/orchestrator/patch-peer-review-queue', requireScope('traces:read'), async (req, res) => {
    try {
      const projectId =
        typeof req.query.projectId === 'string' && req.query.projectId.trim().length > 0
          ? req.query.projectId.trim()
          : null
      const queue = await stores.coordinationHub.getCodePatchPeerReviewQueueReport(
        { orchestrator: stores.orchestrator },
        projectId,
      )
      sendRedactedJson(res, 200, queue)
    } catch (error) {
      sendRedactedJson(res, 500, { error: describeError(error) })
    }
  })

  app.post('/api/orchestrator/patch-peer-review-queue/enqueue', requireScope('traces:write'), async (req, res) => {
    const schema = z.object({
      projectId: z.string().max(120).optional(),
      workstreamId: z.string().max(120).optional(),
      authorAgentId: z.string().min(1).max(120),
      authorAgentName: z.string().max(120).optional(),
      authorRole: z.string().max(120).optional(),
      patchTitle: z.string().min(2).max(240),
      summary: z.string().max(600).optional(),
      targetFilePaths: z.array(z.string().min(1).max(240)).min(1).max(25),
      unifiedDiffPatch: z.string().min(4).max(25_000),
      requiredApprovals: z.number().int().min(1).max(4).optional(),
    })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, {
        error: 'Nieprawidłowe dane zgłoszenia patcha do kolejki Peer Review.',
        details: parsed.error.flatten(),
      })
      return
    }
    try {
      const outcome = await stores.coordinationHub.enqueueCodePatchForPeerReview(
        { orchestrator: stores.orchestrator },
        parsed.data,
      )
      hub.publish('coordination_hub_updated', {
        action: 'code_patch_enqueued',
        patchId: outcome.item.patchId,
        authorAgentId: outcome.item.authorAgentId,
      })
      sendRedactedJson(res, 201, outcome)
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.post('/api/orchestrator/patch-peer-review-queue/auto-review', requireScope('traces:write'), async (req, res) => {
    const schema = z.object({
      projectId: z.string().max(120).nullable().optional(),
      patchId: z.string().max(120).nullable().optional(),
    })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, {
        error: 'Nieprawidłowe parametry wywołania auto-review.',
        details: parsed.error.flatten(),
      })
      return
    }
    try {
      const outcome = await stores.coordinationHub.runAutomatedCodePatchPeerReviewCycle(
        { orchestrator: stores.orchestrator },
        parsed.data,
      )
      hub.publish('coordination_hub_updated', {
        action: 'code_patch_auto_review_completed',
        reviewedPatchesCount: outcome.reviewedPatchesCount,
        newlyApprovedCount: outcome.newlyApprovedCount,
      })
      sendRedactedJson(res, 200, outcome)
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.post('/api/orchestrator/patch-peer-review-queue/:patchId/sign-off', requireScope('traces:write'), async (req, res) => {
    const schema = z.object({
      reviewerAgentId: z.string().min(1).max(120),
      reviewerAgentName: z.string().max(120).optional(),
      reviewerRole: z.string().max(120).optional(),
      verdict: z.enum(['approve', 'request_changes', 'reject']).default('approve'),
      reviewComment: z.string().min(2).max(600),
      securityChecklistPassed: z.boolean().optional(),
    })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, {
        error: 'Nieprawidłowe dane podpisu partnerskiego patcha.',
        details: parsed.error.flatten(),
      })
      return
    }
    try {
      const outcome = await stores.coordinationHub.submitCodePatchPeerSignOff(
        { orchestrator: stores.orchestrator },
        {
          patchId: String(req.params.patchId),
          ...parsed.data,
        },
      )
      hub.publish('coordination_hub_updated', {
        action: 'code_patch_signed_off',
        patchId: outcome.item.patchId,
        reviewerAgentId: outcome.signOff.reviewerAgentId,
        verdict: outcome.signOff.verdict,
        status: outcome.item.status,
      })
      sendRedactedJson(res, 200, outcome)
    } catch (error) {
      const msg = describeError(error)
      const status = msg.includes('SELF_PATCH_SIGNOFF_FORBIDDEN') ? 403 : 400
      sendRedactedJson(res, status, { error: msg })
    }
  })

  app.post('/api/orchestrator/patch-peer-review-queue/:patchId/deploy', requireScope('traces:write'), async (req, res) => {
    const schema = z.object({
      deployedByAgentId: z.string().max(120).optional(),
    })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, { error: 'Nieprawidłowe parametry wdrożenia patcha.' })
      return
    }
    try {
      const outcome = await stores.coordinationHub.deployApprovedCodePatch(
        { orchestrator: stores.orchestrator },
        String(req.params.patchId),
        parsed.data.deployedByAgentId,
      )
      hub.publish('coordination_hub_updated', {
        action: 'code_patch_deployed',
        patchId: outcome.item.patchId,
        deploymentReceiptSha256: outcome.deploymentReceiptSha256,
      })
      sendRedactedJson(res, 200, outcome)
    } catch (error) {
      const msg = describeError(error)
      const status = msg.includes('PATCH_PEER_SIGNOFF_REQUIRED') ? 409 : 400
      sendRedactedJson(res, status, { error: msg })
    }
  })

  // ============================================================================
  // BULK MCP FLEET STATUS PDF EXPORT & DOJO REAL-TIME HARDWARE RESOURCE MONITOR
  // ============================================================================

  app.get('/api/mcp/fleet-overview/bulk-export-pdf/history', requireScope('traces:read'), async (_req, res) => {
    try {
      const history = await stores.coordinationHub.getBulkMcpFleetPdfExportHistory()
      sendRedactedJson(res, 200, { history })
    } catch (error) {
      sendRedactedJson(res, 500, { error: describeError(error) })
    }
  })

  app.post('/api/mcp/fleet-overview/bulk-export-pdf', requireScope('traces:read'), async (req, res) => {
    const schema = z.object({
      serverIds: z.array(z.string().max(120)).max(50).optional(),
      exportProfile: z
        .enum(['full_fleet_status', 'custom_server_batch', 'degraded_incident_pack'])
        .optional(),
      includeExecutiveKpis: z.boolean().optional(),
      includePerServerStatusSheets: z.boolean().optional(),
      include24hLatencyTrends: z.boolean().optional(),
      includeActiveAlertsAndIncidents: z.boolean().optional(),
      includeRawJsonRpcTraces: z.boolean().optional(),
      maxJsonRpcFramesPerServer: z.number().int().min(2).max(20).optional(),
      generatedBy: z.string().max(120).optional(),
    })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, {
        error: 'Nieprawidłowe parametry masowego eksportu PDF floty MCP.',
        details: parsed.error.flatten(),
      })
      return
    }
    try {
      const report = await stores.coordinationHub.exportBulkMcpFleetStatusPdfReport(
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
      hub.publish('coordination_hub_updated', {
        action: 'mcp_fleet_bulk_pdf_exported',
        bulkExportId: report.bulkExportId,
        includedServersCount: report.includedServersCount,
        bundleSha256Seal: report.bundleSha256Seal,
      })
      sendRedactedJson(res, 200, report)
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.get('/api/mcp/fleet-overview/bulk-export-pdf/download', requireScope('traces:read'), async (req, res) => {
    try {
      const rawServerIds =
        typeof req.query.serverIds === 'string' && req.query.serverIds.trim()
          ? req.query.serverIds
              .split(',')
              .map((s) => s.trim())
              .filter(Boolean)
          : undefined
      const rawProfile =
        req.query.exportProfile === 'custom_server_batch' ||
        req.query.exportProfile === 'degraded_incident_pack'
          ? req.query.exportProfile
          : 'full_fleet_status'

      const report = await stores.coordinationHub.exportBulkMcpFleetStatusPdfReport(
        {
          traces: stores.traces,
          bridge: stores.bridge,
          runs: stores.runs,
        },
        {
          serverIds: rawServerIds,
          exportProfile: rawProfile,
          externalSessions: [...externalMcpSessions.values()],
        },
      )
      const pdfBuffer = Buffer.from(report.compiledPdfDocument.base64Pdf, 'base64')
      res.setHeader('Content-Type', 'application/pdf')
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="${report.compiledPdfDocument.fileName}"`,
      )
      res.setHeader('X-MCP-Bulk-Export-Id', report.bulkExportId)
      res.setHeader('X-MCP-Bundle-SHA256', report.bundleSha256Seal)
      res.status(200).send(pdfBuffer)
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.post('/api/mcp/fleet-overview/bulk-export-stats', requireScope('traces:read'), async (req, res) => {
    const schema = z.object({
      format: z.enum(['pdf', 'csv', 'both']).default('both'),
      exportProfile: z
        .enum(['full_fleet_stats', 'custom_server_batch', 'degraded_incident_pack'])
        .default('full_fleet_stats'),
      serverIds: z.array(z.string().max(120)).max(50).optional(),
      toolGroupFilter: z.string().max(80).nullable().optional(),
      toolSearchQuery: z.string().max(200).nullable().optional(),
      includeServerAnalytics: z.boolean().default(true),
      includeActiveConnections: z.boolean().default(true),
      includeToolTelemetry: z.boolean().default(true),
      includeAlertsAndIncidents: z.boolean().default(true),
    })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, {
        error: parsed.error.issues[0]?.message ?? 'Nieprawidłowe parametry masowego eksportu statystyk floty MCP.',
      })
      return
    }

    try {
      const caller = (req as Request & { caller: AuthenticatedCaller }).caller
      const externalSessions = [...externalMcpSessions.values()]
      const [overview, pingHistory] = await Promise.all([
        stores.coordinationHub.getMcpFleetOverviewReport(
          {
            traces: stores.traces,
            bridge: stores.bridge,
            runs: stores.runs,
          },
          { externalSessions },
        ),
        stores.coordinationHub.getMcpFleetPingLatency24hReport(
          {
            traces: stores.traces,
            bridge: stores.bridge,
            runs: stores.runs,
          },
          { externalSessions },
        ),
      ])

      const report = generateMcpFleetBulkStatisticsReport({
        request: parsed.data,
        generatedBy: caller?.label ?? 'mcp-fleet-operator',
        overview,
        pingHistory,
      })

      hub.publish('coordination_hub_updated', {
        action: 'mcp_fleet_bulk_stats_exported',
        exportId: report.exportId,
        format: parsed.data.format,
        includedServersCount: report.statistics.includedServersCount,
        bundleSha256: report.bundleSha256,
      })

      const safePayload = redactMessage({ report })
      if (safePayload.report.pdf && report.pdf) {
        // Preserve compiled PDF 1.4 Base64 stream integrity (already redacted prior to PDF compilation)
        safePayload.report.pdf.base64 = report.pdf.base64
      }
      res
        .status(200)
        .setHeader('Content-Type', 'application/json; charset=utf-8')
        .setHeader('Cache-Control', 'no-store')
        .send(JSON.stringify(safePayload))
    } catch (error) {
      sendRedactedJson(res, 500, { error: describeError(error) })
    }
  })

  app.get('/api/mcp/fleet-overview/bulk-export-stats/download', requireScope('traces:read'), async (req, res) => {
    try {
      const format = req.query.format === 'csv' ? 'csv' : 'pdf'
      const exportProfile =
        req.query.exportProfile === 'custom_server_batch' ||
        req.query.exportProfile === 'degraded_incident_pack'
          ? req.query.exportProfile
          : 'full_fleet_stats'
      const serverIds =
        typeof req.query.serverIds === 'string' && req.query.serverIds.trim()
          ? req.query.serverIds
              .split(',')
              .map((s) => s.trim().slice(0, 120))
              .filter(Boolean)
              .slice(0, 50)
          : undefined
      const toolGroupFilter =
        typeof req.query.toolGroupFilter === 'string' ? req.query.toolGroupFilter.trim().slice(0, 80) : null
      const toolSearchQuery =
        typeof req.query.toolSearchQuery === 'string' ? req.query.toolSearchQuery.trim().slice(0, 200) : null

      const caller = (req as Request & { caller: AuthenticatedCaller }).caller
      const externalSessions = [...externalMcpSessions.values()]
      const [overview, pingHistory] = await Promise.all([
        stores.coordinationHub.getMcpFleetOverviewReport(
          {
            traces: stores.traces,
            bridge: stores.bridge,
            runs: stores.runs,
          },
          { externalSessions },
        ),
        stores.coordinationHub.getMcpFleetPingLatency24hReport(
          {
            traces: stores.traces,
            bridge: stores.bridge,
            runs: stores.runs,
          },
          { externalSessions },
        ),
      ])

      const report = generateMcpFleetBulkStatisticsReport({
        request: {
          format,
          exportProfile,
          serverIds,
          toolGroupFilter,
          toolSearchQuery,
        },
        generatedBy: caller?.label ?? 'mcp-fleet-operator',
        overview,
        pingHistory,
      })

      res.setHeader('Cache-Control', 'no-store')
      res.setHeader('X-MCP-Stats-Export-Id', report.exportId)
      res.setHeader('X-MCP-Bundle-SHA256', report.bundleSha256)

      if (format === 'csv' && report.csv) {
        res.setHeader('Content-Type', 'text/csv; charset=utf-8')
        res.setHeader('Content-Disposition', `attachment; filename="${report.csv.fileName}"`)
        res.status(200).send(report.csv.content)
        return
      }

      if (report.pdf) {
        const pdfBuffer = Buffer.from(report.pdf.base64, 'base64')
        res.setHeader('Content-Type', 'application/pdf')
        res.setHeader('Content-Disposition', `attachment; filename="${report.pdf.fileName}"`)
        res.status(200).send(pdfBuffer)
        return
      }

      sendRedactedJson(res, 500, { error: 'Nie udało się wygenerować pliku eksportu statystyk floty MCP.' })
    } catch (error) {
      sendRedactedJson(res, 500, { error: describeError(error) })
    }
  })

  app.get('/api/dojo/hardware-monitor', requireScope('traces:read'), async (_req, res) => {
    try {
      const report = await stores.coordinationHub.getDojoRealtimeHardwareMonitorReport({
        runs: stores.runs,
      })
      res.setHeader('Cache-Control', 'no-store')
      sendRedactedJson(res, 200, report)
    } catch (error) {
      sendRedactedJson(res, 500, { error: describeError(error) })
    }
  })

  app.get('/api/dojo/hardware-monitor/cpu-trend', requireScope('traces:read'), async (req, res) => {
    const querySchema = z.object({
      range: z.enum(['1h', '24h']).default('1h'),
    })
    const rawRange = Array.isArray(req.query.range) ? req.query.range[0] : req.query.range
    const parsed = querySchema.safeParse({
      range: typeof rawRange === 'string' && rawRange.trim().length > 0 ? rawRange.trim() : undefined,
    })
    if (!parsed.success) {
      sendRedactedJson(res, 400, {
        error: 'Nieprawidłowy zakres czasowy wykresu trendu CPU Dojo (dozwolone: 1h lub 24h).',
      })
      return
    }
    try {
      const trendReport = await stores.coordinationHub.getDojoCpuLoadTrendReport(
        { runs: stores.runs },
        { range: parsed.data.range },
      )
      res.setHeader('Cache-Control', 'no-store')
      sendRedactedJson(res, 200, trendReport)
    } catch (error) {
      sendRedactedJson(res, 500, { error: describeError(error) })
    }
  })

  app.get('/api/dojo/hardware-monitor/ram-trend', requireScope('traces:read'), async (req, res) => {
    const querySchema = z.object({
      range: z.enum(['1h', '24h']).default('1h'),
    })
    const rawRange = Array.isArray(req.query.range) ? req.query.range[0] : req.query.range
    const parsed = querySchema.safeParse({
      range: typeof rawRange === 'string' && rawRange.trim().length > 0 ? rawRange.trim() : undefined,
    })
    if (!parsed.success) {
      sendRedactedJson(res, 400, {
        error: 'Nieprawidłowy zakres czasowy wykresu zużycia RAM Dojo (dozwolone: 1h lub 24h).',
      })
      return
    }
    try {
      const ramTrendReport = await stores.coordinationHub.getDojoRamUsageTrendReport(
        { runs: stores.runs },
        { range: parsed.data.range },
      )
      res.setHeader('Cache-Control', 'no-store')
      sendRedactedJson(res, 200, ramTrendReport)
    } catch (error) {
      sendRedactedJson(res, 500, { error: describeError(error) })
    }
  })

  app.get('/api/dojo/hardware-monitor/vram-trend', requireScope('traces:read'), async (req, res) => {
    const querySchema = z.object({
      range: z.enum(['15m', '1h', '6h', '24h']).default('1h'),
    })
    const rawRange = Array.isArray(req.query.range) ? req.query.range[0] : req.query.range
    const parsed = querySchema.safeParse({
      range: typeof rawRange === 'string' && rawRange.trim().length > 0 ? rawRange.trim() : undefined,
    })
    if (!parsed.success) {
      sendRedactedJson(res, 400, {
        error:
          'Nieprawidłowy przedział czasowy wykresu trendu historycznego VRAM Dojo (dozwolone: 15m, 1h, 6h lub 24h).',
      })
      return
    }
    try {
      const vramTrendReport = await stores.coordinationHub.getDojoVramUsageTrendReport(
        { runs: stores.runs },
        { range: parsed.data.range },
      )
      res.setHeader('Cache-Control', 'no-store')
      sendRedactedJson(res, 200, vramTrendReport)
    } catch (error) {
      sendRedactedJson(res, 500, { error: describeError(error) })
    }
  })

  app.get('/api/dojo/hardware-monitor/vram-allocation', requireScope('traces:read'), async (_req, res) => {
    try {
      const vramReport = await stores.coordinationHub.getDojoVramModelAllocationReport({
        runs: stores.runs,
      })
      res.setHeader('Cache-Control', 'no-store')
      sendRedactedJson(res, 200, vramReport)
    } catch (error) {
      sendRedactedJson(res, 500, { error: describeError(error) })
    }
  })

  app.get('/api/dojo/hardware-monitor/vram-alerts/history', requireScope('traces:read'), async (req, res) => {
    const querySchema = z.object({
      instanceId: z.string().trim().max(120).optional(),
      modelId: z.string().trim().max(120).optional(),
      matchScope: z.enum(['primary_culprit', 'participating']).optional(),
      status: z.enum(['all', 'active', 'acknowledged']).optional(),
      severity: z.enum(['all', 'warning_breach', 'critical_breach']).optional(),
      search: z.string().trim().max(160).optional(),
      limit: z.coerce.number().int().min(1).max(100).optional(),
    })
    const parsed = querySchema.safeParse(req.query ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, {
        error: 'Nieprawidłowe parametry filtrowania historii przekroczeń limitu VRAM.',
      })
      return
    }
    try {
      const historyReport = await stores.coordinationHub.getDojoVramBreachHistoryReport(
        { runs: stores.runs },
        parsed.data,
      )
      res.setHeader('Cache-Control', 'no-store')
      sendRedactedJson(res, 200, historyReport)
    } catch (error) {
      sendRedactedJson(res, 500, { error: describeError(error) })
    }
  })

  app.post('/api/dojo/hardware-monitor/sample', requireScope('traces:read'), async (req, res) => {
    const schema = z.object({
      action: z
        .enum([
          'sample',
          'stress_burst',
          'gpu_overload_90',
          'vram_overload_90',
          'compact_memory',
        ])
        .optional(),
      targetInstanceId: z.string().trim().max(120).optional(),
    })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, { error: 'Nieprawidłowy tryb próbkowania zasobów sprzętowych Dojo.' })
      return
    }
    try {
      const report = await stores.coordinationHub.sampleDojoHardwareTelemetryTick(
        { runs: stores.runs },
        {
          action: parsed.data.action ?? 'sample',
          targetInstanceId: parsed.data.targetInstanceId,
        },
      )
      hub.publish('coordination_hub_updated', {
        action: 'dojo_hardware_telemetry_sampled',
        sampleId: report.currentSnapshot.sampleId,
        cpuPct: report.currentSnapshot.cpuUtilizationPct,
        gpuPct: report.currentSnapshot.gpuUtilizationPct,
        vramPct: report.currentSnapshot.gpuVramUtilizationPct,
        ramPct: report.currentSnapshot.ramUtilizationPct,
        gpuOverloadActive: report.gpuOverloadActive,
        vramOverloadActive: report.vramOverloadActive,
      })
      if (
        report.currentSnapshot.gpuUtilizationPct > report.config.gpuCriticalAlertThresholdPct &&
        report.activeGpuOverloadAlert
      ) {
        hub.publish('dojo_gpu_overload_alert', {
          alert: report.activeGpuOverloadAlert,
          snapshot: report.currentSnapshot,
          config: report.config,
        })
        void stores.coordinationHub
          .dispatchCriticalSystemEvent({
            eventType: 'resource_governor_pressure_80pct',
            severity: 'critical',
            title: `Krytyczne przeciążenie GPU w Dojo: ${report.currentSnapshot.gpuUtilizationPct}% (> ${report.config.gpuCriticalAlertThresholdPct}%)`,
            summary: `Akcelerator Tensor GPU środowiska Dojo osiągnął ${report.currentSnapshot.gpuUtilizationPct}% (${report.currentSnapshot.gpuVramUsedMb} MB VRAM, ${report.currentSnapshot.gpuTemperatureCelsius}°C, ${report.currentSnapshot.gpuPowerDrawWatts} W).`,
            sourceSubsystem: 'Dojo Hardware Monitor (>90% GPU Alert)',
            dryRunOnly: true,
            triggeredBy: 'dojo-gpu-overload-monitor',
          })
          .catch(() => undefined)
      }
      const vramCritPct = report.config.vramCriticalAlertThresholdPct ?? 90
      if (
        report.currentSnapshot.gpuVramUtilizationPct > vramCritPct &&
        report.activeVramOverloadAlert
      ) {
        hub.publish('dojo_vram_overload_alert', {
          alert: report.activeVramOverloadAlert,
          snapshot: report.currentSnapshot,
          vramSummary: report.vramAllocationSummary,
          config: report.config,
        })
        void stores.coordinationHub
          .dispatchCriticalSystemEvent({
            eventType: 'resource_governor_pressure_80pct',
            severity: 'critical',
            title: `Krytyczne przeciążenie pamięci VRAM w Dojo: ${report.currentSnapshot.gpuVramUtilizationPct}% (> ${vramCritPct}%)`,
            summary: `Pamięć Tensor VRAM środowiska Dojo osiągnęła ${report.currentSnapshot.gpuVramUsedMb} / ${report.currentSnapshot.gpuVramTotalMb} MB (${report.currentSnapshot.gpuVramUtilizationPct}%). Dominujący model: ${report.activeVramOverloadAlert.topModelId} (${report.activeVramOverloadAlert.topModelVramMb} MB).`,
            sourceSubsystem: 'Dojo Hardware Monitor (>90% VRAM Alert)',
            dryRunOnly: true,
            triggeredBy: 'dojo-vram-overload-monitor',
          })
          .catch(() => undefined)
      }
      if (parsed.data.action === 'compact_memory') {
        hub.publish('dojo_vram_overload_acknowledged', {
          alertId: 'all',
          acknowledgedAt: new Date().toISOString(),
        })
      }
      sendRedactedJson(res, 200, report)
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.post('/api/dojo/hardware-monitor/alerts/acknowledge', requireScope('traces:read'), async (req, res) => {
    const schema = z.object({
      alertId: z.string().trim().max(120).optional(),
      acknowledgedBy: z.string().trim().max(120).optional(),
    })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, { error: 'Nieprawidłowe parametry potwierdzenia alarmu GPU Dojo.' })
      return
    }
    try {
      const report = await stores.coordinationHub.acknowledgeDojoGpuOverloadAlert(
        { runs: stores.runs },
        parsed.data,
      )
      hub.publish('dojo_gpu_overload_acknowledged', {
        alertId: parsed.data.alertId ?? 'all',
        acknowledgedAt: new Date().toISOString(),
      })
      if (parsed.data.alertId?.startsWith('vram_alrt_')) {
        hub.publish('dojo_vram_overload_acknowledged', {
          alertId: parsed.data.alertId,
          acknowledgedAt: new Date().toISOString(),
        })
      }
      sendRedactedJson(res, 200, report)
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.post('/api/dojo/hardware-monitor/vram-alerts/acknowledge', requireScope('traces:read'), async (req, res) => {
    const schema = z.object({
      alertId: z.string().trim().max(120).optional(),
      acknowledgedBy: z.string().trim().max(120).optional(),
      acknowledgeScope: z.enum(['single', 'up_to_target', 'all']).optional(),
    })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, { error: 'Nieprawidłowe parametry potwierdzenia alarmu VRAM Dojo.' })
      return
    }
    try {
      const caller = (req as Request & { caller?: AuthenticatedCaller }).caller
      const report = await stores.coordinationHub.acknowledgeDojoVramOverloadAlert(
        { runs: stores.runs },
        {
          alertId: parsed.data.alertId,
          acknowledgedBy: parsed.data.acknowledgedBy || caller?.label || 'operator-console',
          acknowledgeScope: parsed.data.acknowledgeScope,
        },
      )
      hub.publish('dojo_vram_overload_acknowledged', {
        alertId: parsed.data.acknowledgeScope === 'all' ? 'all' : parsed.data.alertId ?? 'all',
        acknowledgedAt: new Date().toISOString(),
      })
      sendRedactedJson(res, 200, report)
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.patch('/api/dojo/hardware-monitor/config', requireScope('traces:write'), async (req, res) => {
    const schema = z.object({
      enabled: z.boolean().optional(),
      pollingIntervalMs: z.number().int().min(1000).max(15000).optional(),
      cpuWarningThresholdPct: z.number().int().min(40).max(98).optional(),
      gpuWarningThresholdPct: z.number().int().min(40).max(98).optional(),
      gpuCriticalAlertThresholdPct: z.number().int().min(70).max(99).optional(),
      vramCriticalAlertThresholdPct: z.number().int().min(70).max(99).optional(),
      ramWarningThresholdPct: z.number().int().min(40).max(98).optional(),
      gpuAccelerationProfile: z
        .enum(['cuda_tensor_rt', 'apple_metal_mps', 'webgpu_vulkan', 'cpu_avx512_fallback'])
        .optional(),
      alertNotificationMode: z.enum(['visual_and_audio', 'visual_only', 'muted']).optional(),
      audioAlertCooldownMs: z.number().int().min(2000).max(60000).optional(),
    })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, {
        error: 'Nieprawidłowa konfiguracja monitora zasobów sprzętowych Dojo.',
        details: parsed.error.flatten(),
      })
      return
    }
    try {
      const report = await stores.coordinationHub.updateDojoHardwareMonitorConfig(
        { runs: stores.runs },
        parsed.data,
      )
      hub.publish('coordination_hub_updated', {
        action: 'dojo_hardware_monitor_configured',
        config: report.config,
      })
      sendRedactedJson(res, 200, report)
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  // ==========================================================================
  // CRITICAL SYSTEM EVENT OUTBOUND WEBHOOK NOTIFICATIONS API
  // ==========================================================================

  const criticalEventTypeEnum = z.enum([
    'mcp_server_disconnected',
    'mcp_high_latency_spike',
    'security_policy_blocked',
    'behavior_audit_critical_finding',
    'dojo_run_failed_or_stuck',
    'resource_governor_pressure_80pct',
    'bridge_schema_drift_quarantine',
    'patch_peer_review_rejected',
  ])

  const criticalPayloadFormatEnum = z.enum([
    'standard_json',
    'slack_blocks',
    'discord_embed',
    'pagerduty_v2',
  ])

  app.get('/api/webhooks/critical-events', requireScope('traces:read'), async (_req, res) => {
    try {
      const overview = await stores.coordinationHub.getCriticalEventWebhooksOverview()
      sendRedactedJson(res, 200, overview)
    } catch (error) {
      sendRedactedJson(res, 500, { error: describeError(error) })
    }
  })

  app.post('/api/webhooks/critical-events', requireScope('admin'), async (req, res) => {
    const schema = z.object({
      name: z.string().min(2).max(140),
      description: z.string().max(400).optional(),
      targetUrl: z.string().min(8).max(500),
      enabled: z.boolean().optional(),
      subscribedEvents: z.array(criticalEventTypeEnum).min(1).max(12),
      minSeverity: z.enum(['warning', 'critical']).optional(),
      payloadFormat: criticalPayloadFormatEnum.optional(),
      customHeaders: z
        .array(
          z.object({
            name: z.string().min(2).max(64),
            value: z.string().max(512),
          }),
        )
        .max(10)
        .optional(),
      timeoutMs: z.number().int().min(1000).max(10000).optional(),
      maxRetries: z.number().int().min(0).max(3).optional(),
    })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, {
        error: 'Nieprawidłowa konfiguracja powiadomień webhook dla zdarzeń krytycznych.',
        details: parsed.error.flatten(),
      })
      return
    }
    try {
      const created = await stores.coordinationHub.createCriticalEventWebhook(parsed.data)
      hub.publish('coordination_hub_updated', {
        action: 'critical_event_webhook_created',
        webhookId: created.endpoint.id,
        name: created.endpoint.name,
      })
      sendRedactedJson(res, 201, created)
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.patch('/api/webhooks/critical-events/:id', requireScope('admin'), async (req, res) => {
    const schema = z.object({
      name: z.string().min(2).max(140).optional(),
      description: z.string().max(400).optional(),
      targetUrl: z.string().min(8).max(500).optional(),
      enabled: z.boolean().optional(),
      subscribedEvents: z.array(criticalEventTypeEnum).min(1).max(12).optional(),
      minSeverity: z.enum(['warning', 'critical']).optional(),
      payloadFormat: criticalPayloadFormatEnum.optional(),
      customHeaders: z
        .array(
          z.object({
            name: z.string().min(2).max(64),
            value: z.string().max(512),
          }),
        )
        .max(10)
        .optional(),
      timeoutMs: z.number().int().min(1000).max(10000).optional(),
      maxRetries: z.number().int().min(0).max(3).optional(),
    })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, {
        error: 'Nieprawidłowe dane aktualizacji endpointu webhook.',
        details: parsed.error.flatten(),
      })
      return
    }
    try {
      const updated = await stores.coordinationHub.updateCriticalEventWebhook(
        req.params.id,
        parsed.data,
      )
      hub.publish('coordination_hub_updated', {
        action: 'critical_event_webhook_updated',
        webhookId: updated.endpoint.id,
        enabled: updated.endpoint.enabled,
      })
      sendRedactedJson(res, 200, updated)
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.post(
    '/api/webhooks/critical-events/:id/rotate-secret',
    requireScope('admin'),
    async (req, res) => {
      try {
        const rotated = await stores.coordinationHub.rotateCriticalEventWebhookSecret(
          req.params.id,
        )
        hub.publish('coordination_hub_updated', {
          action: 'critical_event_webhook_secret_rotated',
          webhookId: rotated.endpoint.id,
        })
        sendRedactedJson(res, 200, rotated)
      } catch (error) {
        sendRedactedJson(res, 400, { error: describeError(error) })
      }
    },
  )

  app.delete('/api/webhooks/critical-events/:id', requireScope('admin'), async (req, res) => {
    try {
      const deleted = await stores.coordinationHub.deleteCriticalEventWebhook(req.params.id)
      hub.publish('coordination_hub_updated', {
        action: 'critical_event_webhook_deleted',
        webhookId: deleted.deletedId,
      })
      sendRedactedJson(res, 200, deleted)
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.post('/api/webhooks/critical-events/dispatch', requireScope('admin'), async (req, res) => {
    const schema = z.object({
      eventType: criticalEventTypeEnum,
      severity: z.enum(['warning', 'critical']).optional(),
      title: z.string().min(3).max(200).optional(),
      summary: z.string().min(3).max(1200).optional(),
      sourceSubsystem: z.string().max(120).optional(),
      details: z.record(z.string(), z.unknown()).optional(),
      targetWebhookId: z.string().max(120).optional(),
      dryRunOnly: z.boolean().optional(),
    })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, {
        error: 'Nieprawidłowe parametry testowej wysyłki powiadomienia webhook.',
        details: parsed.error.flatten(),
      })
      return
    }
    try {
      const caller = (req as Request & { caller?: AuthenticatedCaller }).caller
      const result = await stores.coordinationHub.dispatchCriticalSystemEvent({
        eventType: parsed.data.eventType,
        severity: parsed.data.severity ?? 'critical',
        title:
          parsed.data.title ??
          `Weryfikacja kanału powiadomień (${parsed.data.eventType})`,
        summary:
          parsed.data.summary ??
          'Testowe zdarzenie krytyczne wygenerowane przez operatora w celu weryfikacji podpisu HMAC-SHA256, formatu ładunku i dostępności endpointu docelowego.',
        sourceSubsystem: parsed.data.sourceSubsystem ?? 'Operator Webhook Console',
        details: parsed.data.details,
        targetWebhookId: parsed.data.targetWebhookId,
        dryRunOnly: parsed.data.dryRunOnly ?? false,
        triggeredBy: caller?.label ?? 'operator-console',
      })
      hub.publish('coordination_hub_updated', {
        action: 'critical_event_webhook_dispatched',
        dispatchedCount: result.dispatchedCount,
        eventType: parsed.data.eventType,
      })
      sendRedactedJson(res, 200, result)
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  // =========================================================================
  // MCP 2026 PROTOCOL LAB & EXTENSIONS API (/api/mcp-protocol/*)
  // =========================================================================

  app.get('/api/mcp-protocol/icons/:group.svg', (req, res) => {
    const group = String(req.params.group || 'gateway').replace(/[^a-z0-9_-]/gi, '')
    res.setHeader('Content-Type', 'image/svg+xml; charset=utf-8')
    res.setHeader('Cache-Control', 'public, max-age=3600')
    res.status(200).send(renderGroupIconSvg(group))
  })

  app.get('/api/mcp-protocol/overview', requireScope('traces:read'), async (req, res) => {
    try {
      const data = await mcpProtocol2026.getOverview(getRequestOrigin(req))
      sendRedactedJson(res, 200, data)
    } catch (error) {
      sendRedactedJson(res, 500, { error: describeError(error) })
    }
  })

  // 1. MCP Async Tasks
  app.get('/api/mcp-protocol/tasks', requireScope('traces:read'), async (req, res) => {
    const statusParam = typeof req.query.status === 'string' ? (req.query.status as McpTaskStatus) : undefined
    const tasks = await mcpProtocol2026.listTasks(statusParam)
    sendRedactedJson(res, 200, { tasks })
  })

  app.post('/api/mcp-protocol/tasks', requireScope('admin'), async (req, res) => {
    const schema = z.object({
      toolName: z.string().min(1).max(80),
      label: z.string().max(160).optional(),
      args: z.record(z.string(), z.unknown()).optional(),
      ttlMs: z.number().int().min(10_000).max(3_600_000).optional(),
      stepDelayMs: z.number().int().min(80).max(3000).optional(),
      requireElicitation: z.boolean().optional(),
      elicitationMode: z.enum(['form', 'url']).optional(),
    })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, { error: parsed.error.issues.map((i) => i.message).join('; ') })
      return
    }
    try {
      const task = await mcpProtocol2026.createAsyncTask(parsed.data)
      sendRedactedJson(res, 201, { task })
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.post('/api/mcp-protocol/tasks/:taskId/cancel', requireScope('admin'), async (req, res) => {
    const reason =
      typeof req.body?.reason === 'string' && req.body.reason.trim()
        ? req.body.reason.trim().slice(0, 200)
        : 'Anulowano przez operatora'
    const task = await mcpProtocol2026.cancelTask(req.params.taskId, reason)
    if (!task) {
      sendRedactedJson(res, 404, { error: 'Nie znaleziono zadania asynchronicznego.' })
      return
    }
    sendRedactedJson(res, 200, { task })
  })

  // 2. MCP Elicitation & MRTR
  app.get('/api/mcp-protocol/elicitations', requireScope('traces:read'), async (req, res) => {
    const statusParam = typeof req.query.status === 'string' ? (req.query.status as McpElicitationStatus) : undefined
    const elicitations = await mcpProtocol2026.listElicitations(statusParam)
    sendRedactedJson(res, 200, { elicitations })
  })

  app.post('/api/mcp-protocol/elicitations', requireScope('admin'), async (req, res) => {
    const schema = z.object({
      mode: z.enum(['form', 'url']),
      message: z.string().min(3).max(400),
      toolName: z.string().min(1).max(80).default('policy_deployment_gate'),
      url: z.string().max(2048).optional(),
      taskId: z.string().nullable().optional(),
    })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, { error: parsed.error.issues.map((i) => i.message).join('; ') })
      return
    }
    try {
      const elicitation = await mcpProtocol2026.createElicitationRequest(parsed.data)
      sendRedactedJson(res, 201, { elicitation })
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.post('/api/mcp-protocol/elicitations/:elicitationId/respond', requireScope('admin'), async (req, res) => {
    const schema = z.object({
      action: z.enum(['accept', 'decline', 'cancel']),
      content: z.record(z.string(), z.unknown()).optional(),
      requestState: z.string().max(200).optional(),
    })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, { error: parsed.error.issues.map((i) => i.message).join('; ') })
      return
    }
    const outcome = await mcpProtocol2026.respondToElicitation(req.params.elicitationId, parsed.data)
    if (!outcome.ok) {
      sendRedactedJson(res, outcome.statusCode, {
        error: outcome.error,
        validationErrors: outcome.validationErrors ?? [],
      })
      return
    }
    sendRedactedJson(res, 200, { elicitation: outcome.record })
  })

  // 3. Structured Outputs & SEP-973 Tool Icons
  app.get('/api/mcp-protocol/structured-schemas', requireScope('traces:read'), (_req, res) => {
    sendRedactedJson(res, 200, { schemas: mcpProtocol2026.listStructuredSchemas() })
  })

  app.post('/api/mcp-protocol/structured-schemas/test', requireScope('traces:read'), (req, res) => {
    const schema = z.object({
      toolName: z.string().min(1).max(80),
      samplePayload: z.record(z.string(), z.unknown()).optional(),
    })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, { error: parsed.error.issues.map((i) => i.message).join('; ') })
      return
    }
    const result = mcpProtocol2026.testStructuredOutput(parsed.data.toolName, parsed.data.samplePayload)
    sendRedactedJson(res, 200, result)
  })

  // 4. OAuth 2.1 Discovery, RFC 8707 & CIMD
  app.post('/api/mcp-protocol/oauth/config', requireScope('admin'), async (req, res) => {
    const schema = z.object({
      strictResourceIndicator: z.boolean().optional(),
      allowedAuthorizationServers: z.array(z.string()).max(10).optional(),
      canonicalResourceOverride: z.string().nullable().optional(),
    })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, { error: parsed.error.issues.map((i) => i.message).join('; ') })
      return
    }
    try {
      const config = await mcpProtocol2026.updateOAuthConfig(parsed.data)
      const metadata = mcpProtocol2026.buildProtectedResourceMetadata(getRequestOrigin(req))
      sendRedactedJson(res, 200, { oauthConfig: config, oauthMetadata: metadata })
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.post('/api/mcp-protocol/oauth/cimd/validate', requireScope('admin'), async (req, res) => {
    const schema = z.object({
      clientIdUrl: z.string().min(1).max(2048),
      metadataDocument: z
        .object({
          client_id: z.string().optional(),
          client_name: z.string().optional(),
          redirect_uris: z.array(z.string()).optional(),
          grant_types: z.array(z.string()).optional(),
          token_endpoint_auth_method: z.string().optional(),
        })
        .optional(),
    })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, { error: parsed.error.issues.map((i) => i.message).join('; ') })
      return
    }
    const record = await mcpProtocol2026.validateAndRegisterCimd(parsed.data)
    sendRedactedJson(res, record.status === 'verified' ? 200 : 400, { cimd: record })
  })

  app.post('/api/mcp-protocol/oauth/simulate-challenge', requireScope('traces:read'), (req, res) => {
    const requiredScope = typeof req.body?.requiredScope === 'string' ? req.body.requiredScope : 'tasks:write'
    const requestedResource = typeof req.body?.requestedResource === 'string' ? req.body.requestedResource : null
    const origin = getRequestOrigin(req)
    const resourceCheck = mcpProtocol2026.validateResourceIndicator(requestedResource, origin)
    const wwwAuthenticate = mcpProtocol2026.buildWwwAuthenticateHeader({
      origin,
      requiredScope,
      error: resourceCheck.ok ? 'insufficient_scope' : 'invalid_token',
      errorDescription: resourceCheck.ok
        ? `Wymagany dodatkowy zakres uprawnień: ${requiredScope}`
        : resourceCheck.reason,
    })
    sendRedactedJson(res, 200, {
      statusCode: resourceCheck.ok ? 403 : 401,
      wwwAuthenticate,
      resourceCheck,
    })
  })

  // 5. Stateless Discovery (HTTP-Native ETag + 304) & Live Subscriptions
  const handleDiscoverRequest = async (req: express.Request, res: express.Response) => {
    const profileRaw =
      typeof req.query?.profile === 'string'
        ? req.query.profile
        : typeof req.body?.profile === 'string'
          ? req.body.profile
          : 'gateway'
    const profile = profileRaw.slice(0, 40)
    const started = Date.now()
    const { payload, etag, cacheControl } = await mcpProtocol2026.buildStatelessDiscoveryWithEtag(
      getRequestOrigin(req),
      profile,
    )
    mcpProtocol2026.recordHeaderRoutingMetric({
      method: 'server/discover',
      toolOrTarget: profile,
      protocolVersion: MCP_PROTOCOL_2026_VERSION,
      durationMs: Math.max(1, Date.now() - started),
    })
    res.setHeader('Mcp-Method', 'server/discover')
    res.setHeader('Mcp-Name', profile)
    res.setHeader('MCP-Protocol-Version', MCP_PROTOCOL_2026_VERSION)
    res.setHeader('ETag', etag)
    res.setHeader('Cache-Control', cacheControl)
    res.setHeader('Vary', 'Origin')

    const ifNoneMatch = typeof req.headers['if-none-match'] === 'string' ? req.headers['if-none-match'].trim() : ''
    if (ifNoneMatch && (ifNoneMatch === etag || ifNoneMatch === `W/${etag}` || ifNoneMatch === '*')) {
      mcpProtocol2026.recordEtagCacheHit()
      res.status(304).end()
      return
    }
    sendRedactedJson(res, 200, { ...payload, etag })
  }

  app.get('/api/mcp-protocol/discover', requireScope('traces:read'), handleDiscoverRequest)
  app.post('/api/mcp-protocol/discover', requireScope('traces:read'), handleDiscoverRequest)

  app.post('/api/mcp-protocol/subscriptions', requireScope('admin'), async (req, res) => {
    const schema = z.object({
      uri: z.string().min(3).max(240),
      kind: z.enum(['resource', 'tools_list', 'resources_list', 'prompts_list']).default('resource'),
      subscriberLabel: z.string().max(120).optional(),
    })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, { error: parsed.error.issues.map((i) => i.message).join('; ') })
      return
    }
    try {
      const subscription = await mcpProtocol2026.subscribeResource(parsed.data)
      sendRedactedJson(res, 201, { subscription })
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.delete('/api/mcp-protocol/subscriptions/:subscriptionId', requireScope('admin'), async (req, res) => {
    const ok = await mcpProtocol2026.unsubscribeResource(req.params.subscriptionId)
    sendRedactedJson(res, ok ? 200 : 404, { unsubscribed: ok })
  })

  app.post('/api/mcp-protocol/subscriptions/emit', requireScope('admin'), async (req, res) => {
    const schema = z.object({
      notificationMethod: z.enum([
        'notifications/resources/updated',
        'notifications/tools/list_changed',
        'notifications/resources/list_changed',
        'notifications/prompts/list_changed',
      ]),
      uri: z.string().nullable().optional(),
      summary: z.string().min(2).max(240),
      payload: z.record(z.string(), z.unknown()).optional(),
    })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, { error: parsed.error.issues.map((i) => i.message).join('; ') })
      return
    }
    const event = await mcpProtocol2026.publishSubscriptionNotification(parsed.data)
    sendRedactedJson(res, 201, { event })
  })

  // 6. MCP Apps Sandbox & JSON-RPC Audit Gate
  app.get('/api/mcp-protocol/tasks/:taskId/result', requireScope('traces:read'), async (req, res) => {
    const outcome = await mcpProtocol2026.getTaskResult(req.params.taskId)
    if (!outcome.ok) {
      sendRedactedJson(res, outcome.statusCode, { error: outcome.error, taskStatus: outcome.taskStatus })
      return
    }
    sendRedactedJson(res, 200, outcome)
  })

  app.get('/api/mcp-protocol/apps', requireScope('traces:read'), async (_req, res) => {
    await mcpProtocol2026.ensureLoaded()
    sendRedactedJson(res, 200, { apps: mcpProtocol2026.listAppTemplates() })
  })

  app.post('/api/mcp-protocol/apps', requireScope('admin'), async (req, res) => {
    const schema = z.object({
      name: z.string().min(2).max(80),
      description: z.string().max(240).default('Własny widget MCP App'),
      toolBinding: z.string().min(1).max(80).default('env_overview'),
      allowedRpcMethods: z.array(z.string().min(1).max(64)).min(1).max(10),
      actions: z
        .array(
          z.object({
            label: z.string().min(1).max(64),
            method: z.string().min(1).max(64),
            params: z.record(z.string(), z.unknown()).optional(),
            danger: z.boolean().optional(),
          }),
        )
        .min(1)
        .max(6),
    })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, { error: parsed.error.issues.map((i) => i.message).join('; ') })
      return
    }
    const appTemplate = await mcpProtocol2026.registerCustomAppTemplate(parsed.data)
    sendRedactedJson(res, 201, { app: appTemplate })
  })

  app.delete('/api/mcp-protocol/apps/:id', requireScope('admin'), async (req, res) => {
    const deleted = await mcpProtocol2026.deleteCustomAppTemplate(req.params.id)
    sendRedactedJson(res, deleted ? 200 : 404, { deleted })
  })

  app.post('/api/mcp-protocol/apps/rpc', requireScope('admin'), async (req, res) => {
    const schema = z.object({
      appUri: z.string().min(5).max(200),
      sessionId: z.string().max(120).optional(),
      rpcPayload: z.object({
        jsonrpc: z.string().optional(),
        id: z.union([z.string(), z.number(), z.null()]).optional(),
        method: z.string().optional(),
        params: z.record(z.string(), z.unknown()).optional(),
      }),
    })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, { error: parsed.error.issues.map((i) => i.message).join('; ') })
      return
    }
    const outcome = await mcpProtocol2026.auditAndExecuteAppRpc({
      appUri: parsed.data.appUri,
      sessionId: parsed.data.sessionId ?? 'console-operator',
      origin: getRequestOrigin(req),
      rpcPayload: parsed.data.rpcPayload,
    })
    sendRedactedJson(res, 200, outcome)
  })

  // 7. MCP 2026 Primitives: Roots, Live Completions & Server-Initiated Sampling
  app.get('/api/mcp-protocol/roots', requireScope('traces:read'), async (_req, res) => {
    const roots = await mcpProtocol2026.listRoots()
    sendRedactedJson(res, 200, { roots })
  })

  app.post('/api/mcp-protocol/roots', requireScope('admin'), async (req, res) => {
    const schema = z.object({
      name: z.string().min(2).max(80),
      relativePath: z.string().min(1).max(260),
      readOnly: z.boolean().optional(),
    })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, { error: parsed.error.issues.map((i) => i.message).join('; ') })
      return
    }
    try {
      const root = await mcpProtocol2026.registerRoot(parsed.data)
      sendRedactedJson(res, 201, { root })
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.delete('/api/mcp-protocol/roots/:rootId', requireScope('admin'), async (req, res) => {
    const outcome = await mcpProtocol2026.removeRoot(req.params.rootId)
    if (!outcome.removed) {
      sendRedactedJson(res, outcome.reason?.includes('Domyślny') ? 409 : 404, {
        removed: false,
        error: outcome.reason ?? 'Nie udało się usunąć katalogu Root.',
      })
      return
    }
    sendRedactedJson(res, 200, { removed: true })
  })

  app.post('/api/mcp-protocol/roots/check', requireScope('traces:read'), async (req, res) => {
    const schema = z.object({
      path: z.string().min(1).max(500),
    })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, { error: parsed.error.issues.map((i) => i.message).join('; ') })
      return
    }
    const check = await mcpProtocol2026.checkPathAgainstRoots(parsed.data.path)
    sendRedactedJson(res, 200, { check })
  })

  app.post('/api/mcp-protocol/completions', requireScope('traces:read'), async (req, res) => {
    const schema = z.object({
      ref: z.object({
        type: z.enum(['ref/prompt', 'ref/resource']).default('ref/prompt'),
        name: z.string().max(120).optional(),
        uri: z.string().max(260).optional(),
      }),
      argument: z.object({
        name: z.string().min(1).max(80),
        value: z.string().max(160).default(''),
      }),
    })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, { error: parsed.error.issues.map((i) => i.message).join('; ') })
      return
    }
    const result = await mcpProtocol2026.completeArgument(parsed.data)
    sendRedactedJson(res, 200, result)
  })

  app.get('/api/mcp-protocol/sampling', requireScope('traces:read'), async (_req, res) => {
    const samplingRequests = await mcpProtocol2026.listSamplingRequests()
    sendRedactedJson(res, 200, { samplingRequests })
  })

  app.post('/api/mcp-protocol/sampling', requireScope('admin'), async (req, res) => {
    const schema = z.object({
      originTool: z.string().min(1).max(80).optional(),
      sessionId: z.string().max(80).optional(),
      systemPrompt: z.string().max(1200).optional(),
      includeContext: z.enum(['none', 'thisServer', 'allServers']).default('thisServer'),
      maxTokens: z.number().int().min(32).max(4096).default(512),
      autoExecute: z.boolean().default(false),
      modelPreferences: z
        .object({
          hints: z.array(z.object({ name: z.string().max(80).optional() })).max(5).optional(),
          costPriority: z.number().min(0).max(1).optional(),
          speedPriority: z.number().min(0).max(1).optional(),
          intelligencePriority: z.number().min(0).max(1).optional(),
        })
        .optional(),
      messages: z
        .array(
          z.object({
            role: z.enum(['user', 'assistant']).default('user'),
            content: z.object({
              type: z.literal('text').default('text'),
              text: z.string().min(1).max(4000),
            }),
          }),
        )
        .min(1)
        .max(12),
    })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, { error: parsed.error.issues.map((i) => i.message).join('; ') })
      return
    }
    try {
      const sampling = await mcpProtocol2026.createSamplingRequest(parsed.data)
      sendRedactedJson(res, 201, { sampling })
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.post('/api/mcp-protocol/sampling/:samplingId/decide', requireScope('admin'), async (req, res) => {
    const schema = z.object({
      decision: z.enum(['approve', 'reject']),
      rejectionReason: z.string().max(300).optional(),
    })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, { error: parsed.error.issues.map((i) => i.message).join('; ') })
      return
    }
    const updated = await mcpProtocol2026.decideSamplingRequest(
      req.params.samplingId,
      parsed.data.decision,
      parsed.data.rejectionReason,
    )
    if (!updated) {
      sendRedactedJson(res, 404, { error: 'Nie znaleziono żądania sampling/createMessage.' })
      return
    }
    sendRedactedJson(res, 200, { sampling: updated })
  })

  app.post('/api/mcp-protocol/wire-inspect', requireScope('admin'), async (req, res) => {
    const schema = z.object({
      method: z.enum([
        'server/discover',
        'tasks/list',
        'tasks/get',
        'tasks/result',
        'elicitation/list',
        'resources/subscribe',
        'roots/list',
        'completion/complete',
        'sampling/createMessage',
      ]),
      params: z.record(z.string(), z.unknown()).default({}),
    })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, { error: parsed.error.issues.map((i) => i.message).join('; ') })
      return
    }
    const started = Date.now()
    const origin = getRequestOrigin(req)
    const { method, params } = parsed.data
    const targetName =
      typeof params.taskId === 'string'
        ? params.taskId
        : typeof params.uri === 'string'
          ? params.uri
          : typeof params.profile === 'string'
            ? params.profile
            : typeof params.argument === 'object' && params.argument && typeof (params.argument as { name?: unknown }).name === 'string'
              ? (params.argument as { name: string }).name
              : '-'

    let statusCode = 200
    let rpcBody: Record<string, unknown>
    const extraHeaders: Record<string, string> = {}

    if (method === 'server/discover') {
      const { payload: result, etag, cacheControl } = await mcpProtocol2026.buildStatelessDiscoveryWithEtag(
        origin,
        typeof params.profile === 'string' ? params.profile : 'gateway',
      )
      extraHeaders.ETag = etag
      extraHeaders['Cache-Control'] = cacheControl
      rpcBody = { jsonrpc: '2.0', id: 'wire_1', result }
    } else if (method === 'tasks/list') {
      const tasks = await mcpProtocol2026.listTasks()
      rpcBody = { jsonrpc: '2.0', id: 'wire_1', result: { tasks } }
    } else if (method === 'tasks/get') {
      const task = typeof params.taskId === 'string' ? await mcpProtocol2026.getTask(params.taskId) : null
      if (!task) {
        statusCode = 404
        rpcBody = { jsonrpc: '2.0', id: 'wire_1', error: { code: -32004, message: 'Nie znaleziono zadania.' } }
      } else {
        rpcBody = { jsonrpc: '2.0', id: 'wire_1', result: { task } }
      }
    } else if (method === 'tasks/result') {
      const outcome =
        typeof params.taskId === 'string'
          ? await mcpProtocol2026.getTaskResult(params.taskId)
          : { ok: false as const, statusCode: 400, error: 'Wymagany parametr taskId.' }
      if (!outcome.ok) {
        statusCode = outcome.statusCode
        rpcBody = { jsonrpc: '2.0', id: 'wire_1', error: { code: -32002, message: outcome.error } }
      } else {
        rpcBody = { jsonrpc: '2.0', id: 'wire_1', result: outcome }
      }
    } else if (method === 'elicitation/list') {
      const elicitations = await mcpProtocol2026.listElicitations()
      rpcBody = { jsonrpc: '2.0', id: 'wire_1', result: { elicitations } }
    } else if (method === 'roots/list') {
      const roots = await mcpProtocol2026.listRoots()
      rpcBody = {
        jsonrpc: '2.0',
        id: 'wire_1',
        result: { roots: roots.map((r) => ({ uri: r.uri, name: r.name, readOnly: r.readOnly })) },
      }
    } else if (method === 'completion/complete') {
      const rawRef = (params.ref && typeof params.ref === 'object' ? params.ref : {}) as {
        type?: unknown
        name?: unknown
        uri?: unknown
      }
      const rawArg = (params.argument && typeof params.argument === 'object' ? params.argument : {}) as {
        name?: unknown
        value?: unknown
      }
      const resComp = await mcpProtocol2026.completeArgument({
        ref: {
          type: rawRef.type === 'ref/resource' ? 'ref/resource' : 'ref/prompt',
          name: typeof rawRef.name === 'string' ? rawRef.name : undefined,
          uri: typeof rawRef.uri === 'string' ? rawRef.uri : undefined,
        },
        argument: {
          name: typeof rawArg.name === 'string' ? rawArg.name : 'workflow',
          value: typeof rawArg.value === 'string' ? rawArg.value : '',
        },
      })
      rpcBody = { jsonrpc: '2.0', id: 'wire_1', result: resComp }
    } else if (method === 'sampling/createMessage') {
      const promptText =
        typeof params.prompt === 'string' && params.prompt.trim()
          ? params.prompt.trim()
          : 'Zaproponuj plan minimalnego testu integracyjnego dla serwera MCP.'
      const sampling = await mcpProtocol2026.createSamplingRequest({
        originTool: 'wire_inspector',
        messages: [{ role: 'user', content: { type: 'text', text: promptText } }],
        maxTokens: typeof params.maxTokens === 'number' ? params.maxTokens : 256,
        autoExecute: Boolean(params.autoExecute),
      })
      rpcBody = { jsonrpc: '2.0', id: 'wire_1', result: { sampling } }
    } else {
      const uri = typeof params.uri === 'string' && params.uri.trim() ? params.uri.trim() : 'agentenv://fleet/health'
      const sub = await mcpProtocol2026.subscribeResource({ uri, subscriberLabel: 'Wire Console' })
      rpcBody = { jsonrpc: '2.0', id: 'wire_1', result: { subscribed: true, subscription: sub } }
    }

    const durationMs = Math.max(1, Date.now() - started)
    mcpProtocol2026.recordHeaderRoutingMetric({
      method,
      toolOrTarget: targetName,
      protocolVersion: MCP_PROTOCOL_2026_VERSION,
      durationMs,
    })

    sendRedactedJson(res, 200, {
      httpStatus: statusCode,
      durationMs,
      headers: {
        'MCP-Protocol-Version': MCP_PROTOCOL_2026_VERSION,
        'Mcp-Method': method,
        'Mcp-Name': targetName,
        'Content-Type': 'application/json',
        ...extraHeaders,
      },
      jsonRpcResponse: rpcBody,
    })
  })

  // =========================================================================
  // AGENT COMMAND & SWARM HUB (Agents, Scoped Tokens, Costs, Commands, Swarms)
  // =========================================================================

  app.get('/api/agent-hub/overview', requireScope('traces:read'), async (req, res) => {
    const [overview, inf] = await Promise.all([
      agentFleetRegistry.getFleetOverview(),
      stores.inference.list(),
    ])
    sendRedactedJson(res, 200, {
      ...overview,
      availableProfiles: MCP_CLIENT_PROFILES.map((p) => ({ id: p.id, name: p.name, groups: p.groups })),
      availableGroups: TOOL_GROUPS.map((g) => ({ group: g.group, title: `${g.group} (${g.tools.length})` })),
      availableProviders: inf.providers.map((p) => ({
        id: p.id,
        name: p.name,
        enabled: p.enabled,
        configured: p.configured,
        defaultModel: p.defaultModel,
        models: p.models,
      })),
      mcpHttpBaseUrl: `${getRequestOrigin(req).replace(/\/+$/, '')}/mcp`,
    })
  })

  app.post('/api/agent-hub/agents', requireScope('admin'), async (req, res) => {
    const schema = z.object({
      name: z.string().min(2).max(64),
      role: z.string().min(2).max(100),
      specialization: z.string().max(240).optional(),
      systemPrompt: z.string().max(2000).optional(),
      mcpProfile: z.enum(MCP_PROFILE_IDS).optional(),
      allowedGroups: z.array(z.string().min(1).max(40)).max(20).optional(),
      providerId: z.string().max(80).nullable().optional(),
      model: z.string().max(100).optional(),
      monthlyBudgetUsd: z.number().min(1).max(10_000).optional(),
      tags: z.array(z.string().min(1).max(32)).max(8).optional(),
    })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, { error: parsed.error.issues.map((i) => i.message).join('; ') })
      return
    }
    try {
      const agent = await agentFleetRegistry.createAgent(parsed.data)
      sendRedactedJson(res, 201, { agent })
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.patch('/api/agent-hub/agents/:agentId', requireScope('admin'), async (req, res) => {
    const schema = z.object({
      name: z.string().min(2).max(64).optional(),
      role: z.string().min(2).max(100).optional(),
      specialization: z.string().max(240).optional(),
      systemPrompt: z.string().max(2000).optional(),
      mcpProfile: z.enum(MCP_PROFILE_IDS).optional(),
      allowedGroups: z.array(z.string().min(1).max(40)).max(20).optional(),
      providerId: z.string().max(80).nullable().optional(),
      model: z.string().max(100).optional(),
      monthlyBudgetUsd: z.number().min(1).max(10_000).optional(),
      status: z.enum(['idle', 'running', 'swarm', 'paused', 'error']).optional(),
      tags: z.array(z.string().min(1).max(32)).max(8).optional(),
    })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, { error: parsed.error.issues.map((i) => i.message).join('; ') })
      return
    }
    const updated = await agentFleetRegistry.updateAgent(req.params.agentId, parsed.data)
    if (!updated) {
      sendRedactedJson(res, 404, { error: 'Nie znaleziono wskazanego agenta.' })
      return
    }
    sendRedactedJson(res, 200, { agent: updated })
  })

  app.delete('/api/agent-hub/agents/:agentId', requireScope('admin'), async (req, res) => {
    const result = await agentFleetRegistry.deleteAgent(req.params.agentId)
    if (!result.deleted) {
      sendRedactedJson(res, 404, { error: 'Nie znaleziono wskazanego agenta.' })
      return
    }
    sendRedactedJson(res, 200, result)
  })

  app.post('/api/agent-hub/agents/:agentId/clone', requireScope('admin'), async (req, res) => {
    try {
      const cloned = await agentFleetRegistry.cloneAgent(req.params.agentId)
      if (!cloned) {
        sendRedactedJson(res, 404, { error: 'Nie znaleziono wskazanego agenta do sklonowania.' })
        return
      }
      sendRedactedJson(res, 201, { agent: cloned })
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.post('/api/agent-hub/agents/:agentId/tokens', requireScope('admin'), async (req, res) => {
    const schema = z.object({
      label: z.string().min(1).max(80).optional(),
      scopes: z.array(z.enum(SCOPES)).optional(),
      mcpProfile: z.enum(MCP_PROFILE_IDS).nullable().optional(),
      mcpAllowedGroups: z.array(z.string().min(1).max(40)).max(20).nullable().optional(),
      expiresInDays: z.number().int().min(1).max(3650).nullable().optional(),
      maxDailyCalls: z.number().int().min(1).max(1_000_000).nullable().optional(),
      maxMonthlyCostUsd: z.number().positive().max(100_000).nullable().optional(),
    })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, { error: parsed.error.issues.map((i) => i.message).join('; ') })
      return
    }
    try {
      const issued = await agentFleetRegistry.issueTokenForAgent(req.params.agentId, {
        ...parsed.data,
        origin: getRequestOrigin(req),
      })
      // Plaintext token returned ONCE directly without redaction and with Cache-Control: no-store
      res.status(201).setHeader('Cache-Control', 'no-store').json({
        record: issued.record,
        token: issued.token,
        mcpEndpointUrl: issued.mcpEndpointUrl,
      })
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.patch('/api/agent-hub/agents/:agentId/tokens/:tokenId/quota', requireScope('admin'), async (req, res) => {
    const schema = z.object({
      maxDailyCalls: z.number().int().min(1).max(1_000_000).nullable().optional(),
      maxMonthlyCostUsd: z.number().positive().max(100_000).nullable().optional(),
    })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, { error: parsed.error.issues.map((i) => i.message).join('; ') })
      return
    }
    const updated = await agentFleetRegistry.updateTokenQuotaForAgent(
      req.params.agentId,
      req.params.tokenId,
      parsed.data,
    )
    if (!updated) {
      sendRedactedJson(res, 404, { error: 'Nie znaleziono wskazanego tokenu dla agenta.' })
      return
    }
    sendRedactedJson(res, 200, { record: updated })
  })

  app.post('/api/agent-hub/agents/:agentId/tokens/:tokenId/rotate', requireScope('admin'), async (req, res) => {
    try {
      const rotated = await agentFleetRegistry.rotateTokenForAgent(
        req.params.agentId,
        req.params.tokenId,
        getRequestOrigin(req),
      )
      if (!rotated) {
        sendRedactedJson(res, 404, { error: 'Nie znaleziono wskazanego tokenu dla agenta.' })
        return
      }
      res.status(201).setHeader('Cache-Control', 'no-store').json({
        record: rotated.record,
        token: rotated.token,
        mcpEndpointUrl: rotated.mcpEndpointUrl,
        revokedTokenId: rotated.revokedTokenId,
      })
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.delete('/api/agent-hub/agents/:agentId/tokens/:tokenId', requireScope('admin'), async (req, res) => {
    const result = await agentFleetRegistry.revokeTokenForAgent(req.params.agentId, req.params.tokenId)
    sendRedactedJson(res, result.revoked ? 200 : 404, result)
  })

  app.post('/api/agent-hub/agents/:agentId/command', requireScope('admin'), async (req, res) => {
    const schema = z.object({
      command: z.string().min(3).max(4000),
      mode: z.enum(['auto', 'mcp_pipeline', 'ai_run']).default('auto'),
    })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, { error: parsed.error.issues.map((i) => i.message).join('; ') })
      return
    }
    try {
      const commandRecord = await agentFleetRegistry.dispatchCommand(req.params.agentId, parsed.data)
      sendRedactedJson(res, 200, { command: commandRecord })
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.post('/api/agent-hub/broadcast', requireScope('admin'), async (req, res) => {
    const schema = z.object({
      agentIds: z.array(z.string().min(2).max(80)).max(12).optional(),
      command: z.string().min(3).max(4000),
      mode: z.enum(['auto', 'mcp_pipeline', 'ai_run']).default('auto'),
    })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, { error: parsed.error.issues.map((i) => i.message).join('; ') })
      return
    }
    try {
      const broadcast = await agentFleetRegistry.broadcastCommand(parsed.data)
      sendRedactedJson(res, 200, broadcast)
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.post('/api/agent-hub/swarms', requireScope('admin'), async (req, res) => {
    const schema = z.object({
      name: z.string().min(2).max(80),
      objective: z.string().min(4).max(600),
      topology: z.enum(['supervisor-workers', 'roundtable-consensus', 'pipeline-handoff', 'parallel-specialists']),
      memberAgentIds: z.array(z.string().min(2).max(80)).min(2).max(12),
      coordinatorAgentId: z.string().max(80).optional(),
      sharedBudgetUsd: z.number().min(1).max(20_000).optional(),
    })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, { error: parsed.error.issues.map((i) => i.message).join('; ') })
      return
    }
    try {
      const swarm = await agentFleetRegistry.createSwarm(parsed.data)
      sendRedactedJson(res, 201, { swarm })
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.patch('/api/agent-hub/swarms/:swarmId', requireScope('admin'), async (req, res) => {
    const schema = z.object({
      name: z.string().min(2).max(80).optional(),
      objective: z.string().min(4).max(600).optional(),
      topology: z.enum(['supervisor-workers', 'roundtable-consensus', 'pipeline-handoff', 'parallel-specialists']).optional(),
      memberAgentIds: z.array(z.string().min(2).max(80)).min(2).max(12).optional(),
      coordinatorAgentId: z.string().max(80).optional(),
      sharedBudgetUsd: z.number().min(1).max(20_000).optional(),
      resetCircuitBreaker: z.boolean().optional(),
    })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, { error: parsed.error.issues.map((i) => i.message).join('; ') })
      return
    }
    try {
      const updated = await agentFleetRegistry.updateSwarm(req.params.swarmId, parsed.data)
      if (!updated) {
        sendRedactedJson(res, 404, { error: 'Nie znaleziono wskazanego roju.' })
        return
      }
      sendRedactedJson(res, 200, { swarm: updated })
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.delete('/api/agent-hub/swarms/:swarmId', requireScope('admin'), async (req, res) => {
    const deleted = await agentFleetRegistry.deleteSwarm(req.params.swarmId)
    sendRedactedJson(res, deleted ? 200 : 404, { deleted })
  })

  app.post('/api/agent-hub/swarms/:swarmId/launch', requireScope('admin'), async (req, res) => {
    const schema = z.object({
      missionPrompt: z.string().min(4).max(3000),
      maxMissionBudgetUsd: z.number().positive().max(10_000).nullable().optional(),
    })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, { error: parsed.error.issues.map((i) => i.message).join('; ') })
      return
    }
    try {
      const swarm = await agentFleetRegistry.launchSwarmMission(req.params.swarmId, parsed.data)
      sendRedactedJson(res, 200, { swarm })
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.post('/api/agent-hub/swarms/:swarmId/directive', requireScope('admin'), async (req, res) => {
    const schema = z.object({
      directive: z.string().min(2).max(1200),
    })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, { error: parsed.error.issues.map((i) => i.message).join('; ') })
      return
    }
    try {
      const swarm = await agentFleetRegistry.addSwarmDirective(req.params.swarmId, parsed.data.directive)
      sendRedactedJson(res, 200, { swarm })
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  // =========================================================================
  // REAL-TIME GLOBAL SEARCH (Agents, Swarms, MCP Resources, Tools, Servers, Prompts)
  // =========================================================================

  const GLOBAL_SEARCH_CATEGORIES = [
    'all',
    'agents',
    'swarms',
    'mcp_resources',
    'mcp_tools',
    'mcp_servers',
    'mcp_prompts',
  ] as const

  type ServerGlobalSearchCategory = (typeof GLOBAL_SEARCH_CATEGORIES)[number]
  type ServerGlobalSearchEntityCategory = Exclude<ServerGlobalSearchCategory, 'all'>

  interface ServerGlobalSearchCandidate {
    id: string
    category: ServerGlobalSearchEntityCategory
    title: string
    subtitle: string
    identifier: string
    description: string
    statusLabel: string
    statusTone: 'nominal' | 'active' | 'warning' | 'error' | 'neutral'
    tags: string[]
    metricText: string | null
    targetSection: string
    targetEntityId: string
    resourceUri: string | null
    basePriority: number
  }

  function scoreGlobalSearchCandidate(
    item: ServerGlobalSearchCandidate,
    normalizedQuery: string,
    queryTokens: string[],
  ): number {
    if (!normalizedQuery) {
      return item.basePriority
    }

    const titleLower = item.title.toLowerCase()
    const idLower = item.identifier.toLowerCase()
    const subtitleLower = item.subtitle.toLowerCase()
    const descLower = item.description.toLowerCase()
    const tagsLower = item.tags.map((t) => t.toLowerCase())
    const categoryLower = item.category.toLowerCase()
    const statusLower = item.statusLabel.toLowerCase()

    for (const token of queryTokens) {
      const matchedToken =
        titleLower.includes(token) ||
        idLower.includes(token) ||
        subtitleLower.includes(token) ||
        descLower.includes(token) ||
        categoryLower.includes(token) ||
        statusLower.includes(token) ||
        tagsLower.some((tag) => tag.includes(token))
      if (!matchedToken) {
        return -1
      }
    }

    let score = item.basePriority * 0.1
    if (titleLower === normalizedQuery || idLower === normalizedQuery) {
      score += 1000
    } else if (titleLower.startsWith(normalizedQuery) || idLower.startsWith(normalizedQuery)) {
      score += 520
    } else if (titleLower.includes(normalizedQuery)) {
      score += 310
    } else if (idLower.includes(normalizedQuery)) {
      score += 280
    }

    if (tagsLower.some((tag) => tag === normalizedQuery)) {
      score += 240
    } else if (tagsLower.some((tag) => tag.includes(normalizedQuery))) {
      score += 140
    }

    if (subtitleLower.includes(normalizedQuery)) {
      score += 130
    }
    if (descLower.includes(normalizedQuery)) {
      score += 75
    }

    for (const token of queryTokens) {
      if (titleLower.startsWith(token) || idLower.startsWith(token)) {
        score += 65
      } else if (titleLower.includes(token) || idLower.includes(token)) {
        score += 35
      }
      if (tagsLower.some((tag) => tag.startsWith(token))) {
        score += 25
      }
    }

    return Math.round(score * 10) / 10
  }

  app.get('/api/global-search', requireScope('traces:read'), async (req, res) => {
    const startedAt = Date.now()
    const querySchema = z.object({
      q: z
        .preprocess((val) => (typeof val === 'string' ? val : ''), z.string().max(160))
        .optional()
        .default(''),
      category: z
        .preprocess(
          (val) => (typeof val === 'string' && val.trim().length > 0 ? val.trim() : 'all'),
          z.enum(GLOBAL_SEARCH_CATEGORIES),
        )
        .optional()
        .default('all'),
      limit: z
        .preprocess((val) => {
          if (typeof val === 'string' && val.trim().length > 0) {
            const parsedNum = Number.parseInt(val, 10)
            return Number.isFinite(parsedNum) ? parsedNum : 36
          }
          return 36
        }, z.number().int().min(1).max(100))
        .optional()
        .default(36),
    })

    const parsed = querySchema.safeParse(req.query ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, {
        error: parsed.error.issues[0]?.message ?? 'Nieprawidłowe parametry wyszukiwania globalnego.',
      })
      return
    }

    res.setHeader('Cache-Control', 'no-store')

    try {
      const rawQuery = parsed.data.q.trim()
      const normalizedQuery = rawQuery.toLowerCase()
      const queryTokens = normalizedQuery.length > 0 ? normalizedQuery.split(/\s+/).filter(Boolean) : []
      const activeCategory = parsed.data.category
      const resultLimit = parsed.data.limit

      const toolGroupByName = new Map<string, string>()
      for (const grp of TOOL_GROUPS) {
        for (const toolName of grp.tools) {
          toolGroupByName.set(toolName, grp.group)
        }
      }

      const [agentFleet, mcpSnapshot, fleetOverview, protocolRoots, coordinationOverview] = await Promise.all([
        agentFleetRegistry.getFleetOverview(),
        withInMemoryMcpClient(async (client) => {
          const [toolsRes, resourcesRes, templatesRes, promptsRes] = await Promise.all([
            client.listTools(),
            client.listResources().catch(() => ({ resources: [] })),
            client.listResourceTemplates().catch(() => ({ resourceTemplates: [] })),
            client.listPrompts().catch(() => ({ prompts: [] })),
          ])
          return {
            tools: toolsRes.tools ?? [],
            resources: resourcesRes.resources ?? [],
            resourceTemplates: templatesRes.resourceTemplates ?? [],
            prompts: promptsRes.prompts ?? [],
          }
        }),
        stores.coordinationHub
          .getMcpFleetOverviewReport(
            {
              traces: stores.traces,
              bridge: stores.bridge,
              runs: stores.runs,
            },
            {
              externalSessions: [...externalMcpSessions.values()],
            },
          )
          .catch(() => null),
        mcpProtocol2026.listRoots().catch(() => []),
        stores.coordinationHub
          .buildOverview({
            skills: stores.skills,
            memory: stores.memory,
            orchestrator: stores.orchestrator,
            policies: stores.policies,
            tasks: stores.tasks,
          })
          .catch(() => null),
      ])

      const candidates: ServerGlobalSearchCandidate[] = []
      const seenAgentIds = new Set<string>()

      // 1. Managed Agents from Agent Command Hub
      for (const agent of agentFleet.agents) {
        seenAgentIds.add(agent.id.toLowerCase())
        seenAgentIds.add(agent.slug.toLowerCase())
        const isBusyOrRunning = agent.status === 'running' || agent.status === 'swarm' || agent.presence.status === 'busy'
        const isOnline = isBusyOrRunning || agent.presence.status === 'online'
        const statusLabel =
          agent.status === 'running'
            ? 'Pracuje'
            : agent.status === 'swarm'
              ? 'W roju'
              : agent.status === 'paused'
                ? 'Wstrzymany'
                : agent.status === 'error'
                  ? 'Błąd'
                  : isOnline
                    ? 'Online'
                    : 'Gotowy'
        const statusTone: ServerGlobalSearchCandidate['statusTone'] =
          agent.status === 'error'
            ? 'error'
            : agent.status === 'paused'
              ? 'warning'
              : isBusyOrRunning
                ? 'active'
                : 'nominal'

        candidates.push({
          id: `agent:${agent.id}`,
          category: 'agents',
          title: agent.name,
          subtitle: `${agent.role} · profil ${agent.mcpProfile} · ${agent.model}`,
          identifier: agent.id,
          description: agent.currentAction || agent.specialization || agent.role,
          statusLabel,
          statusTone,
          tags: [agent.mcpProfile, agent.model, ...agent.allowedGroups.slice(0, 4), ...agent.tags],
          metricText: `${agent.stats.totalCommands} poleceń · $${agent.stats.totalCostUsd.toFixed(4)}`,
          targetSection: 'agent-command-hub',
          targetEntityId: `agent:${agent.id}`,
          resourceUri: null,
          basePriority: isBusyOrRunning ? 98 : isOnline ? 92 : 84,
        })
      }

      // Additional Coordination Presence Agents (if not already in AgentFleetRegistry)
      if (coordinationOverview && Array.isArray(coordinationOverview.agentPresence)) {
        for (const node of coordinationOverview.agentPresence) {
          const nodeKey = String(node.agentId ?? '').toLowerCase()
          if (!nodeKey || seenAgentIds.has(nodeKey)) continue
          seenAgentIds.add(nodeKey)
          const statusLabel =
            node.status === 'busy'
              ? 'Zajęty'
              : node.status === 'awaiting_handoff'
                ? 'Oczekuje na handoff'
                : node.status === 'idle'
                  ? 'Bezczynny'
                  : 'Offline'
          const statusTone: ServerGlobalSearchCandidate['statusTone'] =
            node.status === 'busy'
              ? 'active'
              : node.status === 'awaiting_handoff'
                ? 'warning'
                : node.status === 'idle'
                  ? 'nominal'
                  : 'neutral'
          candidates.push({
            id: `coord-agent:${node.agentId}`,
            category: 'agents',
            title: node.agentName || node.agentId,
            subtitle: `${node.role} · węzeł koordynacji`,
            identifier: node.agentId,
            description:
              node.currentTaskSummary ||
              `Grupy narzędzi: ${(node.mountedToolGroups ?? []).join(', ') || node.activeBundleSlug}`,
            statusLabel,
            statusTone,
            tags: [
              ...(node.mountedToolGroups ?? []).slice(0, 4),
              ...(node.mountedSkillSlugs ?? []).slice(0, 3),
              node.role,
            ],
            metricText: `${node.completedTasksCount} ukończonych zadań`,
            targetSection: 'collaboration',
            targetEntityId: node.agentId,
            resourceUri: null,
            basePriority: 74,
          })
        }
      }

      // 2. Agent Swarms
      for (const swarm of agentFleet.swarms) {
        const statusTone: ServerGlobalSearchCandidate['statusTone'] =
          swarm.status === 'running'
            ? 'active'
            : swarm.status === 'halted_budget'
              ? 'error'
              : swarm.status === 'paused'
                ? 'warning'
                : 'nominal'
        const statusLabel =
          swarm.status === 'running'
            ? 'W trakcie misji'
            : swarm.status === 'completed'
              ? 'Ukończony'
              : swarm.status === 'halted_budget'
                ? 'Limit budżetu'
                : swarm.status === 'paused'
                  ? 'Wstrzymany'
                  : 'Gotowy'
        candidates.push({
          id: `swarm:${swarm.swarmId}`,
          category: 'swarms',
          title: swarm.name,
          subtitle: `Rój (${swarm.topology}) · ${swarm.memberAgentIds.length} agentów`,
          identifier: swarm.swarmId,
          description: swarm.objective,
          statusLabel,
          statusTone,
          tags: [swarm.topology, ...swarm.memberAgentIds],
          metricText: `${swarm.totalRuns} rund · $${swarm.totalCostUsd.toFixed(4)}`,
          targetSection: 'agent-command-hub',
          targetEntityId: `swarm:${swarm.swarmId}`,
          resourceUri: null,
          basePriority: swarm.status === 'running' ? 94 : 82,
        })
      }

      // 3. MCP Fleet Servers
      if (fleetOverview && Array.isArray(fleetOverview.servers)) {
        for (const srv of fleetOverview.servers) {
          const statusTone: ServerGlobalSearchCandidate['statusTone'] =
            srv.healthStatus === 'healthy'
              ? 'nominal'
              : srv.healthStatus === 'degraded'
                ? 'warning'
                : srv.healthStatus === 'offline'
                  ? 'error'
                  : 'neutral'
          const statusLabel =
            srv.healthStatus === 'healthy'
              ? 'Zdrowy'
              : srv.healthStatus === 'degraded'
                ? 'Obniżona wydajność'
                : srv.healthStatus === 'offline'
                  ? 'Offline'
                  : 'Nieznany'
          candidates.push({
            id: `mcp-server:${srv.serverId}`,
            category: 'mcp_servers',
            title: srv.serverName,
            subtitle: `Serwer MCP (${srv.transport}) · ${srv.registeredToolsCount} narzędzi`,
            identifier: srv.serverId,
            description: srv.endpointOrCommand,
            statusLabel,
            statusTone,
            tags: [srv.transport, srv.serverKind, srv.pinStatus],
            metricText: `${srv.successRatePct.toFixed(1)}% OK · śr. ${Math.round(srv.avgLatencyMs)} ms`,
            targetSection: 'mcp-fleet',
            targetEntityId: srv.serverId,
            resourceUri: null,
            basePriority: srv.healthStatus === 'healthy' ? 90 : 86,
          })
        }
      }

      // 4. MCP Resources, Resource Templates & Protocol Roots
      for (const resource of mcpSnapshot.resources) {
        const uri = String(resource.uri ?? '')
        const canPreviewInline = uri.startsWith('agentenv://') && !uri.includes('{')
        candidates.push({
          id: `mcp-resource:${uri}`,
          category: 'mcp_resources',
          title: resource.name || uri,
          subtitle: `Zasób MCP · ${resource.mimeType ?? 'text/plain'}`,
          identifier: uri,
          description: resource.description ?? `Bezpośredni zasób danych MCP pod adresem ${uri}`,
          statusLabel: 'Zasób na żywo',
          statusTone: 'nominal',
          tags: ['resource', resource.mimeType ?? 'text/plain', uri.split('://')[0] ?? 'agentenv'],
          metricText: resource.mimeType ?? 'application/json',
          targetSection: 'mcp-catalog',
          targetEntityId: `resource:${uri}`,
          resourceUri: canPreviewInline ? uri : null,
          basePriority: 89,
        })
      }

      for (const tmpl of mcpSnapshot.resourceTemplates) {
        const uriTemplate = String(tmpl.uriTemplate ?? '')
        candidates.push({
          id: `mcp-template:${uriTemplate}`,
          category: 'mcp_resources',
          title: tmpl.name || uriTemplate,
          subtitle: `Szablon URI MCP · ${tmpl.mimeType ?? 'application/json'}`,
          identifier: uriTemplate,
          description: tmpl.description ?? `Parametryzowany szablon zasobu MCP ${uriTemplate}`,
          statusLabel: 'Szablon URI',
          statusTone: 'neutral',
          tags: ['template', tmpl.mimeType ?? 'application/json'],
          metricText: 'Szablon RFC 6570',
          targetSection: 'mcp-catalog',
          targetEntityId: `template:${uriTemplate}`,
          resourceUri: null,
          basePriority: 78,
        })
      }

      for (const root of protocolRoots) {
        candidates.push({
          id: `mcp-root:${root.uri}`,
          category: 'mcp_resources',
          title: root.name || root.uri,
          subtitle: 'Katalog główny MCP (Root Boundary)',
          identifier: root.uri,
          description: `Zadeklarowana granica przestrzeni roboczej MCP (${root.uri})`,
          statusLabel: 'Root MCP',
          statusTone: 'nominal',
          tags: ['root', 'workspace', 'mcp-2026'],
          metricText: 'Granica URI',
          targetSection: 'mcp-protocol-lab',
          targetEntityId: 'roots',
          resourceUri: null,
          basePriority: 76,
        })
      }

      // 5. MCP Tools
      const fleetToolStatsMap = new Map(
        (fleetOverview?.toolMetrics ?? []).map((item) => [item.toolName, item]),
      )
      for (const tool of mcpSnapshot.tools) {
        const group = toolGroupByName.get(tool.name) ?? (tool.name.startsWith('bridge_') ? 'bridge' : 'core')
        const telemetry = fleetToolStatsMap.get(tool.name)
        const isBridged = tool.name.startsWith('bridge_')
        candidates.push({
          id: `mcp-tool:${tool.name}`,
          category: 'mcp_tools',
          title: tool.name,
          subtitle: `Narzędzie MCP · grupa ${group}${isBridged ? ' · mostek' : ''}`,
          identifier: tool.name,
          description: tool.description ?? `Narzędzie protokołu MCP z grupy ${group}`,
          statusLabel: isBridged ? 'Mostek MCP' : `Grupa ${group}`,
          statusTone: telemetry && telemetry.errorCount > 0 ? 'warning' : 'neutral',
          tags: [group, isBridged ? 'bridge' : 'native', 'tool'],
          metricText:
            telemetry && telemetry.totalCalls > 0
              ? `${telemetry.totalCalls} wyw. · ${Math.round(telemetry.avgLatencyMs)} ms`
              : `grupa ${group}`,
          targetSection: 'mcp-catalog',
          targetEntityId: `tool:${tool.name}`,
          resourceUri: null,
          basePriority: telemetry && telemetry.totalCalls > 0 ? 85 : 70,
        })
      }

      // 6. MCP Prompts
      for (const prompt of mcpSnapshot.prompts) {
        const argNames = (prompt.arguments ?? []).map((a) => a.name)
        candidates.push({
          id: `mcp-prompt:${prompt.name}`,
          category: 'mcp_prompts',
          title: prompt.name,
          subtitle: `Prompt MCP · ${argNames.length} arg.`,
          identifier: prompt.name,
          description: prompt.description ?? `Szablon promptu MCP (${prompt.name})`,
          statusLabel: 'Prompt MCP',
          statusTone: 'neutral',
          tags: ['prompt', ...argNames],
          metricText: argNames.length > 0 ? `arg: ${argNames.slice(0, 3).join(', ')}` : 'bez argumentów',
          targetSection: 'mcp-catalog',
          targetEntityId: `prompt:${prompt.name}`,
          resourceUri: null,
          basePriority: 75,
        })
      }

      const counts = {
        all: 0,
        agents: 0,
        swarms: 0,
        mcp_resources: 0,
        mcp_tools: 0,
        mcp_servers: 0,
        mcp_prompts: 0,
      }

      const scoredMatches: Array<ServerGlobalSearchCandidate & { score: number }> = []
      for (const candidate of candidates) {
        const score = scoreGlobalSearchCandidate(candidate, normalizedQuery, queryTokens)
        if (score < 0) continue
        counts.all += 1
        counts[candidate.category] += 1
        if (activeCategory === 'all' || candidate.category === activeCategory) {
          scoredMatches.push({ ...candidate, score })
        }
      }

      scoredMatches.sort((a, b) => {
        if (b.score !== a.score) return b.score - a.score
        return a.title.localeCompare(b.title, 'pl')
      })

      // When query is empty and category is 'all', ensure balanced representation across categories
      let selectedItems: Array<ServerGlobalSearchCandidate & { score: number }>
      if (!normalizedQuery && activeCategory === 'all') {
        const perCategoryCap = Math.max(4, Math.ceil(resultLimit / 5))
        const bucketCounts: Record<ServerGlobalSearchEntityCategory, number> = {
          agents: 0,
          swarms: 0,
          mcp_resources: 0,
          mcp_tools: 0,
          mcp_servers: 0,
          mcp_prompts: 0,
        }
        const balanced: Array<ServerGlobalSearchCandidate & { score: number }> = []
        const overflow: Array<ServerGlobalSearchCandidate & { score: number }> = []
        for (const item of scoredMatches) {
          if (bucketCounts[item.category] < perCategoryCap) {
            bucketCounts[item.category] += 1
            balanced.push(item)
          } else {
            overflow.push(item)
          }
        }
        selectedItems = [...balanced, ...overflow].slice(0, resultLimit)
      } else {
        selectedItems = scoredMatches.slice(0, resultLimit)
      }

      sendRedactedJson(res, 200, {
        query: rawQuery,
        category: activeCategory,
        generatedAt: new Date().toISOString(),
        latencyMs: Math.max(1, Date.now() - startedAt),
        totalCatalogSize: candidates.length,
        counts,
        items: selectedItems.map(({ basePriority: _bp, ...rest }) => rest),
      })
    } catch (error) {
      sendRedactedJson(res, 500, { error: describeError(error) })
    }
  })

  app.all('/api/*', (_req, res) => {
    res.status(404).json({ error: 'Nieznany endpoint API.' })
  })

  const stopBackground = async () => {
    if (schedulerTimer) clearInterval(schedulerTimer)
    if (complianceAuditorTimer) clearInterval(complianceAuditorTimer)
    if (agentBehaviorAuditTimer) clearInterval(agentBehaviorAuditTimer)
    dojoSchedulerService.stop()
    mcpProtocol2026.dispose()
    await Promise.all([
      runner.stopAll(),
      batchRunner.stopAll(),
      stores.browserSessions.closeAll(),
      stores.processes.stopAll(),
    ])
    await stores.traces.waitForPending()
  }

  return {
    app,
    stores,
    runner,
    batchRunner,
    trainingSessions,
    latencyMonitor,
    dojoReplayStore,
    memoryFusionStore,
    tracePromptOptimizer,
    resourceGovernor,
    dojoSchedulerService,
    mcpProtocol2026,
    hub,
    stopBackground,
  }
}

async function startServer() {
  const { app } = await createMcpAioApp()
  const port = Number.parseInt(process.env.PORT ?? '3000', 10) || 3000
  const httpServer = createHttpServer(app)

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
    const distPath = resolve(__dirname, 'dist')
    if (existsSync(distPath)) {
      app.use(express.static(distPath))
      app.get('*', (_req, res) => {
        res.sendFile(join(distPath, 'index.html'))
      })
    }
  }

  httpServer.listen(port, '0.0.0.0', () => {
    process.stdout.write(`MCP-AIO server listening on http://0.0.0.0:${port} (MCP HTTP: /mcp)\n`)
  })
}

const isDirectExecution =
  process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)

if (isDirectExecution) {
  startServer().catch((err) => {
    process.stderr.write(`Failed to start MCP-AIO server: ${describeError(err)}\n`)
    process.exit(1)
  })
}
