import type { Express, RequestHandler, Response } from 'express'
import { z } from 'zod'

import type { UnifiedStores } from '../../agent-env-mcp-server/src/runtime.js'
import { PathError, resolveInsideReal } from '../../agent-env-mcp-server/src/lib/fsx.js'
import type { ProfessionalWorkflowDomain } from '../../agent-env-mcp-server/src/lib/professional-workflows.js'
import { describeError } from '../../agent-env-mcp-server/src/lib/result.js'
import type { Scope } from '../../agent-env-mcp-server/src/store/tokens.js'
import {
  extendedBrowserEnabled,
  extendedReportsEnabled,
  extendedVerifyEnabled,
  extendedWorkflowsEnabled,
} from './consolidated-features.js'

interface ConsolidatedRouteDeps {
  stores: UnifiedStores
  requireScope: (scope: Scope) => RequestHandler
  requireOperatorRole: RequestHandler
  sendRedactedJson: (res: Response, status: number, payload: unknown) => void
}

const WORKFLOW_DOMAINS = [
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
] as const

// R562: heavy verification and workflow catalog modules load only inside their routes.
let verificationModulePromise: Promise<typeof import('../../agent-env-mcp-server/src/tools/verification.js')> | null = null
const loadVerificationModule = (): Promise<typeof import('../../agent-env-mcp-server/src/tools/verification.js')> =>
  (verificationModulePromise ??= import('../../agent-env-mcp-server/src/tools/verification.js'))
let professionalWorkflowsModulePromise: Promise<typeof import('../../agent-env-mcp-server/src/lib/professional-workflows.js')> | null = null
const loadProfessionalWorkflowsModule = (): Promise<typeof import('../../agent-env-mcp-server/src/lib/professional-workflows.js')> =>
  (professionalWorkflowsModulePromise ??= import('../../agent-env-mcp-server/src/lib/professional-workflows.js'))

async function insideWorkspace(workspaceDir: string, value: string | undefined): Promise<string | null> {
  if (!value?.trim()) return workspaceDir
  try {
    return await resolveInsideReal(workspaceDir, value.trim())
  } catch (error) {
    if (error instanceof PathError) return null
    return null
  }
}

/**
 * Registers optional REST routes for the capabilities consolidated from
 * `nightly`. A route exists only when its feature flag is on; by default the
 * API surface and the MCP tool list stay exactly as they were on main.
 */
