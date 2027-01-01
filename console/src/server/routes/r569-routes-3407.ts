/* R569: route group moved out of server.ts; registered during app creation. */
import type { Express } from 'express'
import type { ScopeElevation } from '../../../server.js'
import type { McpExchangeState } from '../../../server.js'
import type { LegacyMcpSession } from '../../../server.js'
import type { LegacyInFlightEntry } from '../../../server.js'
import type { ExternalMcpSessionSummary } from '../../../server.js'
import type { AuthenticatedCaller } from '../../../server.js'
import type { Client } from '@modelcontextprotocol/client'
import { pruneExternalSessions, reserveExternalSession } from '../external-sessions.js'

export interface R569Deps {
  app?: Express
  MCP_PROFILE_IDS: any
  AGENT_FEEDBACK_LINK: any
  AGENT_FEEDBACK_MEDIA_TYPE: any
  AGENT_ID_PATTERNS: any
  APPROVAL_ID_HEADER: any
  CODE_HEALTH_ACTIONS: any
  CODE_HEALTH_MAX_FINDINGS: any
  CURSOR_TOOL_LIMIT: any
  ESTIMATED_TOKENS_PER_TOOL_SCHEMA: any
  FEEDBACK_MAX_MESSAGE_CHARS: any
  FEEDBACK_MAX_PER_HOUR: any
  FEEDBACK_TYPES: any
  InMemoryTransport: any
  LIST_CACHE_HINTS: any
  LIST_PAGE_SIZE: any
  MCP_AUTH: any
  MCP_CLIENT_PROFILES: any
  MCP_ENDPOINT: any
  MCP_PROTOCOL_ERAS: any
  MCP_REGISTRY_NAME: any
  MCP_SERVER_NAME: any
  MCP_TRANSPORT: any
  NEXT_STEP_GATEWAY: any
  RunAdmissionError: any
  TOOL_GROUPS: any
  UNKNOWN_PROFILE_MESSAGE: any
  WRITE_SCOPE: any
  WebStandardStreamableHTTPServerTransport: any
  __lazy568c_0: any
  __lazy568e_0: any
  __lazy_5: any
  activeElevation: any
  agentFeedbackDiscovery: any
  artifactAccessFor: any
  authDenial: any
  batchRunner: any
  bearerHash: any
  buildMcpServerInstance: any
  changedFilesForHealthRef: any
  checkToolchain: any
  clientDeclaresMcpApps: any
  clientRootsRegistry: any
  closeLegacySession: any
  createMcpClient: any
  createMcpHandler: any
  describeError: any
  dojoReplayStore: any
  dpopChallenge: any
  elevationLog: any
  enforceTokenMcpPolicy: any
  engineInfo: any
  externalMcpSessions: any
  extractCallerResult: any
  firstHeaderValue: any
  getResilienceService: any
  guardHostAndOrigin: any
  hasPostBody: any
  hasScope: any
  hasSeedRows: any
  hasStandingWriteGrant: any
  hub: any
  indentCompactJson: any
  internalErrorResponse: any
  isExpectedParamHeaderRecovery: any
  isLegacySwarmSimulation: any
  isValidChangedSinceRef: any
  legacyEventBuffer: any
  legacyInFlight: any
  legacyInFlightKey: any
  legacyLimits: any
  legacySessions: any
  localizeServerText: any
  logServerWarning: any
  makeAuthorizationDenial: any
  manifestSigningEnabled: any
  mcpExchangeStorage: any
  modernBusFor: any
  newCorrelationId: any
  newSessionId: any
  notifyAlertResourceUpdated: any
  notifyToolsListChanged: any
  observeDashboardRead: any
  ownerAccessFor: any
  protectedResourceMetadataUrl: any
  pruneLegacySessions: any
  randomBytes: any
  readProfileTokenCostArtifact: any
  recordConfigAudit: any
  recordHeaderCompatibility: any
  redactText: any
  redactTextKeepingFreshToken: any
  redactProgressNotificationLine: any
  requestBaseUrl: any
  requestLimits: any
  requireAdminScope: any
  requireOperatorRole: any
  requireScope: any
  reserveScopeElevation: any
  resolveHeaderMismatchRuntime: any
  resolveMcpLang: any
  resolveMcpProfileSelection: any
  resolveRequestUserLanguage: any
  resolveServerLang: any
  runWithMcpRequestState: any
  runner: any
  sanitizeAgentLabel: any
  sanitizeSessionId: any
  scopeElevations: any
  sendConsoleMcpError: any
  sendDiscoveryDocument: any
  sendManifestSigningError: any
  sendRedactedJson: any
  sendWellKnown: any
  signedManifest: any
  st: any
  stdioEntry: any
  stores: import('../../../agent-env-mcp-server/src/runtime.js').UnifiedStores
  trackLegacyInFlight: any
  unavailableCodeHealthActions: any
  wellKnownVersion: any
  writeStructuredLog: any
  z: typeof import('zod').z
}

