/* R569: route group moved out of server.ts; registered during app creation. */
import type { Express } from 'express'
import type { Request, Response, RequestHandler, NextFunction } from 'express'

export interface R569Deps {
  app?: Express
  HostCliOpError: any
  autoUpdate: any
  autoUpdateConfig: any
  describeError: any
  hostCliLedger: any
  previewCronSchedule: any
  probeHostCli: any
  requireOperatorRole: any
  requireScope: any
  sendRedactedJson: any
  stores: import('../../../agent-env-mcp-server/src/runtime.js').UnifiedStores
  z: typeof import('zod').z
}

export function register(app: Express, deps: R569Deps): void {
  const {
    HostCliOpError,
    autoUpdate,
    autoUpdateConfig,
    describeError,
    hostCliLedger,
    previewCronSchedule,
    probeHostCli,
    requireOperatorRole,
    requireScope,
    sendRedactedJson,
    stores,
    z,
  } = deps

  app.get('/api/host/cli-ops', requireScope('memory:read'), async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    const parsedLimit = typeof req.query.limit === 'string' ? Number.parseInt(req.query.limit, 10) : 50
    const limit = Number.isFinite(parsedLimit) ? Math.max(1, Math.min(parsedLimit, 200)) : 50
    const operations = await hostCliLedger.listOperations(limit)
    sendRedactedJson(res, 200, { ok: true, count: operations.length, operations })
  })

  app.post('/api/host/cli-ops/plan', requireScope('admin'), requireOperatorRole, async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    const schema = z.object({
      tool: z.string().min(1).max(32),
      targetVersion: z.string().max(48).optional(),
      hostId: z.string().max(80).optional(),
      idempotencyKey: z.string().min(4).max(120).optional(),
      approvalSource: z.string().max(40).optional(),
    })
    const parsed = schema.safeParse(req.body)
    if (!parsed.success) {
      sendRedactedJson(res, 400, { ok: false, error: 'invalid-cli-op-request' })
      return
    }
    try {
      const record = await hostCliLedger.planOperation(parsed.data)
      sendRedactedJson(res, record.replayed ? 200 : 201, { ok: true, ...record })
    } catch (error: any) {
      if (error instanceof HostCliOpError) {
        sendRedactedJson(res, error.statusCode, { ok: false, error: error.message })
        return
      }
      sendRedactedJson(res, 500, { ok: false, error: describeError(error) })
    }
  })

  app.post('/api/host/cli-ops/:id/verify', requireScope('memory:read'), async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    const result = await hostCliLedger.verifyOperation(req.params.id!)
    if (!result) {
      sendRedactedJson(res, 404, { ok: false, error: 'cli-op-not-found' })
      return
    }
    sendRedactedJson(res, 200, { ok: true, ...result })
  })

  app.post('/api/schedules/preview', requireScope('memory:read'), (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    const schema = z.object({
      expression: z.string().min(5).max(100),
      count: z.number().int().min(1).max(25).optional(),
      fromIso: z.string().max(64).optional(),
      downtimeStartIso: z.string().max(64).optional(),
      downtimeEndIso: z.string().max(64).optional(),
      catchUpMissedRuns: z.boolean().optional(),
    })
    const parsed = schema.safeParse(req.body)
    if (!parsed.success) {
      sendRedactedJson(res, 400, { ok: false, error: 'invalid-schedule-preview-request' })
      return
    }
    const result = previewCronSchedule(parsed.data)
    sendRedactedJson(res, result.ok ? 200 : 400, result)
  })

  // --- Operator Quality: Secret-Free Export, Post-Update Check & Client Compatibility ---
  app.get('/api/operator/settings-export', requireScope('admin'), async (_req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    const { exportSanitizedSettings } = await import('../route-helpers-r566.js')
    const { listAllowedProjects } = await import('../route-helpers-r566.js')
    const [allowed, sources, tokens, updateState] = await Promise.all([
      listAllowedProjects(stores.config),
      stores.sources.list(),
      stores.tokens.list(),
      autoUpdateConfig.enabled ? autoUpdate.loadState() : Promise.resolve(null),
    ])
    const exported = exportSanitizedSettings({
      version: stores.config.version,
      config: stores.config,
      projects: allowed.projects,
      sources,
      tokens,
      autoUpdate: autoUpdateConfig.enabled
        ? {
            enabled: true,
            branch: autoUpdateConfig.branch,
            currentSha: updateState?.currentSha ?? null,
            lastResult: updateState?.lastResult ?? 'idle',
          }
        : { enabled: false },
    })
    sendRedactedJson(res, 200, exported)
  })

  app.get('/api/operator/post-update-check', requireScope('memory:read'), async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    const { runPostUpdateSelfDiagnostics } = await import('../route-helpers-r566.js')
    const includeHostCli = req.query.includeHostCli === '1' || req.query.includeHostCli === 'true'
    const updateState = autoUpdateConfig.enabled ? await autoUpdate.loadState() : null
    const report = await runPostUpdateSelfDiagnostics({
      version: stores.config.version,
      autoUpdate: updateState
        ? {
            currentSha: updateState.currentSha,
            previousSha: updateState.previousSha,
            lastResult: updateState.lastResult,
            failedAttempts: updateState.failedAttempts,
            updatedAt: updateState.updatedAt,
          }
        : null,
      checks: [
        {
          id: 'auto_update',
          label: 'Auto-update state',
          enabled: autoUpdateConfig.enabled,
          skipReason: 'Auto-update is disabled on this instance.',
          run: async () => ({
            ok: updateState?.lastResult !== 'failure' && updateState?.lastResult !== 'rollback',
            detail: `lastResult=${updateState?.lastResult ?? 'idle'} failedAttempts=${updateState?.failedAttempts ?? 0}`,
          }),
        },
        {
          id: 'skills_store',
          label: 'Skills store readable',
          run: async () => {
            const list = await stores.skills.list()
            return { ok: true, detail: `skills=${list.length}` }
          },
        },
        {
          id: 'sources_store',
          label: 'Catalog sources readable',
          run: async () => {
            const list = await stores.sources.list()
            return { ok: true, detail: `sources=${list.length}` }
          },
        },
        {
          id: 'memory_store',
          label: 'Memory store readable',
          run: async () => {
            const list = await stores.memory.list()
            return { ok: true, detail: `notes=${list.length}` }
          },
        },
        {
          id: 'tasks_store',
          label: 'Tasks store readable',
          run: async () => {
            const list = await stores.tasks.list()
            return { ok: true, detail: `tasks=${list.length}` }
          },
        },
        {
          id: 'workspace_projects',
          label: 'Workspace allowlist probe',
          run: async () => {
            const { listAllowedProjects } = await import('../route-helpers-r566.js')
            const allowed = await listAllowedProjects(stores.config)
            return { ok: allowed.projects.length > 0, detail: `projects=${allowed.projects.length}` }
          },
        },
        {
          id: 'host_cli',
          label: 'Host CLI probe',
          enabled: includeHostCli,
          run: async () => {
            const probe = await probeHostCli({ tools: ['node', 'git'] })
            const ok = probe.tools.every((t: any) => t.installed)
            return { ok, detail: probe.tools.map((t: any) => `${t.tool}=${t.installedVersion ?? 'missing'}`).join(', ') }
          },
        },
      ],
    })
    sendRedactedJson(res, 200, report)
  })

  app.get('/api/operator/client-compatibility', requireScope('memory:read'), async (_req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    const { buildClientCompatibilityReport } = await import('../route-helpers-r566.js')
    sendRedactedJson(res, 200, buildClientCompatibilityReport({ version: stores.config.version }))
  })
}
