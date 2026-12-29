/* R569: route group moved out of server.ts; registered during app creation. */
import type { Express } from 'express'
import type { AuthenticatedCaller } from '../../../server.js'
import type { Request, Response, RequestHandler, NextFunction } from 'express'
import type { WebSearchProvider as WebSearchProvider } from '../../../agent-env-mcp-server/src/lib/web-search.js'
import type { DiagnosticsTool as DiagnosticsTool } from '../../../agent-env-mcp-server/src/lib/code-diagnostics.js'

export interface R569Deps {
  app?: Express
  MCP_CLIENT_PROFILES: any
  MCP_PROFILE_IDS: any
  SWARM_MODES: any
  TOOL_GROUPS: any
  __lazy568_3: any
  __lazy568_4: any
  __lazy568_5: any
  __lazy568_6: any
  __lazy568_7: any
  __lazy568_8: any
  agentEvent: any
  agentLimitState: any
  agentSources: any
  bridgeServersForOperator: any
  collectAgentActivity: any
  collectFleetReport: any
  describeError: any
  discoverComposeFiles: any
  engineInfo: any
  getDemoGit: any
  getOAuthService: any
  hub: any
  listHostContainers: any
  mintAgentToken: any
  neutralizeDiscoveryValue: any
  newSessionId: any
  notifyToolsListChanged: any
  requireAdminScope: any
  requireAgentConsent: any
  requireOperatorRole: any
  requireScope: any
  sendRedactedJson: any
  sequentialCommand: any
  stores: import('../../../agent-env-mcp-server/src/runtime.js').UnifiedStores
  z: typeof import('zod').z
}