export function registerConsolidatedRoutes(app: Express, deps: ConsolidatedRouteDeps): void {
  const { stores, requireScope, requireOperatorRole, sendRedactedJson } = deps

  if (extendedBrowserEnabled()) {
    app.get('/api/browser/baselines', requireScope('traces:read'), async (_req, res) => {
      try {
        const baselines = await stores.browserSessions.listVisualBaselines()
        sendRedactedJson(res, 200, { count: baselines.length, baselines })
      } catch (error) {
        sendRedactedJson(res, 400, { error: describeError(error) })
      }
    })

    app.post('/api/browser/sessions/:id/visual-baseline', requireScope('admin'), requireOperatorRole, async (req, res) => {
      const schema = z.object({ name: z.string().trim().min(1).max(80) })
      const parsed = schema.safeParse(req.body ?? {})
      if (!parsed.success) {
        sendRedactedJson(res, 400, { error: 'A baseline name (name) is required.' })
        return
      }
      try {
        const baseline = await stores.browserSessions.saveVisualBaseline(req.params.id!, parsed.data)
        sendRedactedJson(res, 201, { baseline })
      } catch (error) {
        sendRedactedJson(res, 400, { error: describeError(error) })
      }
    })

    app.post('/api/browser/sessions/:id/visual-diff', requireScope('admin'), requireOperatorRole, async (req, res) => {
      const schema = z.object({
        name: z.string().trim().min(1).max(80),
        maxDiffPercent: z.number().min(0).max(100).default(1.0),
        pixelTolerance: z.number().int().min(0).max(128).default(14),
        includeImages: z.boolean().default(true),
      })
      const parsed = schema.safeParse(req.body ?? {})
      if (!parsed.success) {
        sendRedactedJson(res, 400, { error: 'Provide a valid baseline name and diff parameters.' })
        return
      }
      try {
        const report = await stores.browserSessions.diffAgainstBaseline(req.params.id!, parsed.data)
        sendRedactedJson(res, 200, { report })
      } catch (error) {
        sendRedactedJson(res, 400, { error: describeError(error) })
      }
    })

    app.delete('/api/browser/baselines/:name', requireScope('admin'), requireOperatorRole, async (req, res) => {
      try {
        const outcome = await stores.browserSessions.deleteVisualBaseline(req.params.name!)
        sendRedactedJson(res, outcome.deleted ? 200 : 404, outcome)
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
  }

  if (extendedVerifyEnabled()) {
    app.post('/api/verification/gate', requireScope('admin'), requireOperatorRole, async (req, res) => {
      const schema = z.object({
        runTypecheck: z.boolean().default(true),
        runBuild: z.boolean().default(false),
        runSecurity: z.boolean().default(true),
        runDiff: z.boolean().default(true),
        targetDir: z.string().max(240).optional(),
        httpUrl: z.string().url().max(2000).optional(),
        browserUrl: z.string().url().max(2000).optional(),
        expectedText: z.string().max(400).optional(),
      })
      const parsed = schema.safeParse(req.body ?? {})
      if (!parsed.success) {
        sendRedactedJson(res, 400, { error: parsed.error.issues[0]?.message ?? 'Invalid verification gate parameters.' })
        return
      }
      const target = await insideWorkspace(stores.config.workspaceDir, parsed.data.targetDir)
      if (!target) {
        sendRedactedJson(res, 400, { error: 'targetDir must stay inside the workspace.' })
        return
      }
      try {
        const { runMasterWorkGate } = await loadVerificationModule()
        const report = await runMasterWorkGate(
          { config: stores.config, browserSessions: stores.browserSessions },
          parsed.data,
        )
        sendRedactedJson(res, 200, { report })
      } catch (error) {
        sendRedactedJson(res, 400, { error: describeError(error) })
      }
    })

    app.post('/api/verification/http', requireScope('admin'), requireOperatorRole, async (req, res) => {
      const schema = z.object({
        url: z.string().url().max(2000),
        method: z.enum(['GET', 'HEAD', 'POST']).default('GET'),
        expectedStatus: z.number().int().min(100).max(599).default(200),
        maxLatencyMs: z.number().int().min(100).max(30_000).default(5000),
        containsText: z.string().max(400).optional(),
        jsonFields: z.array(z.string().max(120)).max(20).optional(),
      })
      const parsed = schema.safeParse(req.body ?? {})
      if (!parsed.success) {
        sendRedactedJson(res, 400, { error: parsed.error.issues[0]?.message ?? 'Invalid HTTP contract parameters.' })
        return
      }
      try {
        const { runHttpContractVerification } = await loadVerificationModule()
        const report = await runHttpContractVerification(parsed.data)
        sendRedactedJson(res, 200, { report })
      } catch (error) {
        sendRedactedJson(res, 400, { error: describeError(error) })
      }
    })

    app.post('/api/verification/browser-e2e', requireScope('admin'), requireOperatorRole, async (req, res) => {
      const schema = z.object({
        url: z.string().url().max(2000),
        expectedText: z.string().max(400).optional(),
        requiredSelectors: z.array(z.string().max(200)).max(10).optional(),
        checkResponsive: z.boolean().default(true),
        includeScreenshot: z.boolean().default(true),
      })
      const parsed = schema.safeParse(req.body ?? {})
      if (!parsed.success) {
        sendRedactedJson(res, 400, { error: parsed.error.issues[0]?.message ?? 'Invalid browser E2E parameters.' })
        return
      }
      try {
        const { runBrowserE2EVerification } = await loadVerificationModule()
        const report = await runBrowserE2EVerification(stores.browserSessions, stores.config, parsed.data)
        sendRedactedJson(res, 200, { report })
      } catch (error) {
        sendRedactedJson(res, 400, { error: describeError(error) })
      }
    })

    app.post('/api/verification/accessibility', requireScope('admin'), requireOperatorRole, async (req, res) => {
      const schema = z.object({ url: z.string().url().max(2000) })
      const parsed = schema.safeParse(req.body ?? {})
      if (!parsed.success) {
        sendRedactedJson(res, 400, { error: parsed.error.issues[0]?.message ?? 'Provide a valid URL.' })
        return
      }
      try {
        const { runAccessibilityAudit } = await loadVerificationModule()
        const report = await runAccessibilityAudit(stores.browserSessions, stores.config, parsed.data)
        sendRedactedJson(res, 200, { report })
      } catch (error) {
        sendRedactedJson(res, 400, { error: describeError(error) })
      }
    })

    app.post('/api/verification/security', requireScope('admin'), requireOperatorRole, async (req, res) => {
      const schema = z.object({ targetDir: z.string().max(240).optional() })
      const parsed = schema.safeParse(req.body ?? {})
      if (!parsed.success) {
        sendRedactedJson(res, 400, { error: parsed.error.issues[0]?.message ?? 'Invalid security scan parameters.' })
        return
      }
      const target = await insideWorkspace(stores.config.workspaceDir, parsed.data.targetDir)
      if (!target) {
        sendRedactedJson(res, 400, { error: 'targetDir must stay inside the workspace.' })
        return
      }
      try {
        const { runSecurityStaticVerification } = await loadVerificationModule()
        const report = await runSecurityStaticVerification(stores.config.workspaceDir, { targetDir: parsed.data.targetDir })
        sendRedactedJson(res, 200, { report })
      } catch (error) {
        sendRedactedJson(res, 400, { error: describeError(error) })
      }
    })

    app.post('/api/verification/repo-hygiene', requireScope('admin'), requireOperatorRole, async (_req, res) => {
      try {
        const { runRepoSecretsAndHygieneAudit } = await loadVerificationModule()
        const report = await runRepoSecretsAndHygieneAudit(stores.config.workspaceDir)
        sendRedactedJson(res, 200, { report })
      } catch (error) {
        sendRedactedJson(res, 400, { error: describeError(error) })
      }
    })

    app.post('/api/verification/tests', requireScope('admin'), requireOperatorRole, async (req, res) => {
      const schema = z.object({
        runner: z.enum(['npm_test', 'vitest', 'node_test', 'tsx_file']).default('npm_test'),
        testFile: z.string().max(300).optional(),
      })
      const parsed = schema.safeParse(req.body ?? {})
      if (!parsed.success) {
        sendRedactedJson(res, 400, { error: parsed.error.issues[0]?.message ?? 'Invalid test runner parameters.' })
        return
      }
      try {
        if (parsed.data.runner === 'tsx_file' && parsed.data.testFile) {
          await insideWorkspace(stores.config.workspaceDir, parsed.data.testFile)
        }
        const { runSafeTestSuiteVerification } = await loadVerificationModule()
        const report = await runSafeTestSuiteVerification(stores.config.workspaceDir, parsed.data)
        sendRedactedJson(res, 200, { report })
      } catch (error) {
        sendRedactedJson(res, 400, { error: describeError(error) })
      }
    })

    app.post('/api/verification/build', requireScope('admin'), requireOperatorRole, async (req, res) => {
      const schema = z.object({ timeoutMs: z.number().int().min(5000).max(120_000).optional() })
      const parsed = schema.safeParse(req.body ?? {})
      if (!parsed.success) {
        sendRedactedJson(res, 400, { error: parsed.error.issues[0]?.message ?? 'Invalid build parameters.' })
        return
      }
      try {
        const { runBuildVerification } = await loadVerificationModule()
        const report = await runBuildVerification(stores.config.workspaceDir, parsed.data.timeoutMs)
        sendRedactedJson(res, 200, { report })
      } catch (error) {
        sendRedactedJson(res, 400, { error: describeError(error) })
      }
    })

    app.post('/api/verification/typecheck', requireScope('admin'), requireOperatorRole, async (req, res) => {
      const schema = z.object({ timeoutMs: z.number().int().min(5000).max(120_000).optional() })
      const parsed = schema.safeParse(req.body ?? {})
      if (!parsed.success) {
        sendRedactedJson(res, 400, { error: parsed.error.issues[0]?.message ?? 'Invalid typecheck parameters.' })
        return
      }
      try {
        const { runTypecheckVerification } = await loadVerificationModule()
        const report = await runTypecheckVerification(stores.config.workspaceDir, parsed.data.timeoutMs)
        sendRedactedJson(res, 200, { report })
      } catch (error) {
        sendRedactedJson(res, 400, { error: describeError(error) })
      }
    })
  }

  if (extendedWorkflowsEnabled()) {
    app.get('/api/workflows/catalog', requireScope('traces:read'), async (_req, res) => {
      const { PROFESSIONAL_WORKFLOW_CATALOG } = await loadProfessionalWorkflowsModule()
      const saved = await stores.workflows.list()
      sendRedactedJson(res, 200, {
        totalDomains: PROFESSIONAL_WORKFLOW_CATALOG.length,
        installedIds: saved.map((w) => w.id),
        catalog: PROFESSIONAL_WORKFLOW_CATALOG,
      })
    })

    app.post('/api/workflows/match', requireScope('traces:read'), requireOperatorRole, async (req, res) => {
      const schema = z.object({
        task: z.string().trim().min(2).max(2000),
        domain: z.enum(WORKFLOW_DOMAINS).default('all'),
        limit: z.number().int().min(1).max(12).default(4),
      })
      const parsed = schema.safeParse(req.body ?? {})
      if (!parsed.success) {
        sendRedactedJson(res, 400, { error: 'Describe the task (at least 2 characters) to match a workflow.' })
        return
      }
      const { matchProfessionalWorkflows, PROFESSIONAL_WORKFLOW_CATALOG } = await loadProfessionalWorkflowsModule()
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

    app.post('/api/workflows/catalog/install', requireScope('admin'), requireOperatorRole, async (req, res) => {
      const { PROFESSIONAL_WORKFLOW_CATALOG } = await loadProfessionalWorkflowsModule()
      const schema = z.object({
        templateId: z.string().trim().min(1).max(80),
        customName: z.string().max(120).optional(),
      })
      const parsed = schema.safeParse(req.body ?? {})
      if (!parsed.success) {
        sendRedactedJson(res, 400, { error: 'templateId is required.' })
        return
      }
      const template = PROFESSIONAL_WORKFLOW_CATALOG.find((w) => w.id === parsed.data.templateId)
      if (!template) {
        sendRedactedJson(res, 404, { error: 'Workflow template not found.' })
        return
      }
      try {
        const caller = (req as unknown as { caller?: { label?: string } }).caller
        const workflow = await stores.workflows.save({
          id: template.id,
          name: parsed.data.customName?.trim() || template.name,
          description: template.description,
          tags: template.tags,
          steps: template.steps,
          author: caller?.label ?? 'operator',
        })
        sendRedactedJson(res, 201, { installed: true, workflow })
      } catch (error) {
        sendRedactedJson(res, 400, { error: describeError(error) })
      }
    })
  }

  if (extendedReportsEnabled()) {
    app.post('/api/cloudflare/export-report', requireScope('memory:read'), requireOperatorRole, async (req, res) => {
      const schema = z.object({
        format: z.enum(['pdf', 'csv', 'both']).default('pdf'),
        projectName: z.string().max(100).nullable().optional(),
        statusFilter: z.enum(['all', 'succeeded', 'failed', 'in_progress', 'canceled']).default('all'),
        environmentFilter: z.enum(['all', 'production', 'preview']).default('all'),
        searchQuery: z.string().max(200).default(''),
      })
      const parsed = schema.safeParse(req.body ?? {})
      if (!parsed.success) {
        sendRedactedJson(res, 400, { error: parsed.error.issues[0]?.message ?? 'Invalid Cloudflare report export parameters.' })
        return
      }
      try {
        const caller = (req as unknown as { caller?: { label?: string } }).caller
        const status = await stores.pages.getStatus(false)
        const localDeployments = await stores.pagesStore.list(undefined, 500)
        const projects = status.configured ? await stores.pages.listProjects().catch(() => []) : []
        const remoteDeployments: Awaited<ReturnType<typeof stores.pages.listDeployments>>['deployments'] = []
        if (status.configured) {
          const targetProj = parsed.data.projectName?.trim()
          try {
            if (targetProj) {
              remoteDeployments.push(...(await stores.pages.listDeployments(targetProj)).deployments)
            } else {
              const settled = await Promise.allSettled(projects.slice(0, 10).map((p) => stores.pages.listDeployments(p.name)))
              for (const item of settled) if (item.status === 'fulfilled') remoteDeployments.push(...item.value.deployments)
            }
          } catch {
            // Fall back to local deployment records when the remote API is unreachable.
          }
        }
        // R349: the PDF/CSV exporter is only needed on this route.
        const { generateCloudflarePagesStatisticsReport } = await import(
          '../../agent-env-mcp-server/src/cloudflare/report-export.js'
        )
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
        sendRedactedJson(res, 200, { report })
      } catch (error) {
        sendRedactedJson(res, 500, { error: describeError(error) })
      }
    })

    app.post('/api/optimization-journal/export-csv', requireScope('memory:read'), requireOperatorRole, async (req, res) => {
      const schema = z.object({ skillSlug: z.string().max(120).optional(), limit: z.number().int().min(1).max(500).default(200) })
      const parsed = schema.safeParse(req.body ?? {})
      if (!parsed.success) {
        sendRedactedJson(res, 400, { error: 'Invalid optimization journal export parameters.' })
        return
      }
      try {
        const records = await stores.optimizationJournal.list(parsed.data)
        const esc = (value: unknown) => `"${String(value ?? '').replace(/"/g, '""')}"`
        const header = ['id', 'skillSlug', 'category', 'title', 'author', 'latencyBeforeMs', 'latencyAfterMs', 'latencyDeltaPct', 'createdAt', 'metricSource']
        const rows = records.map((r) => [
          r.id, r.skillSlug, r.category, r.title, r.author,
          r.beforeAfterComparison.latencyBeforeMs, r.beforeAfterComparison.latencyAfterMs,
          r.beforeAfterComparison.latencyDeltaPct, r.createdAt, r.metricSource ?? 'recorded',
        ].map(esc).join(','))
        const csv = `\uFEFF${header.join(',')}\n${rows.join('\n')}\n`
        res.status(200).setHeader('Content-Type', 'text/csv; charset=utf-8').setHeader('Content-Disposition', 'attachment; filename="optimization-journal.csv"').setHeader('Cache-Control', 'no-store').send(csv)
      } catch (error) {
        sendRedactedJson(res, 500, { error: describeError(error) })
      }
    })

    app.post('/api/agents/efficiency/export-csv', requireScope('memory:read'), requireOperatorRole, async (_req, res) => {
      try {
        const report = stores.efficiencyHub.getOverviewReport()
        const esc = (value: unknown) => `"${String(value ?? '').replace(/"/g, '""')}"`
        const header = ['pillarId', 'name', 'invocations', 'tokensSaved', 'preventedFailures']
        const rows = report.auditPillars.map((p) => [
          p.id, p.title, p.usageCount, p.tokensSavedTotal, p.preventedFailuresTotal,
        ].map(esc).join(','))
        const csv = `\uFEFF${header.join(',')}\n${rows.join('\n')}\n`
        res.status(200).setHeader('Content-Type', 'text/csv; charset=utf-8').setHeader('Content-Disposition', 'attachment; filename="agent-efficiency-audit.csv"').setHeader('Cache-Control', 'no-store').send(csv)
      } catch (error) {
        sendRedactedJson(res, 500, { error: describeError(error) })
      }
    })
  }
}
