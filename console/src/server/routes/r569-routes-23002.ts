/* R569: route group moved out of server.ts; registered during app creation. */
import type { Express } from 'express'
import type { AuthenticatedCaller } from '../../../server.js'
import type { Request, Response, RequestHandler, NextFunction } from 'express'
import type { WebhookRecord as WebhookRecord } from '../../../agent-env-mcp-server/src/store/automations.js'
import type { Client as Client } from '@modelcontextprotocol/client'
import type { DojoTemplateCategory as DojoTemplateCategory } from '../../../agent-env-mcp-server/src/store/dojo-templates-executive.js'

export interface R569Deps {
  app?: Express
  InMemoryTransport: any
  OutcomeStore: any
  __lazy568_0: any
  __lazy568_14: any
  buildAgentExecutiveSummary: any
  buildMcpServerInstance: any
  createMcpClient: any
  demoMode: any
  describeError: any
  dojoReplayStore: any
  dojoSchedulerService: any
  executeAutomationTarget: any
  hasSeedRows: any
  hub: any
  latencyMonitor: any
  loadTimelineDebugger: any
  localizeSeed: any
  memoryFusionStore: any
  newSessionId: any
  observeDashboardRead: any
  recordConfigAudit: any
  renderPromptTemplate: any
  requireAdminScope: any
  requireOperatorRole: any
  requireScope: any
  resolveServerLang: any
  resourceGovernor: any
  runner: any
  sendRedactedJson: any
  st: any
  startWorkflowAgentRun: any
  stores: import('../../../agent-env-mcp-server/src/runtime.js').UnifiedStores
  stripSeedEntries: any
  toolHookStore: any
  tracePromptOptimizer: any
  trainingSessions: any
  z: typeof import('zod').z
}

