/* R569: route group moved out of server.ts; registered during app creation. */
import type { Express } from 'express'
import type { Request, Response, RequestHandler, NextFunction } from 'express'
import type { CatalogProvider as CatalogProvider } from '../../../agent-env-mcp-server/src/lib/unified-catalog.js'
import type { UnifiedCatalogInput as UnifiedCatalogInput } from '../../../agent-env-mcp-server/src/lib/unified-catalog.js'

export interface R569Deps {
  app?: Express
  __lazy568_2: any
  basename: any
  describeError: any
  dirname: any
  externalMcpSessions: any
  hub: any
  mapTrainingCheckpointsForAuditReport: any
  probeHostCli: any
  readTextFile: any
  recordConfigAudit: any
  requireAdminScope: any
  requireAnyScope: any
  requireOperatorRole: any
  requireScope: any
  resolveInsideReal: any
  sendRedactedJson: any
  stores: import('../../../agent-env-mcp-server/src/runtime.js').UnifiedStores
  walk: any
  z: typeof import('zod').z
}

export function register(app: Express, deps: R569Deps): void {
  const {
    __lazy568_2,
    basename,
    describeError,
    dirname,
    externalMcpSessions,
    hub,
    mapTrainingCheckpointsForAuditReport,
    probeHostCli,
    readTextFile,
    recordConfigAudit,
    requireAdminScope,
    requireAnyScope,
    requireOperatorRole,
    requireScope,
    resolveInsideReal,
    sendRedactedJson,
    stores,
    walk,
    z,
  } = deps

  app.get('/api/dojo/session-report/history', requireScope('traces:read'), requireOperatorRole, async (_req, res) => {
    try {
      const history = await stores.coordinationHub.listSessionReportExportHistory()
      sendRedactedJson(res, 200, { history })
    } catch (error: any) {
      sendRedactedJson(res, 500, { error: describeError(error) })
    }
  })

  app.post('/api/dojo/session-report/export', requireScope('traces:read'), requireOperatorRole, async (req, res) => {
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
    } catch (error: any) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.get('/api/dojo/session-report/download/:runId', requireScope('traces:read'), requireOperatorRole, async (req, res) => {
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
    } catch (error: any) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  // --- MCP Fleet Overview (Active Server Connections, Tool Call Success Rates & Avg Latency per Tool) ---
  app.get('/api/mcp/fleet-overview', requireScope('traces:read'), requireAdminScope, async (_req, res) => {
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
    } catch (error: any) {
      sendRedactedJson(res, 500, { error: describeError(error) })
    }
  })

  app.post('/api/mcp/fleet-overview/probe', requireScope('traces:read'), requireOperatorRole, async (req, res) => {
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
    } catch (error: any) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.post('/api/mcp/fleet-overview/heartbeat-poll', requireScope('traces:read'), requireOperatorRole, async (_req, res) => {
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
      }
      sendRedactedJson(res, 200, result)
    } catch (error: any) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.patch('/api/mcp/fleet-overview/heartbeat-config', requireScope('traces:read'), requireOperatorRole, async (req, res) => {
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
      await recordConfigAudit(req, {
        category: 'limit',
        action: 'update',
        target: 'mcp-fleet.heartbeat-config',
        before: null,
        after: config,
      })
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
    } catch (error: any) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.post('/api/mcp/fleet-overview/simulate-fault', requireScope('traces:read'), requireOperatorRole, async (req, res) => {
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
    } catch (error: any) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.post('/api/mcp/fleet-overview/alerts/:alertId/action', requireScope('traces:read'), requireOperatorRole, async (req, res) => {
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
    } catch (error: any) {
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
    } catch (error: any) {
      sendRedactedJson(res, 500, { error: describeError(error) })
    }
  })

  app.post('/api/workflows/routing-flowchart/step-trace', requireScope('traces:read'), requireOperatorRole, async (req, res) => {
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
    } catch (error: any) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  // ============================================================================
  // Project Orchestrator: Autonomous Swarm Mode (Dynamic Task Negotiation & Parallel Jobs)
  // ============================================================================
  app.get('/api/orchestrator/projects/:id/autonomous-swarm', requireScope('traces:read'), requireOperatorRole, async (req, res) => {
    try {
      const swarm = await stores.coordinationHub.getAutonomousSwarmStatusReport(
        {
          orchestrator: stores.orchestrator,
        },
        req.params.id,
      )
      sendRedactedJson(res, 200, { swarm })
    } catch (error: any) {
      const message = describeError(error)
      sendRedactedJson(res, message.startsWith('PROJECT_NOT_FOUND:') ? 404 : 500, { error: message })
    }
  })

  app.post('/api/orchestrator/projects/:id/autonomous-swarm/execute', requireScope('admin'), requireOperatorRole, async (req, res) => {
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
    } catch (error: any) {
      const message = describeError(error)
      sendRedactedJson(res, message.startsWith('PROJECT_NOT_FOUND:') ? 404 : 500, { error: message })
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
    } catch (error: any) {
      sendRedactedJson(res, 404, { error: describeError(error) })
    }
  })

  app.post('/api/brainstorming/boards/:id/routing-telemetry/pulse', requireScope('traces:write'), requireOperatorRole, async (req, res) => {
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
    } catch (error: any) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  // ============================================================================
  // Project Orchestrator: Autonomous Swarm Analytics Dashboard
  // ============================================================================
  app.get('/api/orchestrator/autonomous-swarm/analytics', requireScope('traces:read'), requireOperatorRole, async (req, res) => {
    try {
      const filter = z.string().trim().min(1).max(120).optional().safeParse(req.query.projectId)
      if (!filter.success) {
        sendRedactedJson(res, 400, { error: filter.error.issues[0].message, field: 'projectId' })
        return
      }
      const projectId = filter.data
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
    } catch (error: any) {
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
    } catch (error: any) {
      sendRedactedJson(res, 500, { error: describeError(error) })
    }
  })

  app.post('/api/evals/benchmarks/run', requireScope('traces:write'), requireOperatorRole, async (req, res) => {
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
    } catch (error: any) {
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
    } catch (error: any) {
      sendRedactedJson(res, 500, { error: describeError(error) })
    }
  })

  app.post('/api/mcp/fleet-overview/jsonrpc-telemetry/capture', requireScope('traces:read'), requireOperatorRole, async (req, res) => {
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
    } catch (error: any) {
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
    } catch (error: any) {
      sendRedactedJson(res, 500, { error: describeError(error) })
    }
  })

  app.post('/api/mcp/fleet-overview/export-report', requireScope('traces:read'), requireOperatorRole, async (req, res) => {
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
    } catch (error: any) {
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
    } catch (error: any) {
      sendRedactedJson(res, 500, { error: describeError(error) })
    }
  })

  // --- Automated Agent Behavior Audit Module REST API (Suite 59) ---
  app.get('/api/behavior-audit', requireScope('traces:read'), requireOperatorRole, async (_req, res) => {
    try {
      const report = await stores.coordinationHub.getAgentBehaviorAuditReport({
        policies: stores.policies,
        runs: stores.runs,
      })
      sendRedactedJson(res, 200, report)
    } catch (error: any) {
      sendRedactedJson(res, 500, { error: describeError(error) })
    }
  })

  app.post('/api/behavior-audit/scan', requireScope('traces:write'), requireOperatorRole, async (req, res) => {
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
    } catch (error: any) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.post('/api/behavior-audit/findings/:id/remediate', requireScope('traces:write'), requireOperatorRole, async (req, res) => {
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
    } catch (error: any) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.patch('/api/behavior-audit/config', requireScope('traces:write'), requireOperatorRole, async (req, res) => {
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
      await recordConfigAudit(req, {
        category: 'policy',
        action: 'update',
        target: 'behavior-audit.config',
        before: null,
        after: report.config,
      })
      hub.publish('coordination_hub_updated', {
        action: 'config_updated',
        config: report.config,
      })
      sendRedactedJson(res, 200, report)
    } catch (error: any) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  // --- Unified Catalog Search, Pre-Update Diff Preview & Read-Only Host CLI Probe ---
  app.get('/api/catalog/unified', requireAnyScope(['skills:read', 'memory:read']), async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    const query = typeof req.query.q === 'string' ? req.query.q : typeof req.query.query === 'string' ? req.query.query : ''
    const license = typeof req.query.license === 'string' ? req.query.license : undefined
    const language = typeof req.query.language === 'string' ? req.query.language : undefined
    const publisher = typeof req.query.publisher === 'string' ? req.query.publisher : undefined
    const requiredTool = typeof req.query.requiredTool === 'string' ? req.query.requiredTool : undefined
    const rawProvider = typeof req.query.provider === 'string' ? req.query.provider.trim().toLowerCase() : ''
    const provider: CatalogProvider | undefined =
      rawProvider === 'hub' || rawProvider === 'registry' || rawProvider === 'local'
        ? rawProvider
        : undefined
    const parsedLimit = typeof req.query.limit === 'string' ? Number.parseInt(req.query.limit, 10) : 50
    const limit = Number.isFinite(parsedLimit) ? Math.max(1, Math.min(parsedLimit, 200)) : 50

    const result = await ((await __lazy568_2()).searchUnifiedCatalog)({
      query,
      license,
      language,
      publisher,
      requiredTool,
      provider,
      limit,
      hubSkills: async (): Promise<UnifiedCatalogInput[]> => {
        const list = await stores.skills.list()
        return list.map((s: any) => ({
          name: s.name,
          slug: s.slug,
          description: s.description,
          provider: 'hub',
          sourceId: 'hub',
          publisher: s.author ?? 'mcp-aio',
          repository: s.source ?? 'hub',
          path: s.slug,
          revision: s.latestVersion ?? 'v1',
          refreshedAt: s.updatedAt,
          url: s.sourceUrl ?? undefined,
        }))
      },
      registrySources: async (): Promise<UnifiedCatalogInput[]> => {
        const sources = await stores.sources.list()
        const out: UnifiedCatalogInput[] = []
        for (const src of sources) {
          const cached = await stores.sources.readCatalog(src.id)
          if (!cached) continue
          for (const entry of cached.entries) {
            out.push({
              name: entry.name,
              description: entry.description,
              provider: 'registry',
              sourceId: src.id,
              publisher: src.label || src.id,
              repository: src.target || src.id,
              path: entry.path || entry.name,
              revision: src.revision || src.ref || 'unpinned',
              refreshedAt: cached.fetchedAt,
              url: entry.url,
              markdown: entry.instructions,
            })
          }
        }
        return out
      },
      localSkills: async (): Promise<UnifiedCatalogInput[]> => {
        const entries = await walk(stores.config.workspaceDir, { limit: 200, depth: 4, includeHidden: true })
        const skillFiles = entries
          .filter((e: any) => e.path.endsWith('/SKILL.md') || e.path === 'SKILL.md')
          .slice(0, 40)
        const out: UnifiedCatalogInput[] = []
        for (const file of skillFiles) {
          try {
            const full = await resolveInsideReal(stores.config.workspaceDir, file.path)
            const content = await readTextFile(full)
            if (!content) continue
            const dirName = basename(dirname(file.path)) || 'workspace-skill'
            out.push({
              name: dirName,
              slug: dirName,
              description: content.slice(0, 180).replace(/\s+/g, ' ').trim(),
              provider: 'local',
              sourceId: 'workspace',
              publisher: 'local-workspace',
              repository: 'workspace',
              path: file.path,
              revision: 'working-tree',
              markdown: content,
            })
          } catch {
            // Skip unreadable local skill entries without failing the whole catalog search.
          }
        }
        return out
      },
    })
    sendRedactedJson(res, 200, result)
  })

  app.post('/api/catalog/preview-diff', requireAnyScope(['skills:read', 'memory:read']), async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    const schema = z.object({
      slug: z.string().min(1).max(120).optional(),
      currentContent: z.string().max(200_000).optional(),
      candidateContent: z.string().min(1).max(200_000),
    })
    const parsed = schema.safeParse(req.body)
    if (!parsed.success) {
      sendRedactedJson(res, 400, { ok: false, error: 'invalid-diff-preview-request' })
      return
    }
    let current = parsed.data.currentContent
    if (current === undefined && parsed.data.slug) {
      const existing = await stores.skills.read(parsed.data.slug, true)
      if (!existing) {
        sendRedactedJson(res, 404, { ok: false, error: 'skill-not-found' })
        return
      }
      current = existing.instructions
    }
    const diff = ((await __lazy568_2()).previewSkillUpdateDiff)(current ?? '', parsed.data.candidateContent)
    sendRedactedJson(res, 200, { ok: true, ...diff })
  })

  app.get('/api/host/cli-status', requireScope('memory:read'), async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    const rawTools = typeof req.query.tools === 'string' && req.query.tools.trim()
      ? req.query.tools.split(',').map((t) => t.trim()).filter(Boolean)
      : undefined
    const checkUpdates = req.query.checkUpdates === '1' || req.query.checkUpdates === 'true'
    const result = await probeHostCli({ tools: rawTools, checkUpdates })
    if (rawTools && rawTools.length > 0 && result.tools.length === 0) {
      sendRedactedJson(res, 400, { ok: false, error: 'no-allowed-host-cli-tools', rejected: result.rejected, allowed: result.allowed })
      return
    }
    sendRedactedJson(res, 200, { ok: true, ...result })
  })
}