export function register(app: Express, deps: R569Deps): void {
  const {
    MCP_PROFILE_IDS,
    AGENT_FEEDBACK_LINK,
    AGENT_FEEDBACK_MEDIA_TYPE,
    AGENT_ID_PATTERNS,
    APPROVAL_ID_HEADER,
    CODE_HEALTH_ACTIONS,
    CODE_HEALTH_MAX_FINDINGS,
    CURSOR_TOOL_LIMIT,
    ESTIMATED_TOKENS_PER_TOOL_SCHEMA,
    FEEDBACK_MAX_MESSAGE_CHARS,
    FEEDBACK_MAX_PER_HOUR,
    FEEDBACK_TYPES,
    InMemoryTransport,
    LIST_CACHE_HINTS,
    LIST_PAGE_SIZE,
    MCP_AUTH,
    MCP_CLIENT_PROFILES,
    MCP_ENDPOINT,
    MCP_PROTOCOL_ERAS,
    MCP_REGISTRY_NAME,
    MCP_SERVER_NAME,
    MCP_TRANSPORT,
    NEXT_STEP_GATEWAY,
    RunAdmissionError,
    TOOL_GROUPS,
    UNKNOWN_PROFILE_MESSAGE,
    WRITE_SCOPE,
    WebStandardStreamableHTTPServerTransport,
    __lazy568c_0,
    __lazy568e_0,
    __lazy_5,
    activeElevation,
    agentFeedbackDiscovery,
    artifactAccessFor,
    authDenial,
    batchRunner,
    bearerHash,
    buildMcpServerInstance,
    changedFilesForHealthRef,
    checkToolchain,
    clientDeclaresMcpApps,
    clientRootsRegistry,
    closeLegacySession,
    createMcpClient,
    createMcpHandler,
    describeError,
    dojoReplayStore,
    dpopChallenge,
    elevationLog,
    enforceTokenMcpPolicy,
    engineInfo,
    externalMcpSessions,
    extractCallerResult,
    firstHeaderValue,
    getResilienceService,
    guardHostAndOrigin,
    hasPostBody,
    hasScope,
    hasSeedRows,
    hasStandingWriteGrant,
    hub,
    indentCompactJson,
    internalErrorResponse,
    isExpectedParamHeaderRecovery,
    isLegacySwarmSimulation,
    isValidChangedSinceRef,
    legacyEventBuffer,
    legacyInFlight,
    legacyInFlightKey,
    legacyLimits,
    legacySessions,
    localizeServerText,
    logServerWarning,
    makeAuthorizationDenial,
    manifestSigningEnabled,
    mcpExchangeStorage,
    modernBusFor,
    newCorrelationId,
    newSessionId,
    notifyAlertResourceUpdated,
    notifyToolsListChanged,
    observeDashboardRead,
    ownerAccessFor,
    protectedResourceMetadataUrl,
    pruneLegacySessions,
    randomBytes,
    readProfileTokenCostArtifact,
    recordConfigAudit,
    recordHeaderCompatibility,
    redactText,
    redactTextKeepingFreshToken,
    redactProgressNotificationLine,
    requestBaseUrl,
    requestLimits,
    requireAdminScope,
    requireOperatorRole,
    requireScope,
    reserveScopeElevation,
    resolveHeaderMismatchRuntime,
    resolveMcpLang,
    resolveMcpProfileSelection,
    resolveRequestUserLanguage,
    resolveServerLang,
    runWithMcpRequestState,
    runner,
    sanitizeAgentLabel,
    sanitizeSessionId,
    scopeElevations,
    sendConsoleMcpError,
    sendDiscoveryDocument,
    sendManifestSigningError,
    sendRedactedJson,
    sendWellKnown,
    signedManifest,
    st,
    stdioEntry,
    stores,
    trackLegacyInFlight,
    unavailableCodeHealthActions,
    wellKnownVersion,
    writeStructuredLog,
    z,
  } = deps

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
        agentId: caller.agentId ?? null,
        label: caller.label,
        role: caller.role,
        scope: WRITE_SCOPE,
        grantedAt: new Date(now).toISOString(),
        expiresAt: now + ttlSeconds * 1000,
        ttlSeconds,
        source: 'POST /api/mcp/elevate',
      }
      // R608: per-owner cap beside the global 200. Soft (default) removes the
      // owner's oldest live grant; hard refuses with ELEVATION_OWNER_LIMIT only
      // when AGENT_ENV_OWNER_LIMITS_HARD=1. Another owner's grants stay.
      // The owner is the agent when the token belongs to one (so several tokens
      // of the same agent share the cap), then the token id, then the bearer hash.
      const ownerKeyForElevation = caller.agentId ?? caller.tokenId ?? `tok_${key}`
      const reserved = reserveScopeElevation(
        scopeElevations,
        key,
        entry,
        stores.config.scopeElevationsMax,
        now,
        {
          maxPerOwner: stores.config.ownerElevationLimit,
          hard: stores.config.ownerLimitsHard,
          ownerOf: (grant: ScopeElevation) => grant.agentId ?? grant.tokenId ?? `tok_${grant.callerKey}`,
          grantedAtOf: (grant: ScopeElevation) => Date.parse(grant.grantedAt) || grant.expiresAt,
        },
      )
      if (!reserved.ok) {
        const ownerLimited = reserved.reason === 'owner'
        res
          .status(429)
          .setHeader('Retry-After', String(reserved.retryAfterSec))
          .json({
            ok: false,
            code: ownerLimited ? 'ELEVATION_OWNER_LIMIT' : 'ELEVATION_LIMIT',
            error: ownerLimited
              ? `This owner already holds ${reserved.limit ?? stores.config.ownerElevationLimit} live write-scope elevations. Wait for one to expire, then request a new one.`
              : localizeServerText('Too many live write-scope elevations on this server. Try again later.', resolveServerLang(req.query, req.header('accept-language'))),
            retryAfterSec: reserved.retryAfterSec,
            limit: ownerLimited ? (reserved.limit ?? stores.config.ownerElevationLimit) : stores.config.scopeElevationsMax,
            ...(ownerLimited ? { ownerKey: ownerKeyForElevation } : {}),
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
    } catch (error: any) {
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
    // R608: live grants per owner (tokenId, or label for tokens without an id).
    const byOwner = new Map<string, { ownerKey: string; agentId: string | null; tokenId: string | null; label: string; active: number }>()
    for (const entry of scopeElevations.values()) {
      if (entry.expiresAt <= now) continue
      const ownerKey = entry.agentId ?? entry.tokenId ?? `tok_${entry.callerKey}`
      const row = byOwner.get(ownerKey) ?? {
        ownerKey,
        agentId: entry.agentId ?? null,
        tokenId: entry.tokenId ?? null,
        label: entry.label,
        active: 0,
      }
      row.active += 1
      byOwner.set(ownerKey, row)
    }
    sendRedactedJson(res, 200, {
      ok: true,
      activeCount: active.length,
      active,
      ownerLimits: {
        limitPerOwner: stores.config.ownerElevationLimit,
        hard: stores.config.ownerLimitsHard,
        globalLimit: stores.config.scopeElevationsMax,
        activeByOwner: [...byOwner.values()].sort((a, b) => b.active - a.active || a.label.localeCompare(b.label)),
      },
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
        tools: analysis.tools.map((tool: any) => ({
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
    } catch (error: any) {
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
        .filter((srv: any) => srv.enabled && srv.exposeNativeTools && srv.pinStatus !== 'drift_detected')
        .reduce((sum: any, srv: any) => sum + srv.tools.length, 0)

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
      // R608: idle session rows expire on access, and a new named session row
      // respects the per-owner cap beside the global 200 cap. Soft (default)
      // evicts the owner's oldest row; hard (AGENT_ENV_OWNER_LIMITS_HARD=1)
      // refuses with 429 SESSION_LIMIT before the tool runs.
      pruneExternalSessions(externalMcpSessions, Date.now(), { ttlMs: stores.config.ownerSessionTtlMs })
      if (!externalMcpSessions.has(sessionId)) {
        const sessionReserve = reserveExternalSession(externalMcpSessions, {
          sessionId,
          ownerKey,
          nowMs: Date.now(),
          ttlMs: stores.config.ownerSessionTtlMs,
          perOwner: stores.config.ownerSessionLimit,
          hard: stores.config.ownerLimitsHard,
        })
        if (!sessionReserve.ok) {
          res.setHeader('Retry-After', String(sessionReserve.retryAfterSec))
          res.status(429).json({
            jsonrpc: '2.0',
            error: {
              code: -32000,
              message: st(resolveMcpLang(req.query.lang, req.header('accept-language')), 'mcp.session.callerLimit'),
              data: {
                code: 'SESSION_LIMIT',
                limitSessionsPerOwner: sessionReserve.limit,
                retryAfterSec: sessionReserve.retryAfterSec,
                retryable: true,
                recovery: 'close_session',
              },
            },
            id: null,
          })
          return
        }
      }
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
      // R551/R583: cross-check SEP-2243 Mcp-Method / Mcp-Name headers against
      // the JSON-RPC body before metering or dispatch. Missing headers stay
      // valid for older clients; a present-header mismatch is a clear -32020
      // error plus a warning log with both values. Matching headers agree with
      // body. R583 keeps the original header/body attribution even when
      // log-only mode rewrites the request headers for downstream validation.
      let meteringAttribution:
        | {
            method: string
            name: string | null
            source: 'header' | 'body-fallback' | 'header-mismatch'
            mismatch: boolean
            headerMethod: string | null
            headerName: string | null
            bodyMethod: string | null
            bodyName: string | null
          }
        | undefined
      {
        const rawHeaderMethod = firstHeaderValue(req.headers['mcp-method'])?.trim() || null
        const rawHeaderName = firstHeaderValue(req.headers['mcp-name'])?.trim() || null
        const bodyObject =
          req.body && typeof req.body === 'object' && !Array.isArray(req.body)
            ? (req.body as { method?: unknown; id?: unknown; params?: { name?: unknown; uri?: unknown; taskId?: unknown; _meta?: Record<string, unknown> } })
            : null
        const bodyMethod = bodyObject && typeof bodyObject.method === 'string' ? bodyObject.method : null
        // SEP-2243/SEP-2663/SEP-3415 standard-header name mapping (same table as
        // the SDK): only these methods require Mcp-Name; extension methods such
        // as skills/get keep it optional unless a header is sent.
        const mcpNameFields: Record<string, 'name' | 'uri' | 'taskId'> = {
          'tools/call': 'name',
          'prompts/get': 'name',
          'resources/read': 'uri',
          'tasks/get': 'taskId',
          'tasks/update': 'taskId',
          'tasks/cancel': 'taskId',
          'events/poll': 'name',
          'events/stream': 'name',
          'events/subscribe': 'name',
          'events/unsubscribe': 'name',
        }
        const nameField = bodyMethod && Object.prototype.hasOwnProperty.call(mcpNameFields, bodyMethod)
          ? mcpNameFields[bodyMethod]
          : null
        const paramsObject = bodyObject && bodyObject.params && typeof bodyObject.params === 'object' ? bodyObject.params : null
        const mappedName = nameField && paramsObject && typeof paramsObject[nameField] === 'string'
          ? (paramsObject[nameField] as string)
          : null
        const bodyName =
          mappedName ??
          (paramsObject
            ? typeof paramsObject.name === 'string'
              ? paramsObject.name
              : typeof paramsObject.uri === 'string'
                ? paramsObject.uri
                : null
            : null)
        const methodMismatch = rawHeaderMethod !== null && bodyMethod !== null && rawHeaderMethod !== bodyMethod
        const nameMismatch = rawHeaderName !== null && bodyName !== null && rawHeaderName !== bodyName
        // R601: modern 2026-07-28 requests must carry Mcp-Method and, when the
        // standard-header table maps a name field, Mcp-Name. Missing required
        // headers fail closed like a present-header mismatch in the default
        // error mode; legacy clients that omit both headers keep their
        // body-fallback path.
        const modernRequest = requestIsModern === true
        const missingMethodHeader = modernRequest && rawHeaderMethod === null && bodyMethod !== null
        const missingNameHeader = modernRequest && rawHeaderName === null && mappedName !== null
        const missingRequiredHeaders = missingMethodHeader || missingNameHeader
        const methodMismatchEffective = methodMismatch || missingMethodHeader
        const nameMismatchEffective = nameMismatch || missingNameHeader
        const mismatch = methodMismatchEffective || nameMismatchEffective
        const rawClientInfo = bodyObject?.params?._meta?.['io.modelcontextprotocol/clientInfo']
        const clientInfoName =
          rawClientInfo && typeof rawClientInfo === 'object' && typeof (rawClientInfo as { name?: unknown }).name === 'string'
            ? (rawClientInfo as { name: string }).name.trim()
            : null
        const clientName = (
          clientInfoName ||
          firstHeaderValue(req.headers['user-agent'])?.trim() ||
          caller.label ||
          'unknown'
        ).slice(0, 120)
        const hasHeaders = rawHeaderMethod !== null || rawHeaderName !== null
        meteringAttribution = {
          method: rawHeaderMethod ?? bodyMethod ?? 'unknown',
          name: rawHeaderName ?? bodyName ?? null,
          source: mismatch ? 'header-mismatch' : hasHeaders ? 'header' : 'body-fallback',
          mismatch,
          headerMethod: rawHeaderMethod,
          headerName: rawHeaderName,
          bodyMethod,
          bodyName,
        }
        if (mismatch) {
          const safeHeaderMethod = rawHeaderMethod ? rawHeaderMethod.slice(0, 200) : null
          const safeBodyMethod = bodyMethod ? bodyMethod.slice(0, 200) : null
          const safeHeaderName = rawHeaderName ? rawHeaderName.slice(0, 200) : null
          const safeBodyName = bodyName ? bodyName.slice(0, 200) : null
          const missingLabels = [
            missingMethodHeader ? 'Mcp-Method' : null,
            missingNameHeader ? 'Mcp-Name' : null,
          ].filter((label): label is string => label !== null)
          const headerRuntime = await resolveHeaderMismatchRuntime(Date.now())
          const logOnlyMismatch = headerRuntime.mode === 'log-only'
          recordHeaderCompatibility({
            client: clientName,
            hasHeaders,
            mismatch: true,
            method: bodyMethod,
            tool: bodyName,
            methodMismatch: methodMismatchEffective,
            nameMismatch: nameMismatchEffective,
            logOnlyAllowed: logOnlyMismatch,
            rejected: !logOnlyMismatch,
          })
          writeStructuredLog({
            level: 'warning',
            msg: `mcp header/body mismatch${missingLabels.length > 0 ? ` (missing required ${missingLabels.join('/')})` : ''}${logOnlyMismatch ? ' (log-only: allowed)' : ''}: Mcp-Method header=${safeHeaderMethod ?? 'absent'} body=${safeBodyMethod ?? 'absent'} Mcp-Name header=${safeHeaderName ?? 'absent'} body=${safeBodyName ?? 'absent'}`,
            method: safeBodyMethod ?? 'mcp',
            tool: safeBodyName ?? undefined,
          })
          if (logOnlyMismatch) {
            // The warning keeps both original values; downstream SDK validation
            // and metering see the JSON-RPC body values so the request can pass.
            if (bodyMethod !== null && rawHeaderMethod !== bodyMethod) {
              req.headers['mcp-method'] = bodyMethod
            }
            if (bodyName !== null && rawHeaderName !== bodyName) {
              req.headers['mcp-name'] = bodyName
            }
          } else {
            const missingSuffix = missingRequiredHeaders
              ? missingLabels.length === 1
                ? ` Missing required ${missingLabels[0]} header for 2026-07-28 requests.`
                : ` Missing required headers for 2026-07-28 requests: ${missingLabels.join(', ')}.`
              : ''
            res
              .status(400)
              .setHeader('Content-Type', 'application/json; charset=utf-8')
              .setHeader('Cache-Control', 'no-store')
              .json({
                jsonrpc: '2.0',
                id: bodyObject && 'id' in bodyObject ? bodyObject.id ?? null : null,
                error: {
                  code: -32020,
                  message: `Header mismatch${missingLabels.length > 0 ? ` (${missingLabels.join(', ')})` : ''}: Mcp-Method header=${safeHeaderMethod ?? 'absent'} vs body method=${safeBodyMethod ?? 'absent'}; Mcp-Name header=${safeHeaderName ?? 'absent'} vs body name=${safeBodyName ?? 'absent'}. Headers must match the JSON-RPC body.${missingSuffix}`,
                  data: {
                    code: 'HEADER_MISMATCH',
                    mismatch: {
                      method: { header: safeHeaderMethod, body: safeBodyMethod },
                      name: { header: safeHeaderName, body: safeBodyName },
                    },
                    ...(missingRequiredHeaders
                      ? {
                          missing: { method: missingMethodHeader, name: missingNameHeader },
                          protocolVersion: '2026-07-28',
                        }
                      : {}),
                  },
                },
              })
            return
          }
        } else if (bodyMethod !== null) {
          recordHeaderCompatibility({
            client: clientName,
            hasHeaders,
            mismatch: false,
            method: bodyMethod,
            tool: bodyName,
          })
        }
      }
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
      // R548: SEP-2792 per-request user language, opt-in behind MCP_USER_LANGUAGE=on.
      // With the flag off this keeps the old ?lang=/Accept-Language resolver unchanged.
      const userLanguageOn = stores.config.mcpUserLanguage === true
      const userLanguageResolved = resolveRequestUserLanguage({
        enabled: userLanguageOn,
        body: req.body,
        acceptLanguage: req.header('accept-language'),
      })
      if (userLanguageOn && userLanguageResolved.warning) {
        writeStructuredLog({ level: 'warning', msg: userLanguageResolved.warning, method: 'mcp' })
      }
      const requestLang = userLanguageOn
        ? userLanguageResolved.lang
        : resolveMcpLang(req.query.lang, req.header('accept-language'))
      const requestScopedBase = (cancelSignal?: AbortSignal) => ({
        sessionId,
        usageSessionId,
        agent: agentLabel,
        lang: requestLang,
        ...(userLanguageOn
          ? { userLanguage: { enabled: true, lang: userLanguageResolved.lang, requested: userLanguageResolved.requested, source: userLanguageResolved.source } }
          : {}),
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
        mcpMethodHeader: firstHeaderValue(req.headers['mcp-method'])?.trim() || null,
        mcpNameHeader: firstHeaderValue(req.headers['mcp-name'])?.trim() || null,
        ...(meteringAttribution ? { mcpMeteringAttribution: meteringAttribution } : {}),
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
          teamMemoryRole: caller.scopes.includes('admin') ? 'admin' : caller.scopes.includes('memory:write') ? 'contributor' : 'viewer',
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
          onAgentLimitDenied: (info: any) => {
            hub.publish('agents_updated', { action: 'limit_exceeded', ...info })
          },
          // R125: surface the tools/call limit as HTTP 429 + Retry-After. The
          // callback reads the per-exchange state, so a cached legacy session
          // reports the limit on the request that actually hit it.
          onRateLimited: (info: any) => {
            const current = mcpExchangeStorage.getStore() ?? exchange
            current.rateLimitRetryAfterSec = Math.max(current.rateLimitRetryAfterSec ?? 0, info.retryAfterSeconds)
          },
          // R210: surface a per-token period budget refusal as HTTP 429 + Retry-After.
          onTokenBudgetExceeded: (info: any) => {
            const current = mcpExchangeStorage.getStore() ?? exchange
            current.tokenBudgetRetryAfterSec = Math.max(current.tokenBudgetRetryAfterSec ?? 0, info.retryAfterSeconds)
          },
          skipToolsDigest,
          clientRootsRegistry,
          resourceSubscriptionMode: requestIsModern ? 'modern' : 'legacy',
          onResourceUpdated: (uri: any) => {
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
          authorizeWrite: (tool: any) => {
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
            onerror: (error: any) => {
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
          onsessionclosed: (closedId: any) => closeLegacySession(closedId),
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
        } catch (error: any) {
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
      if (userLanguageOn) {
        res.setHeader('Content-Language', userLanguageResolved.lang)
        res.append('Vary', 'Accept-Language')
      }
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
        existing.ownerKey = existing.ownerKey ?? ownerKey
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
          ownerKey,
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
          const safe = redactProgressNotificationLine(line, redactChunk)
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
    } catch (error: any) {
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
    pruneExternalSessions(externalMcpSessions, now, { ttlMs: stores.config.ownerSessionTtlMs })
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
        ownerLimits: {
          limitPerOwner: stores.config.ownerSessionLimit,
          sessionTtlMs: stores.config.ownerSessionTtlMs,
          httpSessionTtlMs: 5 * 60_000,
          hard: stores.config.ownerLimitsHard,
          globalLimit: stores.config.externalMcpSessionsMax,
        },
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
      const caller = (req as unknown as Request & { caller: AuthenticatedCaller }).caller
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
    } catch (error: any) {
      res.status(500).json({ error: describeError(error) })
    }
  })

  app.get('/api/mcp/profiles', requireScope('traces:read'), requireAdminScope, async (req, res) => {
    try {
      const stdioEntryPath = stdioEntry()
      const publicBaseUrl = requestBaseUrl(req)
      const { renderHostConfig } = await import('../route-helpers-r567.js')
      const mcpHttpBaseUrl = `${publicBaseUrl.replace(/\/+$/, '')}/mcp`

      const extraBridgeToolCount = stores.bridge
        .listCached()
        .filter((srv: any) => srv.enabled && srv.exposeNativeTools && srv.pinStatus !== 'drift_detected')
        .reduce((sum: any, srv: any) => sum + srv.tools.length, 0)

      const profiles = MCP_CLIENT_PROFILES.map((profile: any) => {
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
        toolGroups: TOOL_GROUPS.map((g: any) => ({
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
          ttlMs: (hint as any).ttlMs,
          cacheScope: (hint as any).cacheScope,
        })),
        extraBridgeToolCount,
        cursorToolLimit: CURSOR_TOOL_LIMIT,
        estimatedTokensPerToolSchema: ESTIMATED_TOKENS_PER_TOOL_SCHEMA,
        mcpHttpBaseUrl,
        stdioEntryPath,
      })
    } catch (error: any) {
      sendRedactedJson(res, 500, { error: describeError(error) })
    }
  })

  // R461: profile tool cost from the measured tools/list report. The current
  // profile is the MCP profile bound to the caller's token or agent, if any.
  app.get('/api/health-cost/profiles', requireScope('traces:read'), async (req, res) => {
    try {
      const caller = (req as unknown as Request & { caller?: AuthenticatedCaller }).caller
      let currentProfile: string | null = caller?.mcpProfile ?? null
      if (!currentProfile && caller?.tokenId) {
        try {
          const record = (await stores.tokens.list()).find((token: any) => token.id === caller.tokenId)
          currentProfile = record?.mcpProfile ?? null
        } catch {
          currentProfile = null
        }
      }
      sendRedactedJson(res, 200, {
        ...readProfileTokenCostArtifact(),
        currentProfile,
      })
    } catch (error: any) {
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
        } catch (error: any) {
          const message = error instanceof Error ? error.message : String(error)
          const isRepo = await stores.git.isRepo().catch(() => false)
          unavailable(message.includes('NOT_A_GIT_REPO') || !isRepo ? 'not-a-git-repo' : 'changed-since-failed')
          return
        }
      }

      const settled = await Promise.allSettled(
        CODE_HEALTH_ACTIONS.map(async (action: any) =>
          ((await __lazy568e_0()).analyzeCodeHealth)(stores.config.workspaceDir, {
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
    } catch (error: any) {
      sendRedactedJson(res, 500, { error: describeError(error) })
    }
  })

  // --- Overview & Diagnostics ---
  app.get('/api/overview', requireScope('traces:read'), async (req, res) => {
    res.locals.dashboardTiming = observeDashboardRead(res, '/api/overview', { started: res.locals.requestStarted })
    try {
      const caller = (req as unknown as Request & { caller: AuthenticatedCaller }).caller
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
        ? allPendingApprovals.filter((a: any) => ownSessionIds.has(a.sessionId))
        : allPendingApprovals
      const reflections = ownSessionIds
        ? allReflections.filter((r: any) => ownSessionIds.has(r.sessionId))
        : allReflections
      // R198: a non-operator sees only sessions, tasks and handovers tied to
      // its own session ids; operator-wide counts (secrets, tokens, sources,
      // evals, handovers) are hidden, not just filtered.
      const handoverCount = ownSessionIds
        ? handovers.sessionIds.filter((id: any) => ownSessionIds.has(id)).length
        : handovers.sessionIds.length
      const { counts: visibleTaskCounts, openTasks } = operatorTasks ?? await stores.tasks.overview(ownSessionIds)

      const defaultProvider = inferenceState
        ? (inferenceState.providers.find((p: any) => p.id === inferenceState.defaultProviderId) ??
          inferenceState.providers[0] ??
          null)
        : null

      const stdioEntryPath = stdioEntry()
      const publicBaseUrl = requestBaseUrl(req)
      const { renderHostConfig } = await import('../route-helpers-r567.js')

      const overviewBody = {
        caller,
        geminiConfigured: operator ? ((await __lazy_5()).isGeminiConfigured)() : false,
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
        totalTools: new Set(TOOL_GROUPS.flatMap((g: any) => g.tools)).size,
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
              ? Math.round((evalResults.filter((r: any) => r.passed).length / evalResults.length) * 100)
              : null,
          graphEdges: graphEdges.length,
          sources: operator ? sources.length : 0,
          secrets: inferenceState?.availableSecrets.length ?? 0,
          tokens: operator ? tokens.filter((t: any) => t.active).length : 0,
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
    } catch (error: any) {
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
    } catch (error: any) {
      sendRedactedJson(res, 500, { error: describeError(error) })
    }
  })

  // --- Dojo & Agent Runs + Direct MCP Tool Tester ---
  app.get('/api/runs', requireScope('traces:read'), async (req, res) => {
    const history = await stores.runs.list(60, ownerAccessFor(req), 'history')
    const runs = history.map((run: any) => isLegacySwarmSimulation(run) ? { ...run, metricSource: 'simulation' } : run)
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
    const snapshots = allSnapshots.filter((s: any) => s.runId === run.id || s.sessionId === run.sessionId)
    const evalRuns = allEvalResults.filter((er: any) => er.runId === run.id || er.sessionId === run.sessionId)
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
        const hit = await ((await __lazy568c_0()).resolvePromptSkill)(stores, runPayload)
        if (hit) {
          runPayload.skillSlug = hit.slug
          runPayload.skillVersion = hit.version
        }
      }
      const caller = (req as unknown as Request & { caller: AuthenticatedCaller }).caller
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
    } catch (error: any) {
      if (error instanceof RunAdmissionError) {
        const status = { AGENT_NOT_FOUND: 404, AGENT_DISABLED: 403, AGENT_LIMIT_EXCEEDED: 429, AGENT_USAGE_UNAVAILABLE: 503 }
        sendRedactedJson(res, (status as Record<string, number>)[error.code], { error: error.code, code: error.code, resetsAt: error.resetsAt })
        return
      }
      sendRedactedJson(res, 500, { error: describeError(error) })
    }
  })

  app.post('/api/runs/:id/cancel', requireScope('admin'), requireOperatorRole, async (req, res) => {
    try {
      const updated = await runner.requestCancel(req.params.id!)
      sendRedactedJson(res, 200, { run: updated })
    } catch (error: any) {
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
        await batchRunner.getActiveBatchesCount(),
      )
      sendRedactedJson(res, 200, { governor: telemetry })
    } catch (error: any) {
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
        await batchRunner.getActiveBatchesCount(),
      )
      await recordConfigAudit(req, {
        category: 'limit',
        action: 'update',
        target: 'resource-governor.config',
        before: null,
        after: parsed.data,
      })
      hub.publish('batch_updated', { action: 'governor_updated', effectiveLimit: telemetry.effectiveConcurrencyLimit })
      sendRedactedJson(res, 200, { governor: telemetry, runnerConcurrency: runner.getConcurrencyStatus() })
    } catch (error: any) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.get('/api/dojo/auto-scale', requireScope('traces:read'), requireOperatorRole, async (_req, res) => {
    try {
      const telemetry = await stores.resourceGovernor.evaluate(
        stores.runs,
        stores.traces,
        await batchRunner.getActiveBatchesCount(),
      )
      sendRedactedJson(res, 200, {
        governor: telemetry,
        runnerConcurrency: runner.getConcurrencyStatus(),
      })
    } catch (error: any) {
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
        await batchRunner.getActiveBatchesCount(),
      )
      hub.publish('batch_updated', { action: 'governor_updated', effectiveLimit: telemetry.effectiveConcurrencyLimit })
      sendRedactedJson(res, 200, {
        governor: telemetry,
        runnerConcurrency: runner.getConcurrencyStatus(),
      })
    } catch (error: any) {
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
        await batchRunner.getActiveBatchesCount(),
        parsed.data,
      )
      sendRedactedJson(res, 200, {
        governor: telemetry,
        runnerConcurrency: runner.getConcurrencyStatus(),
      })
    } catch (error: any) {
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
        await batchRunner.getActiveBatchesCount(),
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
    } catch (error: any) {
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
      const caller = (req as unknown as Request & { caller: AuthenticatedCaller }).caller
      const batch = await batchRunner.createBatch({
        ...parsed.data,
        createdBy: caller.label,
      })
      sendRedactedJson(res, 201, { batch })
    } catch (error: any) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.post('/api/batches/:id/start', requireScope('admin'), requireOperatorRole, async (req, res) => {
    try {
      const batch = await batchRunner.startBatch(req.params.id!)
      sendRedactedJson(res, 200, { batch })
    } catch (error: any) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.post('/api/batches/:id/cancel', requireScope('admin'), requireOperatorRole, async (req, res) => {
    try {
      const batch = await batchRunner.cancelBatch(req.params.id!)
      sendRedactedJson(res, 200, { batch })
    } catch (error: any) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.post('/api/batches/:id/retry', requireScope('admin'), requireOperatorRole, async (req, res) => {
    try {
      const batch = await batchRunner.retryFailed(req.params.id!)
      sendRedactedJson(res, 200, { batch })
    } catch (error: any) {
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
    } catch (error: any) {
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
    const caller = (req as unknown as Request & { caller: AuthenticatedCaller }).caller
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
        onApprovalRequired: (approvalId: any, tool: any, reason: any) => {
          hub.publish('approval_updated', { approvalId, tool, status: 'pending', reason })
        },
      })
      await server.connect(serverTransport)
      closeServer = () => server.close()
      client = await createMcpClient({ name: 'operator-tool-bench', version: '0.2.0' })
      await client!.connect(clientTransport)

      const started = Date.now()
      const result = await client!.callTool({
        name: parsed.data.tool,
        arguments: parsed.data.args,
      })
      const text = Array.isArray(result.content)
        ? result.content.map((c) => (typeof c === 'object' && c && 'text' in c ? indentCompactJson(String(c.text)) : '')).join('\n')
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
    } catch (error: any) {
      sendConsoleMcpError(res, error, 500)
    } finally {
      await client?.close().catch(() => undefined)
      await closeServer?.().catch(() => undefined)
    }
  })
}