export function register(app: Express, deps: R569Deps): void {
  const {
    MCP_CLIENT_PROFILES,
    MCP_PROFILE_IDS,
    SWARM_MODES,
    TOOL_GROUPS,
    __lazy568_3,
    __lazy568_4,
    __lazy568_5,
    __lazy568_6,
    __lazy568_7,
    __lazy568_8,
    agentEvent,
    agentLimitState,
    agentSources,
    bridgeServersForOperator,
    collectAgentActivity,
    collectFleetReport,
    describeError,
    discoverComposeFiles,
    engineInfo,
    getDemoGit,
    getOAuthService,
    hub,
    listHostContainers,
    mintAgentToken,
    neutralizeDiscoveryValue,
    newSessionId,
    notifyToolsListChanged,
    requireAdminScope,
    requireAgentConsent,
    requireOperatorRole,
    requireScope,
    sendRedactedJson,
    sequentialCommand,
    stores,
    z,
  } = deps

  app.get('/api/agents', requireScope('agents:read'), async (req, res) => {
    try {
      if (req.query.view === 'run-quotas') {
        const agents = await stores.agentControl.listAgents()
        sendRedactedJson(res, 200, {
          agents: agents.filter((agent: any) => agent.status === 'enabled').map(({ id, name }: any) => ({ id, name })),
        })
        return
      }
      const [agents, { counts, recent: commands }, swarms] = await Promise.all([
        stores.agentControl.listAgents(),
        stores.agentControl.commandOverview(200),
        stores.agentControl.listSwarms(),
      ])
      const fleet = await collectFleetReport(agents, agentSources, counts)
      sendRedactedJson(res, 200, {
        agents: agents.map((agent: any, index: any) => ({ agent, stats: fleet.agents[index] })),
        totals: fleet.totals,
        stateCounts: fleet.stateCounts,
        commands,
        swarms,
        groups: TOOL_GROUPS.map((entry: any) => entry.group),
        profiles: MCP_CLIENT_PROFILES.map((profile: any) => ({ id: profile.id, name: profile.name, groups: profile.groups })),
        empty: agents.length === 0,
      })
    } catch (error: any) {
      sendRedactedJson(res, 500, { error: describeError(error) })
    }
  })

  app.post('/api/agents', requireScope('agents:write'), requireOperatorRole, async (req, res) => {
    const schema = z.object({
      name: z.string().min(2).max(80),
      role: z.string().min(2).max(120),
      description: z.string().max(1000).optional().default(''),
      model: z.string().min(1).max(120).optional().default('auto'),
      mcpProfile: z.enum(MCP_PROFILE_IDS).nullable().optional().default(null),
      allowedGroups: z.array(z.string().min(1).max(40)).max(64).optional().default([]),
      maxCostUsd: z.number().min(0).max(1_000_000).nullable().optional().default(null),
      maxTasksPerDay: z.number().int().min(1).max(100_000).nullable().optional().default(null),
      tokenExpiresInDays: z.number().int().min(1).max(3650).nullable().optional().default(null),
    })
    const parsed = schema.safeParse(req.body)
    if (!parsed.success) {
      sendRedactedJson(res, 400, { error: parsed.error.issues[0]?.message ?? 'Invalid agent parameters.' })
      return
    }
    try {
      const caller = (req as unknown as Request & { caller: AuthenticatedCaller }).caller
      const agent = await stores.agentControl.createAgent(
        {
          name: parsed.data.name,
          role: parsed.data.role,
          description: parsed.data.description,
          model: parsed.data.model,
          mcpProfile: parsed.data.mcpProfile,
          allowedGroups: parsed.data.allowedGroups,
          maxCostUsd: parsed.data.maxCostUsd,
          maxTasksPerDay: parsed.data.maxTasksPerDay,
        },
        caller.label,
      )
      const issued = await mintAgentToken(agent, parsed.data.tokenExpiresInDays)
      agentEvent('created', { agentId: agent.id })
      res.status(201).setHeader('Cache-Control', 'no-store').json({
        agent: issued.agent,
        limitStatus: agentLimitState(issued.agent, { todayCostUsd: 0, todayTasks: 0 }),
        token: issued.token,
        tokenRecord: issued.record,
        notice: 'Copy this token now; it cannot be retrieved again.',
      })
    } catch (error: any) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.get('/api/agents/stats', requireScope('agents:read'), async (_req, res) => {
    try {
      const agents = await stores.agentControl.listAgents()
      const { counts } = await stores.agentControl.commandOverview(0)
      const fleet = await collectFleetReport(agents, agentSources, counts)
      sendRedactedJson(res, 200, {
        totals: fleet.totals,
        stateCounts: fleet.stateCounts,
        stats: fleet.agents,
        empty: agents.length === 0,
        next: agents.length === 0 ? 'Register the first agent to see live numbers.' : null,
      })
    } catch (error: any) {
      sendRedactedJson(res, 500, { error: describeError(error) })
    }
  })

  app.get('/api/agents/:id', requireScope('agents:read'), async (req, res) => {
    try {
      const agent = await stores.agentControl.getAgent(req.params.id!)
      if (!agent) {
        sendRedactedJson(res, 404, { error: 'Agent not found.' })
        return
      }
      const [{ counts, recent: commands }, swarms] = await Promise.all([
        stores.agentControl.commandOverview(100, agent.id),
        stores.agentControl.listSwarms(),
      ])
      const stats = await collectAgentActivity(agent, agentSources, { openCommands: counts.get(agent.id) })
      sendRedactedJson(res, 200, {
        agent,
        stats,
        commands,
        swarms: swarms.filter((swarm: any) => swarm.memberIds.includes(agent.id) || swarm.leadAgentId === agent.id),
      })
    } catch (error: any) {
      sendRedactedJson(res, 500, { error: describeError(error) })
    }
  })

  app.patch('/api/agents/:id', requireScope('agents:write'), requireOperatorRole, async (req, res) => {
    const schema = z.object({
      name: z.string().min(2).max(80).optional(),
      role: z.string().min(2).max(120).optional(),
      description: z.string().max(1000).optional(),
      model: z.string().min(1).max(120).optional(),
      mcpProfile: z.enum(MCP_PROFILE_IDS).nullable().optional(),
      allowedGroups: z.array(z.string().min(1).max(40)).max(64).optional(),
      maxCostUsd: z.number().min(0).max(1_000_000).nullable().optional(),
      maxTasksPerDay: z.number().int().min(1).max(100_000).nullable().optional(),
    })
    const parsed = schema.safeParse(req.body)
    if (!parsed.success) {
      sendRedactedJson(res, 400, { error: parsed.error.issues[0]?.message ?? 'Invalid agent parameters.' })
      return
    }
    try {
      const caller = (req as unknown as Request & { caller: AuthenticatedCaller }).caller
      const agent = await stores.agentControl.updateAgent(req.params.id!, parsed.data, caller.label)
      agentEvent('updated', { agentId: agent.id })
      const stats = await collectAgentActivity(agent, agentSources, { limit: 1 })
      sendRedactedJson(res, 200, { agent, limitStatus: stats.limitStatus })
    } catch (error: any) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.post('/api/agents/:id/disable', requireScope('agents:write'), requireOperatorRole, async (req, res) => {
    const args = { agentId: req.params.id!, reason: typeof req.body?.reason === 'string' ? req.body.reason : '' }
    if (!(await requireAgentConsent(req, res, 'agent_disable', args))) return
    try {
      const caller = (req as unknown as Request & { caller: AuthenticatedCaller }).caller
      const agent = await stores.agentControl.setEnabled(req.params.id!, false, caller.label, args.reason)
      agentEvent('disabled', { agentId: agent.id })
      sendRedactedJson(res, 200, { agent })
    } catch (error: any) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.post('/api/agents/:id/enable', requireScope('agents:write'), requireOperatorRole, async (req, res) => {
    try {
      const caller = (req as unknown as Request & { caller: AuthenticatedCaller }).caller
      const agent = await stores.agentControl.setEnabled(req.params.id!, true, caller.label)
      agentEvent('enabled', { agentId: agent.id })
      sendRedactedJson(res, 200, { agent })
    } catch (error: any) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.post('/api/agents/:id/token/rotate', requireScope('agents:write'), requireOperatorRole, async (req, res) => {
    if (!(await requireAgentConsent(req, res, 'agent_token_rotate', { agentId: req.params.id! }))) return
    try {
      const agent = await stores.agentControl.getAgent(req.params.id!)
      if (!agent) {
        sendRedactedJson(res, 404, { error: 'Agent not found.' })
        return
      }
      if (agent.tokenId) {
        await stores.tokens.revoke(agent.tokenId).catch(() => null)
        await (await getOAuthService()).revokeByAccessTokenId(agent.tokenId).catch(() => null)
      }
      const expiresInDays =
        typeof req.body?.expiresInDays === 'number' && req.body.expiresInDays > 0 ? req.body.expiresInDays : null
      const issued = await mintAgentToken(agent, expiresInDays)
      agentEvent('token_rotated', { agentId: agent.id })
      res.status(201).setHeader('Cache-Control', 'no-store').json({
        agent: issued.agent,
        token: issued.token,
        tokenRecord: issued.record,
        notice: 'Copy this token now; the previous token is revoked.',
      })
    } catch (error: any) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.post('/api/agents/:id/token/revoke', requireScope('agents:write'), requireOperatorRole, async (req, res) => {
    if (!(await requireAgentConsent(req, res, 'agent_revoke_token', { agentId: req.params.id! }))) return
    try {
      const agent = await stores.agentControl.getAgent(req.params.id!)
      if (!agent) {
        sendRedactedJson(res, 404, { error: 'Agent not found.' })
        return
      }
      if (agent.tokenId) {
        await stores.tokens.revoke(agent.tokenId).catch(() => null)
        await (await getOAuthService()).revokeByAccessTokenId(agent.tokenId).catch(() => null)
      }
      const caller = (req as unknown as Request & { caller: AuthenticatedCaller }).caller
      const updated = await stores.agentControl.clearToken(
        agent.id,
        caller.label,
        `Token ${agent.tokenPrefix ?? ''} revoked for agent "${agent.name}".`,
      )
      agentEvent('token_revoked', { agentId: agent.id })
      sendRedactedJson(res, 200, { agent: updated })
    } catch (error: any) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.get('/api/agents/:id/commands', requireScope('agents:read'), async (req, res) => {
    try {
      const commands = await stores.agentControl.listCommands({ agentId: req.params.id!, limit: 100 })
      sendRedactedJson(res, 200, { commands })
    } catch (error: any) {
      sendRedactedJson(res, 500, { error: describeError(error) })
    }
  })

  app.post('/api/agents/:id/commands', requireScope('agents:command'), requireOperatorRole, async (req, res) => {
    const schema = z.object({
      text: z.string().min(3).max(4000),
      priority: z.enum(['low', 'normal', 'high']).optional().default('normal'),
      requiresApproval: z.boolean().optional().default(false),
      approveAction: z.enum(['publish', 'git_push', 'deploy_run', 'home_delete', 'sandbox_exec']).optional(),
    })
    const parsed = schema.safeParse(req.body)
    if (!parsed.success) {
      sendRedactedJson(res, 400, { error: parsed.error.issues[0]?.message ?? 'Invalid command.' })
      return
    }
    if (
      !(await requireAgentConsent(req, res, 'agent_command_send', {
        agentId: req.params.id!,
        requiresApproval: parsed.data.requiresApproval,
        approveAction: parsed.data.approveAction,
      }))
    ) {
      return
    }
    try {
      const caller = (req as unknown as Request & { caller: AuthenticatedCaller }).caller
      const command = await stores.agentControl.createCommand({
        agentId: req.params.id!,
        text: parsed.data.text,
        priority: parsed.data.priority,
        createdBy: caller.label,
        requiresApproval: parsed.data.requiresApproval || Boolean(parsed.data.approveAction),
      })
      agentEvent('command_sent', { agentId: command.agentId, commandId: command.id })
      sendRedactedJson(res, 201, { command })
    } catch (error: any) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.post('/api/agent-commands/:id/ack', requireScope('agents:command'), async (req, res) => {
    try {
      const caller = (req as unknown as Request & { caller: AuthenticatedCaller }).caller
      const command = await stores.agentControl.acknowledgeCommand(req.params.id!, caller.label)
      agentEvent('command_ack', { agentId: command.agentId, commandId: command.id })
      sendRedactedJson(res, 200, { command })
    } catch (error: any) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.post('/api/agent-commands/:id/result', requireScope('agents:command'), async (req, res) => {
    const schema = z.object({
      outcome: z.enum(['done', 'failed']),
      resultSummary: z.string().max(2000).optional().default(''),
      error: z.string().max(1000).optional().default(''),
    })
    const parsed = schema.safeParse(req.body)
    if (!parsed.success) {
      sendRedactedJson(res, 400, { error: parsed.error.issues[0]?.message ?? 'Invalid result.' })
      return
    }
    try {
      const command = await stores.agentControl.finishCommand(req.params.id!, parsed.data)
      agentEvent('command_result', { agentId: command.agentId, commandId: command.id, status: command.status })
      sendRedactedJson(res, 200, { command })
    } catch (error: any) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.get('/api/swarms', requireScope('agents:read'), async (_req, res) => {
    try {
      const swarms = await stores.agentControl.listSwarms()
      sendRedactedJson(res, 200, { count: swarms.length, swarms })
    } catch (error: any) {
      sendRedactedJson(res, 500, { error: describeError(error) })
    }
  })

  app.post('/api/swarms', requireScope('agents:write'), requireOperatorRole, async (req, res) => {
    const schema = z.object({
      name: z.string().min(2).max(80),
      task: z.string().min(3).max(4000),
      leadAgentId: z.string().min(1).max(80),
      memberIds: z.array(z.string().min(1).max(80)).min(1).max(16),
      mode: z.enum(SWARM_MODES).optional().default('parallel'),
    })
    const parsed = schema.safeParse(req.body)
    if (!parsed.success) {
      sendRedactedJson(res, 400, { error: parsed.error.issues[0]?.message ?? 'Invalid swarm.' })
      return
    }
    try {
      const caller = (req as unknown as Request & { caller: AuthenticatedCaller }).caller
      const swarm = await stores.agentControl.createSwarm(parsed.data, caller.label)
      agentEvent('swarm_created', { swarmId: swarm.id })
      sendRedactedJson(res, 201, { swarm })
    } catch (error: any) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.get('/api/swarms/:id', requireScope('agents:read'), async (req, res) => {
    try {
      const board = await stores.agentControl.getSwarmBoard(req.params.id!)
      if (!board) {
        sendRedactedJson(res, 404, { error: 'Swarm not found.' })
        return
      }
      sendRedactedJson(res, 200, board)
    } catch (error: any) {
      sendRedactedJson(res, 500, { error: describeError(error) })
    }
  })

  app.post('/api/swarms/:id/run', requireScope('agents:write'), requireOperatorRole, async (req, res) => {
    try {
      const existing = await stores.agentControl.getSwarm(req.params.id!)
      if (!existing) {
        sendRedactedJson(res, 404, { error: 'Swarm not found.' })
        return
      }
      const task = typeof req.body?.task === 'string' && req.body.task.trim().length >= 3 ? req.body.task.trim() : existing.task
      const lead = await stores.agentControl.getAgent(existing.leadAgentId)
      const swarm = await stores.agentControl.startSwarm(existing.id, (member: any, mode: any) => {
        if (mode === 'lead_decides' && lead && member.id === lead.id) {
          const others = existing.memberIds.filter((id: any) => id !== lead.id)
          return {
            text: `${task}\n\nYou lead this swarm. Decide which member does what, then send each one a command with agent_command_send. Members: ${others.join(', ')}.`,
            priority: 'high' as const,
          }
        }
        if (mode === 'sequential') return sequentialCommand(task, member.id === existing.leadAgentId)
        return {
          text: `${task}\n\nYou are one member of a parallel swarm led by ${lead?.name ?? existing.leadAgentId}. Work on your part and return the result with agent_command_result.`,
        }
      })
      agentEvent('swarm_started', { swarmId: swarm.id })
      sendRedactedJson(res, 200, { swarm })
    } catch (error: any) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  // --- Cloudflare Pages Integration ---
  app.get('/api/cloudflare/status', requireScope('memory:read'), async (req, res) => {
    try {
      const verify = req.query.verify === '1' || req.query.verify === 'true'
      const status = await stores.pages.getStatus(verify)
      sendRedactedJson(res, 200, { status })
    } catch (error: any) {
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
      } catch (err: any) {
        const remoteError = describeError(err)
        sendRedactedJson(res, 200, {
          status: { ...status, verified: false, verificationError: remoteError },
          projects: [],
          localDeployments,
          remoteError,
        })
      }
    } catch (error: any) {
      sendRedactedJson(res, 500, { error: describeError(error) })
    }
  })

  app.post('/api/cloudflare/projects', requireScope('admin'), requireOperatorRole, async (req, res) => {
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
    } catch (error: any) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.get('/api/cloudflare/projects/:name/deployments', requireScope('memory:read'), async (req, res) => {
    try {
      const data = await stores.pages.listDeployments(req.params.name!)
      sendRedactedJson(res, 200, data)
    } catch (error: any) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.post('/api/cloudflare/deploy', requireScope('admin'), requireOperatorRole, async (req, res) => {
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
      const caller = (req as unknown as Request & { caller: AuthenticatedCaller }).caller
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
        tokenId: caller.tokenId ?? null,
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
    } catch (error: any) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.get('/api/cloudflare/projects/:name/deployments/:deploymentId/logs', requireScope('memory:read'), async (req, res) => {
    try {
      const logs = await stores.pages.getDeploymentLogs(req.params.name!, req.params.deploymentId!)
      sendRedactedJson(res, 200, { logs })
    } catch (error: any) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.delete('/api/cloudflare/projects/:name/deployments/:deploymentId', requireScope('admin'), requireOperatorRole, async (req, res) => {
    try {
      const outcome = await stores.pages.deleteDeployment(req.params.name!, req.params.deploymentId!)
      hub.publish('cloudflare_updated', {
        action: 'deployment_deleted',
        projectName: outcome.projectName,
        deploymentId: outcome.deploymentId,
      })
      sendRedactedJson(res, 200, outcome)
    } catch (error: any) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.delete('/api/cloudflare/projects/:name', requireScope('admin'), requireOperatorRole, async (req, res) => {
    try {
      const outcome = await stores.pages.deleteProject(req.params.name!)
      hub.publish('cloudflare_updated', {
        action: 'project_deleted',
        projectName: outcome.projectName,
      })
      sendRedactedJson(res, 200, outcome)
    } catch (error: any) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  // --- Git Repository Controls ---
  app.get('/api/git/status', requireScope('memory:read'), async (_req, res) => {
    try {
      const demoGit = await getDemoGit()
      const [status, branches, log] = await Promise.all([
        demoGit.status(),
        demoGit.listBranches(),
        demoGit.log(25),
      ])
      sendRedactedJson(res, 200, { status, branches: branches.branches, currentBranch: branches.current, commits: log.commits })
    } catch (error: any) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.get('/api/git/diff', requireScope('memory:read'), async (req, res) => {
    try {
      const pathArg = typeof req.query.path === 'string' && req.query.path.trim() ? req.query.path.trim() : undefined
      const staged = req.query.staged === 'true' || req.query.staged === '1'
      const result = await (await getDemoGit()).diff({ path: pathArg, staged })
      sendRedactedJson(res, 200, result)
    } catch (error: any) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.post('/api/git/init', requireScope('admin'), requireOperatorRole, async (req, res) => {
    const schema = z.object({ defaultBranch: z.string().min(1).max(80).default('main') })
    const parsed = schema.safeParse(req.body ?? {})
    if (!parsed.success) {
      sendRedactedJson(res, 400, { error: 'Nieprawidłowa nazwa gałęzi domyślnej.' })
      return
    }
    try {
      const outcome = await (await getDemoGit()).initRepo(parsed.data.defaultBranch)
      hub.publish('git_updated', { action: 'init', branch: outcome.branch })
      sendRedactedJson(res, 200, outcome)
    } catch (error: any) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.post('/api/git/branch', requireScope('admin'), requireOperatorRole, async (req, res) => {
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
      const outcome = await (await getDemoGit()).branchMutation(parsed.data)
      hub.publish('git_updated', { action: outcome.action, branch: outcome.branch })
      sendRedactedJson(res, 200, outcome)
    } catch (error: any) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.post('/api/git/commit', requireScope('admin'), requireOperatorRole, async (req, res) => {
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
      const caller = (req as unknown as Request & { caller: AuthenticatedCaller }).caller
      const outcome = await (await getDemoGit()).commit({
        ...parsed.data,
        authorName: caller.label,
      })
      hub.publish('git_updated', { action: 'commit', hash: outcome.shortHash, branch: outcome.branch })
      sendRedactedJson(res, 201, outcome)
    } catch (error: any) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  // --- Local SQLite Databases ---
  app.get('/api/sqlite/databases', requireScope('memory:read'), async (_req, res) => {
    try {
      const databases = await stores.sqlite.listDatabases()
      sendRedactedJson(res, 200, { databases })
    } catch (error: any) {
      sendRedactedJson(res, 500, { error: describeError(error) })
    }
  })

  app.post('/api/sqlite/databases', requireScope('admin'), requireOperatorRole, async (req, res) => {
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
    } catch (error: any) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.delete('/api/sqlite/databases/:name', requireScope('admin'), requireOperatorRole, async (req, res) => {
    try {
      const outcome = await stores.sqlite.deleteDatabase(req.params.name!)
      hub.publish('database_updated', { action: 'deleted', database: outcome.name })
      sendRedactedJson(res, 200, outcome)
    } catch (error: any) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.get('/api/sqlite/databases/:name/schema', requireScope('memory:read'), async (req, res) => {
    try {
      const schemaView = await stores.sqlite.getSchema(req.params.name!)
      sendRedactedJson(res, 200, { schema: schemaView })
    } catch (error: any) {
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
    } catch (error: any) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.post('/api/sqlite/databases/:name/execute', requireScope('admin'), requireOperatorRole, async (req, res) => {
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
    } catch (error: any) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  // --- All-in-One Power Pack: Web Search, Live Docs, Official MCP Registry Discovery ---
  app.get('/api/web/search', requireScope('traces:read'), async (req, res) => {
    const query = typeof req.query.q === 'string' ? req.query.q.trim() : ''
    const rawProvider = typeof req.query.provider === 'string' ? req.query.provider.trim().toLowerCase() : 'auto'
    const allowedProviders = new Set(['auto', 'searxng', 'brave', 'tavily', 'exa', 'ddg'])
    const provider = (allowedProviders.has(rawProvider) ? rawProvider : 'auto') as WebSearchProvider
    const limit = Number.parseInt(String(req.query.limit ?? '5'), 10) || 5
    const language = typeof req.query.language === 'string' ? req.query.language.trim() : undefined
    const result = await ((await __lazy568_8()).runWebSearch)(
      { query, provider, limit, language },
      {
        timeoutMs: stores.config.fetchTimeoutMs,
        userAgent: `${stores.config.name}/${stores.config.version} web_search`,
        secrets: stores.secrets,
        allowLocal: stores.config.ssrfAllowLocal,
      },
    )
    sendRedactedJson(res, result.ok ? 200 : 400, neutralizeDiscoveryValue(result, 'web/search'))
  })

  app.get('/api/docs/lookup', requireScope('traces:read'), async (req, res) => {
    const library = typeof req.query.library === 'string' ? req.query.library.trim() : ''
    const rawEco = typeof req.query.ecosystem === 'string' ? req.query.ecosystem.trim().toLowerCase() : 'auto'
    const allowedEco = new Set(['auto', 'npm', 'pypi', 'crates', 'url'])
    const ecosystem = (allowedEco.has(rawEco) ? rawEco : 'auto') as 'auto' | 'npm' | 'pypi' | 'crates' | 'url'
    const query = typeof req.query.query === 'string' ? req.query.query.trim() : undefined
    const maxChars = Number.parseInt(String(req.query.maxChars ?? '12000'), 10) || 12_000
    const result = await ((await __lazy568_3()).lookupLibraryDocs)(
      { library, ecosystem, query, maxChars },
      {
        timeoutMs: stores.config.fetchTimeoutMs,
        userAgent: `${stores.config.name}/${stores.config.version} docs_lookup`,
        allowLocal: stores.config.ssrfAllowLocal,
      },
    )
    sendRedactedJson(res, result.ok ? 200 : 404, neutralizeDiscoveryValue(result, 'docs/lookup'))
  })

  app.get('/api/mcp-bridge/discover', requireScope('traces:read'), requireAdminScope, async (req, res) => {
    const query = typeof req.query.q === 'string' ? req.query.q.trim() : ''
    const limit = Number.parseInt(String(req.query.limit ?? '8'), 10) || 8
    const cursor = typeof req.query.cursor === 'string' ? req.query.cursor.trim() : undefined
    const result = await ((await __lazy568_7()).discoverMcpRegistryServers)(
      { query, limit, cursor },
      {
        registryBaseUrl: stores.config.mcpRegistry,
        timeoutMs: stores.config.fetchTimeoutMs,
        userAgent: `${stores.config.name}/${stores.config.version} mcp_bridge_discover`,
        allowLocal: stores.config.ssrfAllowLocal,
      },
    )
    sendRedactedJson(res, result.ok ? 200 : 400, neutralizeDiscoveryValue(result, 'mcp-bridge/discover'))
  })

  app.get('/api/code/diagnostics', requireScope('traces:read'), async (req, res) => {
    const pathParam = typeof req.query.path === 'string' ? req.query.path.trim() : '.'
    const rawTool = typeof req.query.tool === 'string' ? req.query.tool.trim().toLowerCase() : 'auto'
    const allowedTools = new Set(['auto', 'tsc', 'ruff', 'pyright', 'go', 'cargo'])
    const tool = (allowedTools.has(rawTool) ? rawTool : 'auto') as DiagnosticsTool
    try {
      const result = await (await import('../route-helpers-r567.js')).runCodeDiagnostics(stores.config, { path: pathParam, tool })
      sendRedactedJson(res, 200, neutralizeDiscoveryValue(result, 'code/diagnostics'))
    } catch (error: any) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.get('/api/code/sbom', requireScope('traces:read'), async (req, res) => {
    const pathParam = typeof req.query.path === 'string' ? req.query.path.trim() : '.'
    try {
      const result = await (await import('../route-helpers-r567.js')).generateProjectSbom(stores.config, { path: pathParam })
      sendRedactedJson(res, 200, neutralizeDiscoveryValue(result, 'code/sbom'))
    } catch (error: any) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.get('/api/code/licenses', requireScope('traces:read'), async (req, res) => {
    const pathParam = typeof req.query.path === 'string' ? req.query.path.trim() : '.'
    try {
      const result = await (await import('../route-helpers-r567.js')).auditWorkspaceLicenses(stores.config, { path: pathParam })
      sendRedactedJson(res, 200, neutralizeDiscoveryValue(result, 'code/licenses'))
    } catch (error: any) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.get('/api/code/dep-audit', requireScope('traces:read'), async (req, res) => {
    const pathParam = typeof req.query.path === 'string' ? req.query.path.trim() : '.'
    const rawLimit = Number.parseInt(String(req.query.limit ?? '20'), 10)
    const limit = Number.isFinite(rawLimit) ? rawLimit : 20
    try {
      const result = await (await import('../route-helpers-r567.js')).auditWorkspaceDependencies(
        stores.config,
        { path: pathParam, limit },
        {
          timeoutMs: stores.config.fetchTimeoutMs,
          userAgent: `${stores.config.name}/${stores.config.version} dep_audit`,
          allowLocal: stores.config.ssrfAllowLocal,
        },
      )
      sendRedactedJson(res, 200, neutralizeDiscoveryValue(result, 'code/dep-audit'))
    } catch (error: any) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.get('/api/code/env-audit', requireScope('traces:read'), async (req, res) => {
    const pathParam = typeof req.query.path === 'string' ? req.query.path.trim() : '.'
    try {
      const result = await (await import('../route-helpers-r567.js')).auditWorkspaceEnvKeys(stores.config, { path: pathParam })
      sendRedactedJson(res, 200, neutralizeDiscoveryValue(result, 'code/env-audit'))
    } catch (error: any) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.get('/api/code/metrics', requireScope('traces:read'), async (req, res) => {
    const pathParam = typeof req.query.path === 'string' ? req.query.path.trim() : '.'
    try {
      const result = await (await import('../route-helpers-r567.js')).computeProjectMetrics(stores.config, { path: pathParam })
      sendRedactedJson(res, 200, neutralizeDiscoveryValue(result, 'code/metrics'))
    } catch (error: any) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.get('/api/code/config-validate', requireScope('traces:read'), async (req, res) => {
    const pathParam = typeof req.query.path === 'string' ? req.query.path.trim() : '.'
    try {
      const result = await (await import('../route-helpers-r567.js')).validateWorkspaceConfigs(stores.config, { path: pathParam })
      sendRedactedJson(res, 200, neutralizeDiscoveryValue(result, 'code/config-validate'))
    } catch (error: any) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.get('/api/code/doctor', requireScope('traces:read'), async (req, res) => {
    const pathParam = typeof req.query.path === 'string' ? req.query.path.trim() : '.'
    try {
      const result = await (await import('../route-helpers-r567.js')).runWorkspaceDoctor(stores.config, { path: pathParam })
      sendRedactedJson(res, 200, neutralizeDiscoveryValue(result, 'code/doctor'))
    } catch (error: any) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.get('/api/code/links', requireScope('traces:read'), async (req, res) => {
    const pathParam = typeof req.query.path === 'string' ? req.query.path.trim() : '.'
    try {
      const result = await (await import('../route-helpers-r567.js')).validateWorkspaceLinks(stores.config, { path: pathParam })
      sendRedactedJson(res, 200, neutralizeDiscoveryValue(result, 'code/links'))
    } catch (error: any) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.get('/api/code/deps-graph', requireScope('traces:read'), async (req, res) => {
    const pathParam = typeof req.query.path === 'string' ? req.query.path.trim() : '.'
    try {
      const result = await (await import('../route-helpers-r567.js')).buildWorkspaceImportGraph(stores.config, { path: pathParam })
      sendRedactedJson(res, 200, neutralizeDiscoveryValue(result, 'code/deps-graph'))
    } catch (error: any) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.get('/api/utils/ops', requireScope('traces:read'), async (_req, res) => {
    const { DEV_TOOLKIT_OPS } = await import('../route-helpers-r566.js')
    sendRedactedJson(res, 200, { ok: true, ops: DEV_TOOLKIT_OPS })
  })

  app.post('/api/utils/run', requireScope('traces:read'), requireOperatorRole, async (req, res) => {
    const body = req.body && typeof req.body === 'object' && !Array.isArray(req.body)
      ? (req.body as Record<string, unknown>)
      : {}
    const { runDevUtilityAsync } = await import('../route-helpers-r566.js')
    const result = await runDevUtilityAsync(body)
    sendRedactedJson(res, result.ok ? 200 : 400, result)
  })

  app.get('/api/git/forge', requireScope('traces:read'), async (req, res) => {
    const spec = typeof req.query.spec === 'string' ? req.query.spec.trim() : ''
    const result = await ((await __lazy568_4()).queryForgeApi)(spec, {
      timeoutMs: stores.config.fetchTimeoutMs,
      userAgent: `${stores.config.name}/${stores.config.version} forge_api`,
      secrets: stores.secrets,
      allowLocal: stores.config.ssrfAllowLocal,
    })
    sendRedactedJson(res, result.ok ? 200 : 400, neutralizeDiscoveryValue(result, 'git/forge'))
  })

  app.get('/api/git/insights', requireScope('traces:read'), async (req, res) => {
    const rawCommits = typeof req.query.commits === 'string' ? req.query.commits.trim() : '100'
    if (!/^\d+$/.test(rawCommits) || Number.parseInt(rawCommits, 10) < 1 || Number.parseInt(rawCommits, 10) > 1000) {
      sendRedactedJson(res, 400, { ok: false, code: 'INVALID_COMMITS', error: 'INVALID_COMMITS' })
      return
    }
    const maxCommits = Number.parseInt(rawCommits, 10)
    const result = await stores.git.insights({ maxCommits })
    sendRedactedJson(res, 200, neutralizeDiscoveryValue(result, 'git/insights'))
  })

  app.get('/api/git/release-notes', requireScope('traces:read'), async (req, res) => {
    const since = typeof req.query.since === 'string' ? req.query.since.trim() : undefined
    const rawCommits = typeof req.query.commits === 'string' ? req.query.commits.trim() : '100'
    if (!/^\d+$/.test(rawCommits) || Number.parseInt(rawCommits, 10) < 1 || Number.parseInt(rawCommits, 10) > 1000) {
      sendRedactedJson(res, 400, { ok: false, code: 'INVALID_COMMITS', error: 'INVALID_COMMITS' })
      return
    }
    const maxCommits = Number.parseInt(rawCommits, 10)
    try {
      const result = await stores.git.releaseNotes({ since, maxCommits })
      sendRedactedJson(res, 200, neutralizeDiscoveryValue(result, 'git/release-notes'))
    } catch (error: any) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.get('/api/web/intel', requireScope('traces:read'), async (req, res) => {
    const target = typeof req.query.target === 'string' ? req.query.target.trim() : ''
    const result = await ((await __lazy568_6()).fetchWebIntel)(target, {
      timeoutMs: stores.config.fetchTimeoutMs,
      userAgent: `${stores.config.name}/${stores.config.version} web_intel`,
      allowLocal: stores.config.ssrfAllowLocal,
    })
    sendRedactedJson(res, result.ok ? 200 : 400, neutralizeDiscoveryValue(result, 'web/intel'))
  })

  app.get('/api/net/inspect', requireScope('traces:read'), async (req, res) => {
    const target = typeof req.query.target === 'string' ? req.query.target.trim() : ''
    const result = await ((await __lazy568_5()).inspectNetworkTarget)(target, {
      timeoutMs: Math.min(stores.config.fetchTimeoutMs, 6_000),
      allowLocal: stores.config.ssrfAllowLocal,
    })
    sendRedactedJson(res, result.ok ? 200 : 400, neutralizeDiscoveryValue(result, 'net/inspect'))
  })

  app.get('/api/apps/containers', requireScope('traces:read'), async (_req, res) => {
    const [engine, composeFiles] = await Promise.all([
      engineInfo(stores.config.dockerBin, Math.min(stores.config.dockerTimeoutMs, 8_000)),
      discoverComposeFiles(stores.config.workspaceDir),
    ])
    const hostResult = engine.available
      ? await listHostContainers(stores.config.dockerBin, Math.min(stores.config.dockerTimeoutMs, 6_000))
      : { available: false, containers: [] }
    sendRedactedJson(res, 200, { engine, containers: hostResult.containers, composeFiles })
  })

  // --- External MCP Bridge ---
  app.get('/api/mcp-bridge/servers', requireScope('traces:read'), requireAdminScope, async (_req, res) => {
    const servers = await stores.bridge.list()
    sendRedactedJson(res, 200, {
      servers: neutralizeDiscoveryValue(bridgeServersForOperator(servers), 'mcp-bridge/servers'),
    })
  })

  app.post('/api/mcp-bridge/servers', requireScope('admin'), requireOperatorRole, async (req, res) => {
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
        } catch (err: any) {
          syncWarning = describeError(err)
          finalServer = (await stores.bridge.get(created.id)) ?? created
        }
      }
      hub.publish('mcp_bridge_updated', { action: 'added', serverId: finalServer.id })
      if (finalServer.exposeNativeTools) notifyToolsListChanged()
      sendRedactedJson(res, 201, {
        server: neutralizeDiscoveryValue(bridgeServersForOperator([finalServer])[0], 'mcp-bridge/server'),
        syncWarning,
      })
    } catch (error: any) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.patch('/api/mcp-bridge/servers/:id', requireScope('admin'), requireOperatorRole, async (req, res) => {
    const schema = z
      .object({
        enabled: z.boolean().optional(),
        exposeNativeTools: z.boolean().optional(),
      })
      .refine((v: any) => v.enabled !== undefined || v.exposeNativeTools !== undefined, {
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
      notifyToolsListChanged()
      sendRedactedJson(res, 200, {
        server: neutralizeDiscoveryValue(bridgeServersForOperator([serverRecord])[0], 'mcp-bridge/server'),
      })
    } catch (error: any) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.post('/api/mcp-bridge/servers/:id/sync', requireScope('admin'), requireOperatorRole, async (req, res) => {
    try {
      const serverRecord = await stores.bridge.sync(req.params.id!)
      hub.publish('mcp_bridge_updated', {
        action: serverRecord.pinStatus === 'drift_detected' ? 'drift_detected' : 'synced',
        serverId: serverRecord.id,
        tools: serverRecord.tools.length,
        pinStatus: serverRecord.pinStatus,
        driftCount: serverRecord.driftEvents.length,
      })
      notifyToolsListChanged()
      sendRedactedJson(res, 200, {
        server: neutralizeDiscoveryValue(bridgeServersForOperator([serverRecord])[0], 'mcp-bridge/server'),
      })
    } catch (error: any) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })

  app.post('/api/mcp-bridge/servers/:id/repin', requireScope('admin'), requireOperatorRole, async (req, res) => {
    try {
      const serverRecord = await stores.bridge.repin(req.params.id!)
      hub.publish('mcp_bridge_updated', {
        action: 'repinned',
        serverId: serverRecord.id,
        pinStatus: serverRecord.pinStatus,
        pinnedFingerprint: serverRecord.pinnedFingerprint,
      })
      notifyToolsListChanged()
      sendRedactedJson(res, 200, {
        server: neutralizeDiscoveryValue(bridgeServersForOperator([serverRecord])[0], 'mcp-bridge/server'),
      })
    } catch (error: any) {
      sendRedactedJson(res, 400, { error: describeError(error) })
    }
  })
}
