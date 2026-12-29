/* R569: route group moved out of server.ts; registered during app creation. */
import type { Express } from 'express'
import type { Request, Response, RequestHandler, NextFunction } from 'express'
import type { McpProfileId as McpProfileId } from '../../../agent-env-mcp-server/src/tools/env.js'

export interface R569Deps {
  app?: Express
  MCP_PROFILE_IDS: any
  describeError: any
  loadContractTools: any
  requestBaseUrl: any
  requireAdminScope: any
  requireAnyScope: any
  requireOperatorRole: any
  requireScope: any
  sendRedactedJson: any
  stores: import('../../../agent-env-mcp-server/src/runtime.js').UnifiedStores
  z: typeof import('zod').z
}

export function register(app: Express, deps: R569Deps): void {
  const {
    MCP_PROFILE_IDS,
    describeError,
    loadContractTools,
    requestBaseUrl,
    requireAdminScope,
    requireAnyScope,
    requireOperatorRole,
    requireScope,
    sendRedactedJson,
    stores,
    z,
  } = deps

  app.get('/api/operator/schema-contract', requireScope('traces:read'), requireAdminScope, async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    const includeToolSchemas = req.query.includeToolSchemas === 'true' || req.query.includeToolSchemas === '1'
    const includeStoreAudit = req.query.includeStoreAudit !== 'false' && req.query.includeStoreAudit !== '0'
    try {
      const { buildApiContractDocument } = await import('../route-helpers-r566.js')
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
    } catch (error: any) {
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
      const { buildApiContractDocument, diffApiContracts } = await import('../route-helpers-r566.js')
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
    } catch (error: any) {
      sendRedactedJson(res, 500, { ok: false, error: describeError(error) })
    }
  })

  app.get('/api/operator/host-setup', requireAnyScope(['skills:read', 'memory:read']), async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    const { generateHostSetupSnippet, listSupportedSetupHosts } = await import('../route-helpers-r566.js')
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

  app.post('/api/operator/host-setup/verify', requireAnyScope(['skills:read', 'memory:read']), async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    const { validateHostClientConfig } = await import('../route-helpers-r566.js')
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
}
