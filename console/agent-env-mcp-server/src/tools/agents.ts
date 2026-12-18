import type { McpServer } from '@modelcontextprotocol/server'
import { z } from 'zod'

import { describeError, fail, okJson, okJsonFreshSecret } from '../lib/result.js'
import { cursorField, detailField, limitField, offsetField, pageMeta, paginateItems, readPageWindow, resolveDetail } from '../lib/tool-results.js'
import {
  AGENT_ACTIVITY_STATES,
  AGENT_STATUSES,
  type AgentControlStore,
  type AgentRecord,
  type AgentActivitySources,
  collectAgentActivity,
  collectFleetReport,
  SWARM_MODES,
} from '../store/agent-control.js'
import type { TokenStore } from '../store/tokens.js'
import { MCP_PROFILE_IDS, TOOL_GROUPS } from './env.js'

const groupIds = TOOL_GROUPS.map((entry) => entry.group)

const agentInputSchema = z.object({
  name: z.string().min(2).max(80),
  role: z.string().min(2).max(120),
  description: z.string().max(1000).optional().default(''),
  model: z.string().min(1).max(120).optional().default('auto'),
  mcpProfile: z.enum(MCP_PROFILE_IDS).nullable().optional().default(null),
  allowedGroups: z.array(z.enum(groupIds as [string, ...string[]])).max(64).optional().default([]),
  maxCostUsd: z.number().min(0).max(1_000_000).nullable().optional().default(null),
  maxTasksPerDay: z.number().int().min(1).max(100_000).nullable().optional().default(null),
  tokenExpiresInDays: z.number().int().min(1).max(3650).nullable().optional().default(null),
})

function summarizeHistory(agent: AgentRecord): Record<string, unknown> {
  return {
    id: agent.id,
    name: agent.name,
    role: agent.role,
    description: agent.description,
    model: agent.model,
    mcpProfile: agent.mcpProfile,
    allowedGroups: agent.allowedGroups,
    limits: agent.limits,
    status: agent.status,
    sessionId: agent.sessionId,
    tokenId: agent.tokenId,
    tokenPrefix: agent.tokenPrefix,
    tokenIssuedAt: agent.tokenIssuedAt,
    createdAt: agent.createdAt,
    updatedAt: agent.updatedAt,
    disabledAt: agent.disabledAt,
    history: agent.history.slice(-20).reverse(),
  }
}

function resolveAgent(store: AgentControlStore, idOrName: string): Promise<AgentRecord | null> {
  return store.getAgent(idOrName)
}

