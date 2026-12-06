import 'dotenv/config'
import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto'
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
import { type Config } from './agent-env-mcp-server/src/config.js'
import { checkToolchain } from './agent-env-mcp-server/src/env/toolchain.js'
import { renderHostConfig } from './agent-env-mcp-server/src/hostconfig.js'
import { engineInfo } from './agent-env-mcp-server/src/lib/docker.js'
import { ensureDir, PathError, readTextFile, resolveInside, walk, writeFileAtomic } from './agent-env-mcp-server/src/lib/fsx.js'
import { withLock } from './agent-env-mcp-server/src/lib/lock.js'
import { redactMessage, redactText } from './agent-env-mcp-server/src/lib/redact.js'
import { describeError } from './agent-env-mcp-server/src/lib/result.js'
import { buildMcpServerInstance, createUnifiedStores, type UnifiedStores } from './agent-env-mcp-server/src/runtime.js'
import { loadCatalog } from './agent-env-mcp-server/src/sources/catalog.js'
import { entryFor, importSkillEntry } from './agent-env-mcp-server/src/sources/import.js'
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
    res.status(status).setHeader('Content-Type', 'application/json; charset=utf-8').setHeader('Cache-Control', 'no-store').send(serialized)
  }

  const app = express()
  app.use(express.json({ limit: '1mb' }))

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

  // --- Remote MCP Streamable HTTP Endpoint (/mcp) ---
  app.all('/mcp', async (req, res) => {
    try {
      const caller = await extractCaller(req)
      if (!caller) {
        res.status(401).json({
          jsonrpc: '2.0',
          error: { code: -32001, message: 'Unauthorized: Provide Authorization: Bearer <aenv_token>' },
          id: null,
        })
        return
      }

      if (!hasScope(caller, 'mcp:call')) {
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
    const [traces, approvals, allSnapshots] = await Promise.all([
      stores.traces.read({ sessionId: run.sessionId, limit: 200 }),
      stores.policies.listApprovals({ sessionId: run.sessionId }),
      stores.snapshots.list(80),
    ])
    const snapshots = allSnapshots.filter((s) => s.runId === run.id || s.sessionId === run.sessionId)
    sendRedactedJson(res, 200, { run, traces, approvals, snapshots })
  })

  app.post('/api/runs', requireScope('admin'), async (req, res) => {
    const schema = z.object({
      idempotencyKey: z.string().max(120).optional(),
      title: z.string().min(2).max(160),
      prompt: z.string().min(4).max(12_000),
      skillSlug: z.string().max(120).nullable().optional(),
      skillVersion: z.string().max(20).nullable().optional(),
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
    })
    const parsed = schema.safeParse(req.body)
    if (!parsed.success) {
      sendRedactedJson(res, 400, { error: parsed.error.issues[0]?.message ?? 'Nieprawidłowa konfiguracja Resource Governor.' })
      return
    }
    try {
      await stores.resourceGovernor.updateConfig(parsed.data)
      const telemetry = await stores.resourceGovernor.evaluate(
        stores.runs,
        stores.traces,
        batchRunner.getActiveBatchesCount(),
      )
      hub.publish('batch_updated', { action: 'governor_updated', effectiveLimit: telemetry.effectiveConcurrencyLimit })
      sendRedactedJson(res, 200, { governor: telemetry })
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.post('/api/batches/load-balancer/evaluate', requireScope('traces:read'), async (req, res) => {
    const schema = z.object({
      cpuLoadPct: z.number().min(0).max(100).optional(),
      memoryUtilizationPct: z.number().min(0).max(100).optional(),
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
      sendRedactedJson(res, 200, {
        tool: parsed.data.tool,
        sessionId,
        isError: Boolean(result.isError),
        durationMs: Date.now() - started,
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
      const [{ tools }, bridgeServers, traceAnalysis] = await Promise.all([
        client.listTools(),
        stores.bridge.list(),
        stores.traces.analyze({ limit: 1000 }),
      ])
      const statsByTool = new Map(traceAnalysis.tools.map((item) => [item.tool, item]))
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
          return {
            name: t.name,
            title: t.title ?? t.name,
            description: t.description ?? '',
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
    sendRedactedJson(res, 200, { rule: updated })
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

  // --- Agent Interaction Log (Multi-Agent Dialogue & Task Partitioning Audit) ---
  app.get('/api/interaction-logs', requireScope('traces:read'), async (req, res) => {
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
      sendRedactedJson(res, saved.created ? 201 : 200, saved)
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
    sendRedactedJson(res, 200, { deleted: true })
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
    sendRedactedJson(res, 200, { events: [...events].reverse(), analysis })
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
    sendRedactedJson(res, 201, { record })
  })

  app.delete('/api/memory', requireScope('admin'), async (req, res) => {
    const key = typeof req.query.key === 'string' ? req.query.key : ''
    if (!key) {
      sendRedactedJson(res, 400, { error: 'Brak klucza notatki.' })
      return
    }
    const deleted = await stores.memory.delete(key)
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
    })
    const parsed = schema.safeParse(req.body)
    if (!parsed.success) {
      sendRedactedJson(res, 400, { error: 'Podaj nazwę narzędzia i obiekt argumentów.' })
      return
    }
    try {
      const outcome = await stores.bridge.callTool(req.params.id!, parsed.data.toolName, parsed.data.arguments)
      sendRedactedJson(res, 200, { outcome })
    } catch (error) {
      sendRedactedJson(res, 400, { error: describeError(error) })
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

  // --- Interactive Browser Sessions REST API ---
  app.get('/api/browser/sessions', requireScope('traces:read'), async (_req, res) => {
    const info = await browserInfo(stores.config.browserBin, stores.config.browserTimeoutMs)
    sendRedactedJson(res, 200, {
      browserAvailable: info.available,
      browserCommand: info.command,
      browserVersion: info.version,
      browserHint: info.available ? null : info.hint,
      sessions: stores.browserSessions.listSessions(),
    })
  })

  app.post('/api/browser/sessions', requireScope('admin'), async (req, res) => {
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

  app.post('/api/browser/sessions/:id/action', requireScope('admin'), async (req, res) => {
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

  app.delete('/api/browser/sessions/:id', requireScope('admin'), async (req, res) => {
    const outcome = await stores.browserSessions.closeSession(req.params.id!)
    sendRedactedJson(res, 200, outcome)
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

  app.post('/api/orchestrator/projects/:id/workstreams/:wsId/launch-dojo', requireScope('admin'), async (req, res) => {
    const schema = z.object({
      maxSteps: z.number().int().min(1).max(20).optional().default(8),
      maxTokenBudget: z.number().int().min(1000).max(150_000).optional().default(32_000),
      providerId: z.string().max(80).nullable().optional(),
      model: z.string().max(160).nullable().optional(),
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
      sendRedactedJson(res, 201, { project: updatedProject, run: result.run })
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

  app.all('/api/*', (_req, res) => {
    res.status(404).json({ error: 'Nieznany endpoint API.' })
  })

  const stopBackground = async () => {
    if (schedulerTimer) clearInterval(schedulerTimer)
    dojoSchedulerService.stop()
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
