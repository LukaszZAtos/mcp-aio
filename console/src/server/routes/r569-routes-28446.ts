/* R569: route group moved out of server.ts; registered during app creation. */
import type { Express } from 'express'
import type { Request, Response, RequestHandler, NextFunction } from 'express'

export interface R569Deps {
  app?: Express
  describeError: any
  pluginScaffoldRequestSchema: any
  requireOperatorRole: any
  requireScope: any
  sendRedactedJson: any
  stores: import('../../../agent-env-mcp-server/src/runtime.js').UnifiedStores
}

export function register(app: Express, deps: R569Deps): void {
  const {
    describeError,
    pluginScaffoldRequestSchema,
    requireOperatorRole,
    requireScope,
    sendRedactedJson,
    stores,
  } = deps

  app.post('/api/mcp/plugin-scaffolder/generate', requireScope('traces:read'), requireOperatorRole, async (req, res) => {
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
    } catch (error: any) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.post('/api/mcp/plugin-scaffolder/materialize', requireScope('admin'), requireOperatorRole, async (req, res) => {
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
    } catch (error: any) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })
}