export function register(app: Express, deps: R569Deps): void {
  const {
    InMemoryTransport,
    OutcomeStore,
    __lazy568_0,
    __lazy568_14,
    buildAgentExecutiveSummary,
    buildMcpServerInstance,
    createMcpClient,
    demoMode,
    describeError,
    dojoReplayStore,
    dojoSchedulerService,
    executeAutomationTarget,
    hasSeedRows,
    hub,
    latencyMonitor,
    loadTimelineDebugger,
    localizeSeed,
    memoryFusionStore,
    newSessionId,
    observeDashboardRead,
    recordConfigAudit,
    renderPromptTemplate,
    requireAdminScope,
    requireOperatorRole,
    requireScope,
    resolveServerLang,
    resourceGovernor,
    runner,
    sendRedactedJson,
    st,
    startWorkflowAgentRun,
    stores,
    stripSeedEntries,
    toolHookStore,
    tracePromptOptimizer,
    trainingSessions,
    z,
  } = deps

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
    const { browserInfo } = await import('../../../agent-env-mcp-server/src/browser/engine.js')
    const info = await browserInfo(stores.config.browserBin, stores.config.browserTimeoutMs)
    sendRedactedJson(res, 200, {
      browserAvailable: info.available,
      browserCommand: info.command,
      browserVersion: info.version,
      browserHint: info.available ? null : info.hint,
      sessions: await stores.browserSessions.listSessions(),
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
    } catch (error: any) {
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
    } catch (error: any) {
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
      const caller = (req as unknown as Request & { caller: AuthenticatedCaller }).caller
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
    } catch (error: any) {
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
      const caller = (req as unknown as Request & { caller: AuthenticatedCaller }).caller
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
    } catch (error: any) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.post('/api/inference/providers/:id/default', requireScope('admin'), requireOperatorRole, async (req, res) => {
    try {
      const provider = await stores.inference.setDefault(req.params.id!)
      hub.publish('inference_updated', { action: 'default_changed', providerId: provider.id })
      sendRedactedJson(res, 200, { provider })
    } catch (error: any) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.get('/api/inference/providers/:id/models', requireScope('traces:read'), async (req, res) => {
    try {
      const result = await ((await __lazy568_0()).fetchProviderModels)(
        stores.inference,
        req.params.id!,
        Math.min(stores.config.inferenceTimeoutMs, 20_000),
      )
      sendRedactedJson(res, 200, result)
    } catch (error: any) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.post('/api/inference/providers/:id/test', requireScope('admin'), requireOperatorRole, async (req, res) => {
    try {
      const prov = await stores.inference.get(req.params.id!)
      const result = await ((await __lazy568_0()).testInferenceProvider)(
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
    } catch (error: any) {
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
      const turn = await ((await __lazy568_0()).runInferenceChatTurn)({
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
    } catch (error: any) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.get('/api/inference/latency-monitor', requireScope('traces:read'), async (req, res) => {
    try {
      const limitRaw = Number.parseInt(String(req.query.limit ?? '25'), 10)
      const limit = Number.isFinite(limitRaw) ? limitRaw : 25
      const report = await latencyMonitor.getMonitorReport(limit)
      sendRedactedJson(res, 200, report)
    } catch (error: any) {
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
    } catch (error: any) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.delete('/api/inference/providers/:id', requireScope('admin'), requireOperatorRole, async (req, res) => {
    try {
      const outcome = await stores.inference.remove(req.params.id!)
      hub.publish('inference_updated', { action: 'removed', providerId: outcome.id })
      sendRedactedJson(res, 200, outcome)
    } catch (error: any) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  // --- Local Hybrid RAG Knowledge Base ---
  app.get('/api/rag', requireScope('memory:read'), async (_req, res) => {
    try {
      const state = await stores.rag.listCollections()
      sendRedactedJson(res, 200, state)
    } catch (error: any) {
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
    } catch (error: any) {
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
    } catch (error: any) {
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
    } catch (error: any) {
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
    } catch (error: any) {
      const { InvalidRagCollectionError } = await import('../../../agent-env-mcp-server/src/store/rag.js')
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
      const caller = (req as unknown as Request & { caller: AuthenticatedCaller }).caller
      const workflow = await stores.workflows.save({ ...parsed.data, author: caller.label })
      hub.publish('workflows_updated', { action: 'saved', workflowId: workflow.id })
      sendRedactedJson(res, 201, { workflow })
    } catch (error: any) {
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
      const caller = (req as unknown as Request & { caller: AuthenticatedCaller }).caller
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
            .filter((c: any): c is { type: 'text'; text: string } => c.type === 'text' && typeof c.text === 'string')
            .map((c: any) => c.text)
            .join('\n')
          return { isError: Boolean(callRes.isError), output: text }
        } finally {
          await client.close().catch(() => undefined)
          await server.close().catch(() => undefined)
        }
      }

      const run = await ((await __lazy568_14()).executeWorkflowDefinition)({
        workflow: wf,
        inputs: parsed.data.inputs,
        triggeredBy: caller.label,
        workflows: stores.workflows,
        inference: stores.inference,
        timeoutMs: stores.config.inferenceTimeoutMs,
        invokeTool,
        onStepProgress: (snapshot: any) => {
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
    } catch (error: any) {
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
        ...prompts.map((p: any) => ({
          uri: `agentenv://prompts/${encodeURIComponent(p.slug)}`,
          title: `Prompt: ${p.title}`,
          mimeType: 'application/json',
          group: 'prompts',
        })),
        ...skills.slice(0, 20).map((s: any) => ({
          uri: `agentenv://skills/${encodeURIComponent(s.slug)}`,
          title: `Skill: ${s.name}`,
          mimeType: 'text/markdown',
          group: 'skills',
        })),
        ...memories.slice(0, 20).map((m: any) => ({
          uri: `agentenv://memory/${encodeURIComponent(m.key)}`,
          title: `Memory: ${m.key}`,
          mimeType: 'application/json',
          group: 'memory',
        })),
      ]
      sendRedactedJson(res, 200, { prompts, resources })
    } catch (error: any) {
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
      const caller = (req as unknown as Request & { caller: AuthenticatedCaller }).caller
      const prompt = await stores.prompts.save({ ...parsed.data, author: caller.label })
      hub.publish('prompts_updated', { action: 'saved', slug: prompt.slug })
      sendRedactedJson(res, 201, { prompt })
    } catch (error: any) {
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
    } catch (error: any) {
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
    } catch (error: any) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.get('/api/processes/:id/logs', requireScope('traces:read'), async (req, res) => {
    try {
      const tailRaw = Number.parseInt(String(req.query.tail ?? '120'), 10)
      const tail = Number.isFinite(tailRaw) ? tailRaw : 120
      const result = stores.processes.logs(req.params.id!, tail)
      sendRedactedJson(res, 200, result)
    } catch (error: any) {
      sendRedactedJson(res, 404, { error: describeError(error) })
    }
  })

  app.post('/api/processes/:id/stop', requireScope('admin'), requireOperatorRole, async (req, res) => {
    try {
      const proc = await stores.processes.stop(req.params.id!)
      hub.publish('processes_updated', { action: 'stopped', processId: proc.id })
      sendRedactedJson(res, 200, { process: proc })
    } catch (error: any) {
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
    } catch (error: any) {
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
      const caller = (req as unknown as Request & { caller: AuthenticatedCaller }).caller
      const sandbox = await stores.sandboxes.create({
        ...parsed.data,
        createdBy: caller.label,
      })
      hub.publish('sandboxes_updated', { action: 'created', sandboxId: sandbox.id })
      sendRedactedJson(res, 201, { sandbox })
    } catch (error: any) {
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
    } catch (error: any) {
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
      const caller = (req as unknown as Request & { caller: AuthenticatedCaller }).caller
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
    } catch (error: any) {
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
    } catch (error: any) {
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
    } catch (error: any) {
      sendRedactedJson(res, 404, { error: describeError(error) })
    }
  })

  app.post('/api/sandboxes/:id/reset', requireScope('admin'), requireOperatorRole, async (req, res) => {
    try {
      const sandbox = await stores.sandboxes.resetSandbox(req.params.id!)
      const files = await stores.sandboxes.listFiles(sandbox.id)
      hub.publish('sandboxes_updated', { action: 'reset', sandboxId: sandbox.id })
      sendRedactedJson(res, 200, { sandbox, files })
    } catch (error: any) {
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
    } catch (error: any) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  // --- Training Sessions & Skill Evolution Checkpoints ---
  app.get('/api/training/sessions', requireScope('traces:read'), async (req, res) => {
    try {
      const skillSlug = typeof req.query.skill === 'string' && req.query.skill.trim() ? req.query.skill.trim() : undefined
      const overview = await trainingSessions.buildOverview(skillSlug)
      sendRedactedJson(res, 200, overview)
    } catch (error: any) {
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
    } catch (error: any) {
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
      const caller = (req as unknown as Request & { caller: AuthenticatedCaller }).caller
      const checkpoint = await trainingSessions.recordCheckpoint({
        ...parsed.data,
        author: caller.label,
      })
      hub.publish('training_updated', { action: 'checkpoint_recorded', checkpointId: checkpoint.id })
      sendRedactedJson(res, 201, { checkpoint })
    } catch (error: any) {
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
    } catch (error: any) {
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
    } catch (error: any) {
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
      const caller = (req as unknown as Request & { caller: AuthenticatedCaller }).caller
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
    } catch (error: any) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  // --- 5 MCP Agent Value Pillars (MCP Value Booster: Tool Quality, Error Recovery, Tx Rollback, Compactor, Batch Pipelines) ---
  app.get('/api/mcp-booster', requireScope('traces:read'), async (_req, res) => {
    try {
      const report = await stores.mcpValueBooster.buildReport()
      sendRedactedJson(res, 200, report)
    } catch (error: any) {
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
      const caller = (req as unknown as Request & { caller: AuthenticatedCaller }).caller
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
    } catch (error: any) {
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
    } catch (error: any) {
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
      const caller = (req as unknown as Request & { caller: AuthenticatedCaller }).caller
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
    } catch (error: any) {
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
    } catch (error: any) {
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
    } catch (error: any) {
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
    } catch (error: any) {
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
      const caller = (req as unknown as Request & { caller: AuthenticatedCaller }).caller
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
        await pipeClient!.connect(clientTransport)

        for (let i = 0; i < parsed.data.steps.length; i += 1) {
          const step = parsed.data.steps[i]!
          const stepStart = Date.now()
          const result = await pipeClient!.callTool({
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
    } catch (error: any) {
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
    } catch (error: any) {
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
    } catch (error: any) {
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
    } catch (error: any) {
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
    } catch (error: any) {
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
    } catch (error: any) {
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
    } catch (error: any) {
      sendRedactedJson(res, 500, { error: describeError(error) })
    }
  })

  app.get('/api/timeline/sessions/:id/replays', requireScope('traces:read'), requireOperatorRole, async (req, res) => {
    try {
      const { buildAgentTimelineDetail } = await loadTimelineDebugger()
      const detail = await buildAgentTimelineDetail(stores, req.params.id!)
      const targetSessionId = detail?.sessionId ?? req.params.id!
      const forks = await dojoReplayStore.listForks(targetSessionId)
      sendRedactedJson(res, 200, { sessionId: targetSessionId, forks })
    } catch (error: any) {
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
      const caller = (req as unknown as Request & { caller: AuthenticatedCaller }).caller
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
    } catch (error: any) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  // --- Multi-Agent Memory Fusion & Knowledge Cross-Pollination (D3.js) ---
  app.get('/api/memory-fusion/graph', requireScope('memory:read'), async (_req, res) => {
    try {
      const overview = await memoryFusionStore.buildOverview(stores)
      sendRedactedJson(res, 200, overview)
    } catch (error: any) {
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
      const caller = (req as unknown as Request & { caller: AuthenticatedCaller }).caller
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
    } catch (error: any) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.post('/api/memory-fusion/auto-fuse', requireScope('admin'), requireOperatorRole, async (req, res) => {
    try {
      const caller = (req as unknown as Request & { caller: AuthenticatedCaller }).caller
      const result = await memoryFusionStore.autoFuseHighValueMemories(stores, caller.label)
      hub.publish('memory_fusion_updated', {
        autoFusedCount: result.fusedCount,
      })
      sendRedactedJson(res, 200, result)
    } catch (error: any) {
      sendRedactedJson(res, 500, { error: describeError(error) })
    }
  })

  // --- Trace-Driven Prompt & Execution Auto-Optimizer ---
  app.get('/api/traces/prompt-optimizer', requireScope('traces:read'), requireOperatorRole, async (_req, res) => {
    try {
      const report = await tracePromptOptimizer.buildReport(stores)
      sendRedactedJson(res, 200, report)
    } catch (error: any) {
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
      const caller = (req as unknown as Request & { caller: AuthenticatedCaller }).caller
      const result = await tracePromptOptimizer.optimizeFuturePrompt(stores, {
        ...parsed.data,
        author: caller.label,
      })
      hub.publish('prompt_optimizer_updated', {
        optimizationId: result.optimization.id,
        tokenSavingsPct: result.optimization.tokenSavingsPct,
      })
      sendRedactedJson(res, 200, result)
    } catch (error: any) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  // --- Multi-Agent Project Orchestrator & Exclusive Write-Lease Control Plane ---
  app.get('/api/orchestrator/projects', requireScope('traces:read'), requireOperatorRole, async (_req, res) => {
    try {
      const projects = await stores.orchestrator.listProjects()
      sendRedactedJson(res, 200, { projects })
    } catch (error: any) {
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
      const caller = (req as unknown as Request & { caller: AuthenticatedCaller }).caller
      const project = await stores.orchestrator.createProject({
        ...parsed.data,
        createdBy: caller.label,
      })
      hub.publish('orchestrator_updated', { action: 'project_created', projectId: project.id })
      sendRedactedJson(res, 201, { project })
    } catch (error: any) {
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
    } catch (error: any) {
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
    } catch (error: any) {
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
    } catch (error: any) {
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
    } catch (error: any) {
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
    } catch (error: any) {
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
      const caller = (req as unknown as Request & { caller: AuthenticatedCaller }).caller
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
    } catch (error: any) {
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
      const caller = (req as unknown as Request & { caller: AuthenticatedCaller }).caller
      const out = await stores.orchestrator.postMessage(req.params.id!, {
        fromAgent: parsed.data.fromAgent ?? caller.label,
        toAgent: parsed.data.toAgent ?? 'all',
        kind: parsed.data.kind ?? 'directive',
        content: parsed.data.content,
        relatedPaths: parsed.data.relatedPaths,
      })
      hub.publish('orchestrator_updated', { action: 'message_posted', projectId: out.project.id })
      sendRedactedJson(res, 201, out)
    } catch (error: any) {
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
      const caller = (req as unknown as Request & { caller: AuthenticatedCaller }).caller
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
    } catch (error: any) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.get('/api/orchestrator/projects/:id/peer-reviews', requireScope('traces:read'), requireOperatorRole, async (req, res) => {
    try {
      const peerReviews = await stores.orchestrator.listTaskPlanReviews(req.params.id!)
      sendRedactedJson(res, 200, { count: peerReviews.length, peerReviews })
    } catch (error: any) {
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
    } catch (error: any) {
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
      } catch (error: any) {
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
      const ws = project.workstreams.find((w: any) => w.id === req.params.wsId!)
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
        .filter((peer: any) => peer.id !== ws.id && peer.status !== 'done')
        .flatMap((peer: any) => peer.ownedPaths.map((p: any) => `${p} (właściciel: ${peer.agentId})`))

      const contractsDigest =
        project.contracts.length > 0
          ? project.contracts
              .slice(0, 6)
              .map((c: any) => `- [${c.kind} | ${c.status}] ${c.name} v${c.version}: ${c.summary.slice(0, 180)}`)
              .join('\n')
          : '(brak opublikowanych kontraktów)'

      const peerReviewSection = gate.activeReview
        ? [
            ``,
            `ZATWIERDZONY PLAN ZADAŃ PEER REVIEW (${gate.activeReview.planTitle} | Receipt SHA-256: ${gate.activeReview.approvalReceiptSha256?.slice(0, 16) ?? 'n/a'}):`,
            ...gate.activeReview.proposedSteps.map(
              (s: any) => `${s.stepNumber}. [${s.toolName}${s.targetPath ? ` -> ${s.targetPath}` : ''}] ${s.action} (cel: ${s.expectedOutcome})`,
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
    } catch (error: any) {
      sendRedactedJson(res, 500, { error: describeError(error) })
    }
  })

  // Global Resource Governor endpoints
  app.get('/api/orchestrator/governor', requireScope('traces:read'), requireOperatorRole, async (req, res) => {
    try {
      const projectId = typeof req.query.projectId === 'string' && req.query.projectId.trim() ? req.query.projectId.trim() : undefined
      const report = await resourceGovernor.computeReport(projectId)
      sendRedactedJson(res, 200, report)
    } catch (error: any) {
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
      const caller = (req as unknown as Request & { caller: AuthenticatedCaller }).caller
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
    } catch (error: any) {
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
    } catch (error: any) {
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
    } catch (error: any) {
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
    } catch (error: any) {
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
    } catch (error: any) {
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
          alerts: report.futureCostPredictor.activeAlerts.map((a: any) => ({
            id: a.id,
            projectId: a.projectId,
            severity: a.severity,
            message: a.message,
          })),
        })
      }
      sendRedactedJson(res, 201, { record: { ...record }, report })
    } catch (error: any) {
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
      await recordConfigAudit(req, {
        category: 'limit',
        action: 'update',
        target: `cost-attribution:${budget.targetType}:${budget.targetId}`,
        before: null,
        after: {
          targetType: budget.targetType,
          targetId: budget.targetId,
          allocatedBudgetUsd: budget.allocatedBudgetUsd,
          justificationNote: budget.justificationNote ?? null,
        },
      })
      hub.publish('traces_updated', {
        action: 'cost_attribution_budget_updated',
        targetType: budget.targetType,
        targetId: budget.targetId,
      })
      sendRedactedJson(res, 200, { budget: { ...budget }, report })
    } catch (error: any) {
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
        (a: any) => a.projectId === plannedTask.projectId,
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
    } catch (error: any) {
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
        (a: any) => a.projectId === thresholdConfig.projectId,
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
    } catch (error: any) {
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
    } catch (error: any) {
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
        ? entries.filter((e: any) => {
            const q = query.toLowerCase()
            const latest = e.versions[e.versions.length - 1]
            return (
              e.slug.toLowerCase().includes(q) ||
              e.title.toLowerCase().includes(q) ||
              e.tags.some((t: any) => t.toLowerCase().includes(q)) ||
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
            ephemeralMemoryCandidates: memoryKeys.slice(0, 25).map((m: any) => ({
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
    } catch (error: any) {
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
    } catch (error: any) {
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
      const caller = (req as unknown as Request & { caller: AuthenticatedCaller }).caller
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
    } catch (error: any) {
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
      const caller = (req as unknown as Request & { caller: AuthenticatedCaller }).caller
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
    } catch (error: any) {
      sendRedactedJson(res, 404, { error: describeError(error) })
    }
  })

  app.post('/api/knowledge-vault/verify', requireScope('memory:read'), requireOperatorRole, async (_req, res) => {
    try {
      const integrity = await stores.knowledgeVault.verifyIntegrity()
      sendRedactedJson(res, 200, integrity)
    } catch (error: any) {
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
    } catch (error: any) {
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
      await recordConfigAudit(req, {
        category: 'limit',
        action: 'update',
        target: 'resource-notifications.config',
        before: null,
        after: { ...config },
      })
      hub.publish('resource_notification_updated', {
        action: 'config_updated',
        thresholdPct: config.thresholdPct,
        activeToastCount: report.summary.activeToastCount,
      })
      sendRedactedJson(res, 200, { config: { ...config }, report })
    } catch (error: any) {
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
    } catch (error: any) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.post('/api/resource-notifications/:id/pause-task', requireScope('admin'), requireOperatorRole, async (req, res) => {
    try {
      const caller = (req as unknown as Request & { caller: AuthenticatedCaller }).caller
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
    } catch (error: any) {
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
    } catch (error: any) {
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
    } catch (error: any) {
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
    } catch (error: any) {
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
    } catch (error: any) {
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
      const caller = (req as unknown as Request & { caller: AuthenticatedCaller }).caller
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
    } catch (error: any) {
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
    } catch (error: any) {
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
    } catch (error: any) {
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
    } catch (error: any) {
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
    } catch (error: any) {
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
    } catch (error: any) {
      const { ComparisonRunNotFoundError } = await import('../../../agent-env-mcp-server/src/store/dojo-comparison-guardian.js')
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
    } catch (error: any) {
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
    } catch (error: any) {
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
        cancelRunHook: (runId: any) => runner.requestCancel(runId),
        startRunHook: launchLiveRun
          ? async (payload: any) => {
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
    } catch (error: any) {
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
    } catch (error: any) {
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
        cancelRunHook: (id: any) => runner.requestCancel(id),
        startRunHook: launchLiveRun
          ? async (payload: any) => {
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
    } catch (error: any) {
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
    } catch (error: any) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  // ==========================================================================
  // AGENT EFFICIENCY & AUTONOMY HUB REST API (10 NEW CAPABILITIES)
  // ==========================================================================

  app.get('/api/agent-efficiency', requireScope('traces:read'), async (_req, res) => {
    try {
      const report = await stores.efficiencyHub.getOverviewReport()
      sendRedactedJson(res, 200, report)
    } catch (error: any) {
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
    } catch (error: any) {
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
    } catch (error: any) {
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
    } catch (error: any) {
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
    } catch (error: any) {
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
    } catch (error: any) {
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
    } catch (error: any) {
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
    } catch (error: any) {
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
    } catch (error: any) {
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
    } catch (error: any) {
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
    } catch (error: any) {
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
    } catch (error: any) {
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
      const caller = (req as unknown as Request & { caller: AuthenticatedCaller }).caller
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
    } catch (error: any) {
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
    } catch (error: any) {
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
    } catch (error: any) {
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
      const compiled = await stores.dojoMultimodalDrift.buildCompiledGrounderPromptBlock(parsed.data.grounderIds)
      const groundedPrompt = compiled.promptBlock
        ? `${parsed.data.basePrompt.trim()}\n\n${compiled.promptBlock}`
        : parsed.data.basePrompt.trim()
      sendRedactedJson(res, 200, {
        includedCount: compiled.includedGrounders.length,
        totalGrounderTokens: compiled.totalTokens,
        includedGrounderIds: compiled.includedGrounders.map((g: any) => g.id),
        promptBlock: compiled.promptBlock,
        groundedPrompt,
      })
    } catch (error: any) {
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
    } catch (error: any) {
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
    } catch (error: any) {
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
    } catch (error: any) {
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
    } catch (error: any) {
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
    } catch (error: any) {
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
    } catch (error: any) {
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
      await recordConfigAudit(req, {
        category: 'limit',
        action: 'update',
        target: 'memory-sweeper.config',
        before: null,
        after: config,
      })
      hub.publish('sweeper_prioritizer_updated', {
        action: 'sweeper_config_updated',
        config,
      })
      sendRedactedJson(res, 200, overview)
    } catch (error: any) {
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
    } catch (error: any) {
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
    } catch (error: any) {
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
    } catch (error: any) {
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
    } catch (error: any) {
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
    } catch (error: any) {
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
    } catch (error: any) {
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
      await recordConfigAudit(req, {
        category: 'policy',
        action: 'update',
        target: 'compliance-auditor.config',
        before: null,
        after: {
          enabled: report.config.enabled,
          intervalSeconds: report.config.intervalSeconds,
          ...parsed.data,
        },
      })
      hub.publish('compliance_auditor_updated', {
        action: 'config_updated',
        enabled: report.config.enabled,
        intervalSeconds: report.config.intervalSeconds,
      })
      sendRedactedJson(res, 200, report)
    } catch (error: any) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  // --- Agent Brainstorming (Free-Form Sticky Note & Arrow Canvas -> Project Orchestrator Serializer) ---
  app.get('/api/brainstorming/boards', requireScope('traces:read'), async (_req, res) => {
    try {
      const boards = await stores.complianceBrainstorming.listBoards()
      sendRedactedJson(res, 200, { boards })
    } catch (error: any) {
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
    } catch (error: any) {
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
    } catch (error: any) {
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
    } catch (error: any) {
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
    } catch (error: any) {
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
    } catch (error: any) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.delete('/api/brainstorming/boards/:id/notes/:noteId', requireScope('traces:write'), requireOperatorRole, async (req, res) => {
    try {
      const board = await stores.complianceBrainstorming.deleteStickyNote(req.params.id!, req.params.noteId!)
      hub.publish('brainstorming_updated', { action: 'note_deleted', boardId: req.params.id!, noteId: req.params.noteId! })
      sendRedactedJson(res, 200, { board })
    } catch (error: any) {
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
    } catch (error: any) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.delete('/api/brainstorming/boards/:id/arrows/:arrowId', requireScope('traces:write'), requireOperatorRole, async (req, res) => {
    try {
      const board = await stores.complianceBrainstorming.deleteArrow(req.params.id!, req.params.arrowId!)
      hub.publish('brainstorming_updated', { action: 'arrow_deleted', boardId: req.params.id!, arrowId: req.params.arrowId! })
      sendRedactedJson(res, 200, { board })
    } catch (error: any) {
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
    } catch (error: any) {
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
    } catch (error: any) {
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
    } catch (error: any) {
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
    } catch (error: any) {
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
    } catch (error: any) {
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
    } catch (error: any) {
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
    } catch (error: any) {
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
    } catch (error: any) {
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
    } catch (error: any) {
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
    } catch (error: any) {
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
    } catch (error: any) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.get('/api/coordination-hub/playbooks', requireScope('traces:read'), requireOperatorRole, async (_req, res) => {
    try {
      const playbooks = await stores.coordinationHub.listPlaybooks()
      sendRedactedJson(res, 200, { playbooks })
    } catch (error: any) {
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
    } catch (error: any) {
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
    } catch (error: any) {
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
    } catch (error: any) {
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
    } catch (error: any) {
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
      const caller = (req as unknown as Request & { caller?: AuthenticatedCaller }).caller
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
    } catch (error: any) {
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
    } catch (error: any) {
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
    } catch (error: any) {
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
    } catch (error: any) {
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
      const caller = (req as unknown as Request & { caller: AuthenticatedCaller }).caller
      const verifierAgentId = parsed.data.verifierAgentId ?? (caller.agentId?.trim() || 'console-' + caller.role)
      const entry = await stores.coordinationHub.verifyUniversalRegistrySkill({ ...parsed.data, verifierAgentId })
      hub.publish('coordination_hub_updated', {
        action: 'universal_skill_verified',
        slug: entry.slug,
        verificationStatus: entry.verificationStatus,
      })
      sendRedactedJson(res, 200, { entry })
    } catch (error: any) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.get('/api/coordination-hub/env-packs', requireScope('traces:read'), requireOperatorRole, async (_req, res) => {
    try {
      const packs = await stores.coordinationHub.listSharedTeamEnvironmentPacks()
      sendRedactedJson(res, 200, { count: packs.length, packs })
    } catch (error: any) {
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
      const caller = (req as unknown as Request & { caller?: AuthenticatedCaller }).caller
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
    } catch (error: any) {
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
      const caller = (req as unknown as Request & { caller?: AuthenticatedCaller }).caller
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
    } catch (error: any) {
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
    } catch (error: any) {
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
    } catch (error: any) {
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
    } catch (error: any) {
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
    } catch (error: any) {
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
      const caller = (req as unknown as Request & { caller?: AuthenticatedCaller }).caller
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
    } catch (error: any) {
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
    } catch (error: any) {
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
      const caller = (req as unknown as Request & { caller?: AuthenticatedCaller }).caller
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
    } catch (error: any) {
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
    } catch (error: any) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  // --- Agent Persona Modeler (YAML Archetypes & Dojo System-Prompt Auto-Injection) ---
  app.get('/api/dojo/personas', requireScope('traces:read'), async (_req, res) => {
    try {
      const report = await stores.coordinationHub.getPersonaModelerReport()
      sendRedactedJson(res, 200, report)
    } catch (error: any) {
      sendRedactedJson(res, 500, { error: describeError(error) })
    }
  })

  app.post('/api/dojo/personas/preview-yaml', requireScope('traces:read'), async (req, res) => {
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
      const preview = await stores.coordinationHub.parseAndPreviewPersonaYaml(parsed.data.yamlTemplate)
      sendRedactedJson(res, 200, preview)
    } catch (error: any) {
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
    } catch (error: any) {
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
    } catch (error: any) {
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
    } catch (error: any) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  // --- MCP Plugin Scaffolder (Standardized TypeScript MCP Server Boilerplate Generator) ---
  app.get('/api/mcp/plugin-scaffolder/templates', requireScope('traces:read'), async (_req, res) => {
    try {
      const templates = await stores.coordinationHub.listMcpPluginScaffoldTemplates()
      sendRedactedJson(res, 200, { templates })
    } catch (error: any) {
      sendRedactedJson(res, 500, { error: describeError(error) })
    }
  })
}