export function registerAgentControlTools(
  server: McpServer,
  deps: {
    agents: AgentControlStore
    tokens: TokenStore
    sources: AgentActivitySources
  },
  context: { sessionId: string; agent: string },
): void {
  const issueToken = async (agent: AgentRecord, expiresInDays: number | null) => {
    const scopes = [
      'memory:read',
      'memory:write',
      'traces:read',
      'traces:write',
      'skills:read',
      'agents:read',
      'agents:command',
      'mcp:call',
    ] as const
    const created = await deps.tokens.create({
      label: `agent:${agent.name}`,
      role: 'agent',
      scopes: [...scopes],
      mcpProfile: (agent.mcpProfile as (typeof MCP_PROFILE_IDS)[number] | null) ?? null,
      mcpAllowedGroups: Array.from(new Set([...agent.allowedGroups, 'agent_self'])).sort(),
      defaultSessionId: agent.sessionId,
      agentId: agent.id,
      expiresInDays,
    })
    const updated = await deps.agents.attachToken(
      agent.id,
      { tokenId: created.record.id, prefix: created.record.prefix },
      context.agent,
      `Token ${created.record.prefix} issued for agent "${agent.name}".`,
    )
    return { token: created.token, record: created.record, agent: updated }
  }

  server.registerTool(
    'agent_create',
    {
      title: 'Register an agent with its own token',
      description:
        'Create a durable agent record (name, role, description, model, MCP profile, allowed tool groups, cost and task limits) and mint its own scoped agent token in the same call. The token is shown once.',
      inputSchema: agentInputSchema,
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    },
    async (args) => {
      try {
        const agent = await deps.agents.createAgent(
          {
            name: args.name,
            role: args.role,
            description: args.description,
            model: args.model,
            mcpProfile: args.mcpProfile ?? null,
            allowedGroups: args.allowedGroups,
            maxCostUsd: args.maxCostUsd ?? null,
            maxTasksPerDay: args.maxTasksPerDay ?? null,
          },
          context.agent,
        )
        const issued = await issueToken(agent, args.tokenExpiresInDays ?? null)
        const limitStatus = (await collectAgentActivity(issued.agent, deps.sources, { limit: 1 })).limitStatus
        return okJsonFreshSecret({
          agent: summarizeHistory(issued.agent),
          limitStatus,
          token: issued.token,
          tokenRecord: issued.record,
          notice: 'Copy this token now; it cannot be retrieved again. Rotate it with agent_rotate_token.',
        })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'agent_list',
    {
      title: 'List registered agents',
      description: 'Return every agent in the control center with status, token prefix, limits and last change time.',
      inputSchema: z.object({
        status: z.enum(AGENT_STATUSES).optional(),
        detail: detailField,
        cursor: cursorField,
        limit: limitField,
        offset: offsetField,
      }),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        const pageArgs = readPageWindow(
          { cursor: args.cursor, offset: args.offset, limit: args.limit },
          { defaultLimit: 50, maxLimit: 500 },
        )
        if (pageArgs.error) return pageArgs.error
        const detail = resolveDetail(args.detail)
        const agents = (await deps.agents.listAgents()).filter((agent) => !args.status || agent.status === args.status)
        const page = paginateItems(agents, pageArgs.window)
        const rows =
          detail === 'full'
            ? page.items.map(summarizeHistory)
            : page.items.map((agent) => ({ id: agent.id, name: agent.name, title: agent.name, status: agent.status }))
        return okJson({
          count: page.returned,
          returned: page.returned,
          detail,
          ...pageMeta(page),
          agents: rows,
        })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'agent_get',
    {
      title: 'Read one agent with its full change history',
      description: 'Return the agent record, its token prefix (never the secret) and its complete change history.',
      inputSchema: z.object({ agentId: z.string().min(1).max(80) }),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        const agent = await resolveAgent(deps.agents, args.agentId)
        if (!agent) return fail(`Agent "${args.agentId}" was not found.`, 'Call agent_list to read the registered ids.')
        const stats = await collectAgentActivity(agent, deps.sources, { limit: 1 })
        return okJson({ agent: summarizeHistory(agent), limitStatus: stats.limitStatus, todayUsage: { costUsd: stats.todayCostUsd, tasks: stats.todayTasks } })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'agent_update',
    {
      title: 'Update an agent record',
      description:
        'Change the name, role, description, model, MCP profile, allowed tool groups or limits of an agent. Every change lands in the agent history.',
      inputSchema: z.object({
        agentId: z.string().min(1).max(80),
        name: z.string().min(2).max(80).optional(),
        role: z.string().min(2).max(120).optional(),
        description: z.string().max(1000).optional(),
        model: z.string().min(1).max(120).optional(),
        mcpProfile: z.enum(MCP_PROFILE_IDS).nullable().optional(),
        allowedGroups: z.array(z.enum(groupIds as [string, ...string[]])).max(64).optional(),
        maxCostUsd: z.number().min(0).max(1_000_000).nullable().optional(),
        maxTasksPerDay: z.number().int().min(1).max(100_000).nullable().optional(),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    },
    async (args) => {
      try {
        const agent = await deps.agents.updateAgent(args.agentId, args, context.agent)
        const limitStatus = (await collectAgentActivity(agent, deps.sources, { limit: 1 })).limitStatus
        return okJson({ agent: summarizeHistory(agent), limitStatus })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'agent_disable',
    {
      title: 'Disable an agent',
      description:
        'Disable an agent so it cannot pick up commands. This is an irreversible action and needs operator consent. The token stays valid until it is revoked.',
      inputSchema: z.object({
        agentId: z.string().min(1).max(80),
        reason: z.string().max(400).optional().default(''),
      }),
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        const agent = await deps.agents.setEnabled(args.agentId, false, context.agent, args.reason)
        return okJson({ agent: summarizeHistory(agent) })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'agent_enable',
    {
      title: 'Enable a disabled agent',
      description: 'Put a disabled agent back in service. Commands that waited in the inbox stay queued.',
      inputSchema: z.object({ agentId: z.string().min(1).max(80) }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        const agent = await deps.agents.setEnabled(args.agentId, true, context.agent)
        return okJson({ agent: summarizeHistory(agent) })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'agent_rotate_token',
    {
      title: 'Rotate the token of an agent',
      description:
        'Revoke the current agent token and mint a new one in one step. The new plaintext token is shown once. This action needs operator consent.',
      inputSchema: z.object({
        agentId: z.string().min(1).max(80),
        expiresInDays: z.number().int().min(1).max(3650).nullable().optional().default(null),
      }),
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: false },
    },
    async (args) => {
      try {
        const agent = await resolveAgent(deps.agents, args.agentId)
        if (!agent) return fail(`Agent "${args.agentId}" was not found.`)
        if (agent.tokenId) await deps.tokens.revoke(agent.tokenId).catch(() => null)
        const issued = await issueToken(agent, args.expiresInDays ?? null)
        return okJsonFreshSecret({
          agent: summarizeHistory(issued.agent),
          token: issued.token,
          notice: 'Copy this token now; the previous token is revoked.',
        })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'agent_revoke_token',
    {
      title: 'Revoke the token of an agent',
      description:
        'Revoke the current agent token so it cannot call the server again. The agent record stays. This action needs operator consent.',
      inputSchema: z.object({ agentId: z.string().min(1).max(80) }),
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        const agent = await resolveAgent(deps.agents, args.agentId)
        if (!agent) return fail(`Agent "${args.agentId}" was not found.`)
        if (agent.tokenId) await deps.tokens.revoke(agent.tokenId).catch(() => null)
        const updated = await deps.agents.clearToken(
          agent.id,
          context.agent,
          `Token ${agent.tokenPrefix ?? ''} revoked for agent "${agent.name}".`,
        )
        return okJson({ agent: summarizeHistory(updated) })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'agent_activity',
    {
      title: 'Recent activity of one agent or the whole fleet',
      description:
        'Read the existing traces, runs, outcomes and cost ledger and return what each agent did: recent calls, last task, state, calls, errors, tokens and cost.',
      inputSchema: z.object({
        agentId: z.string().min(1).max(80).optional(),
        limit: z.number().int().min(1).max(100).optional().default(20),
      }),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        if (args.agentId) {
          const agent = await resolveAgent(deps.agents, args.agentId)
          if (!agent) return fail(`Agent "${args.agentId}" was not found.`)
          const report = await collectAgentActivity(agent, deps.sources, { limit: args.limit })
          const commands = await deps.agents.listCommands({ agentId: agent.id, limit: 20 })
          return okJson({ activity: report, commands, empty: report.calls === 0 && commands.length === 0 })
        }
        const agents = await deps.agents.listAgents()
        const fleet = await collectFleetReport(agents, deps.sources, await deps.agents.listCommands({ limit: 500 }))
        return okJson({ activity: fleet.agents, totals: fleet.totals, empty: agents.length === 0 })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'agent_stats',
    {
      title: 'Fleet statistics for the agent control center',
      description:
        'Return the fleet totals (agents, calls, errors, tokens, cost, open commands) plus per-agent success rate, median latency, top five tools and an activity timeline.',
      inputSchema: z.object({
        agentId: z.string().min(1).max(80).optional(),
      }),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        const agents = await deps.agents.listAgents()
        if (args.agentId) {
          const agent = await resolveAgent(deps.agents, args.agentId)
          if (!agent) return fail(`Agent "${args.agentId}" was not found.`)
          const report = await collectAgentActivity(agent, deps.sources)
          return okJson({ agent: summarizeHistory(agent), stats: report, empty: report.calls === 0 })
        }
        const fleet = await collectFleetReport(agents, deps.sources, await deps.agents.listCommands({ limit: 500 }))
        return okJson({
          totals: fleet.totals,
          stateCounts: fleet.stateCounts,
          stats: fleet.agents,
          empty: agents.length === 0,
          next: agents.length === 0 ? 'Register the first agent with agent_create.' : null,
        })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'agent_command_send',
    {
      title: 'Send a command to an agent inbox',
      description:
        'Queue a command for one agent. The agent reads it with agent_inbox in its own session, acknowledges it with agent_command_ack and returns the result with agent_command_result. A privileged command needs operator consent.',
      inputSchema: z.object({
        agentId: z.string().min(1).max(80),
        text: z.string().min(3).max(4000),
        priority: z.enum(['low', 'normal', 'high']).optional().default('normal'),
        requiresApproval: z
          .boolean()
          .optional()
          .default(false)
          .describe('Mark the command as privileged, so the agent must pass the consent gate before it acts.'),
        approveAction: z.enum(['publish', 'git_push', 'deploy_run', 'home_delete', 'sandbox_exec']).optional(),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    },
    async (args) => {
      try {
        const command = await deps.agents.createCommand({
          agentId: args.agentId,
          text: args.text,
          priority: args.priority,
          createdBy: context.agent,
          requiresApproval: args.requiresApproval,
        })
        return okJson({
          command,
          next: `The agent reads it with agent_inbox (agentId ${command.agentId}).`,
        })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'agent_inbox',
    {
      title: 'Read the command inbox of the calling agent',
      description:
        'Return the queued commands for this agent and mark them as sent. Call it in the agent session; pass agentId only when the session label differs from the registry name.',
      inputSchema: z.object({
        agentId: z.string().min(1).max(80).optional(),
        limit: z.number().int().min(1).max(50).optional().default(20),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    },
    async (args) => {
      try {
        const identity = args.agentId ?? context.agent
        const result = await deps.agents.takeInbox(identity, args.limit)
        if (!result.agent) {
          return fail(
            `Agent "${identity}" was not found, so there is no inbox.`,
            'Pass agentId of a registered agent, or register one with agent_create.',
          )
        }
        return okJson({
          agent: { id: result.agent.id, name: result.agent.name, status: result.agent.status },
          commands: result.commands,
          note: result.note || null,
          next: result.commands.length > 0 ? 'Acknowledge a command with agent_command_ack, then return the result with agent_command_result.' : null,
        })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'agent_command_ack',
    {
      title: 'Acknowledge a command',
      description: 'Move a sent command to ack, so the operator sees that the agent took it.',
      inputSchema: z.object({ commandId: z.string().min(1).max(80) }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        const command = await deps.agents.acknowledgeCommand(args.commandId, context.agent)
        return okJson({ command })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'agent_command_result',
    {
      title: 'Return the result of a command',
      description:
        'Close a command as done or failed with a short result summary. A swarm member result updates the swarm board in the same write.',
      inputSchema: z.object({
        commandId: z.string().min(1).max(80),
        outcome: z.enum(['done', 'failed']),
        resultSummary: z.string().max(2000).optional().default(''),
        error: z.string().max(1000).optional().default(''),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        const command = await deps.agents.finishCommand(args.commandId, {
          outcome: args.outcome,
          resultSummary: args.resultSummary,
          error: args.error,
        })
        return okJson({ command })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'swarm_create',
    {
      title: 'Create a swarm of agents',
      description:
        'Group registered agents into a swarm with a lead, a work mode (parallel, sequential or lead_decides) and the shared task.',
      inputSchema: z.object({
        name: z.string().min(2).max(80),
        task: z.string().min(3).max(4000),
        leadAgentId: z.string().min(1).max(80),
        memberIds: z.array(z.string().min(1).max(80)).min(1).max(16),
        mode: z.enum(SWARM_MODES).optional().default('parallel'),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    },
    async (args) => {
      try {
        const swarm = await deps.agents.createSwarm(args, context.agent)
        return okJson({ swarm, next: `Run it with swarm_run (swarmId ${swarm.id}).` })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'swarm_list',
    {
      title: 'List swarms',
      description: 'Return every swarm with its mode, status, members and the result each member returned.',
      inputSchema: z.object({}),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async () => {
      try {
        const swarms = await deps.agents.listSwarms()
        return okJson({ count: swarms.length, swarms })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'swarm_run',
    {
      title: 'Run a swarm task',
      description:
        'Split the shared task into one command per member according to the mode, queue each command in the member inbox and open the swarm board that shows who does what.',
      inputSchema: z.object({
        swarmId: z.string().min(1).max(80),
        task: z.string().min(3).max(4000).optional(),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    },
    async (args) => {
      try {
        const existing = await deps.agents.getSwarm(args.swarmId)
        if (!existing) return fail(`Swarm "${args.swarmId}" was not found.`, 'Call swarm_list to read the swarm ids.')
        const task = args.task?.trim() || existing.task
        const lead = await resolveAgent(deps.agents, existing.leadAgentId)
        const swarm = await deps.agents.startSwarm(existing.id, (member, mode) => {
          if (mode === 'lead_decides' && lead && member.id === lead.id) {
            const others = existing.memberIds.filter((id) => id !== lead.id)
            return {
              text: `${task}\n\nYou lead this swarm. Decide which member does what, then send each one a command with agent_command_send. Members: ${others.join(', ')}.`,
              priority: 'high' as const,
            }
          }
          if (mode === 'sequential') {
            return {
              text: `${task}\n\nYou run first in this sequential swarm. Finish your part, then return the result with agent_command_result.`,
              priority: 'high' as const,
            }
          }
          return {
            text: `${task}\n\nYou are one member of a parallel swarm led by ${lead?.name ?? existing.leadAgentId}. Work on your part and return the result with agent_command_result.`,
          }
        })
        return okJson({
          swarm,
          next: 'Each member reads its command with agent_inbox and returns a result with agent_command_result. Poll with swarm_status.',
        })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'swarm_status',
    {
      title: 'Read the swarm board',
      description: 'Return the swarm, its member board and the commands each member received, so the operator sees who did what.',
      inputSchema: z.object({ swarmId: z.string().min(1).max(80) }),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        const swarm = await deps.agents.getSwarm(args.swarmId)
        if (!swarm) return fail(`Swarm "${args.swarmId}" was not found.`)
        const commands = (await deps.agents.listCommands({ limit: 500 })).filter((command) => command.swarmId === swarm.id)
        return okJson({ swarm, commands })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'agent_state',
    {
      title: 'Read agent states used by the control center',
      description: 'Return the state vocabulary and what each state means, so an agent report can be read without a key.',
      inputSchema: z.object({}),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async () =>
      okJson({
        states: AGENT_ACTIVITY_STATES,
        meaning: {
          idle: 'No recent activity.',
          working: 'A run is open or a call arrived in the last 2 minutes.',
          waiting: 'The last call succeeded, but nothing is running now.',
          blocked: 'A consent or dependency blocks the next step.',
          error: 'The latest call or outcome failed.',
        },
      }),
  )
}
