/* R569: route group moved out of server.ts; registered during app creation. */
import type { Express } from 'express'
import type { AuthenticatedCaller } from '../../../server.js'
import type { Request, Response, RequestHandler, NextFunction } from 'express'

export interface R569Deps {
  app?: Express
  bridgePolicyStore: any
  describeError: any
  hub: any
  newSessionId: any
  notifyToolsListChanged: any
  outputGuardrailStore: any
  requireAdminScope: any
  requireOperatorRole: any
  requireScope: any
  sendRedactedJson: any
  stores: import('../../../agent-env-mcp-server/src/runtime.js').UnifiedStores
  z: typeof import('zod').z
}

export function register(app: Express, deps: R569Deps): void {
  const {
    bridgePolicyStore,
    describeError,
    hub,
    newSessionId,
    notifyToolsListChanged,
    outputGuardrailStore,
    requireAdminScope,
    requireOperatorRole,
    requireScope,
    sendRedactedJson,
    stores,
    z,
  } = deps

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
    const caller = (req as unknown as Request & { caller: AuthenticatedCaller }).caller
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
          .filter((c: any) => c.type === 'text' && typeof c.text === 'string')
          .map((c: any) => c.text!)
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
    } catch (error: any) {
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
    } catch (error: any) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })
}
