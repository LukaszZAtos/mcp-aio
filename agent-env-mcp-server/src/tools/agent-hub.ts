import type { McpServer } from '@modelcontextprotocol/server'
import { z } from 'zod'

import { describeError, fail, okJson } from '../lib/result.js'

export interface AgentHubMcpBridge {
  listFleet: (includeInactive?: boolean) => Promise<Record<string, unknown>>
  dispatchToAgent: (input: {
    agent: string
    command: string
    mode?: 'auto' | 'mcp_pipeline' | 'ai_run'
  }) => Promise<Record<string, unknown>>
  launchSwarm: (input: {
    swarm: string
    missionPrompt: string
    maxMissionBudgetUsd?: number | null
  }) => Promise<Record<string, unknown>>
  getLiveActivity: (input: {
    agent?: string
    limit?: number
  }) => Promise<Record<string, unknown>>
}

export function registerAgentHubTools(
  server: McpServer,
  getBridge: () => AgentHubMcpBridge | undefined,
): void {
  server.registerTool(
    'agent_hub_list',
    {
      title: 'List managed agents, presence heartbeats, quotas, costs, and swarms',
      description:
        'Returns the live fleet roster from Agent Command & Swarm Hub: registered specialist agents, external online/busy heartbeat status, active MCP token quotas, per-agent USD spend vs monthly budget, and configured multi-agent swarms.',
      inputSchema: z.object({
        includePaused: z.boolean().optional().default(true).describe('Include paused agents in the returned roster'),
      }),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      const bridge = getBridge()
      if (!bridge) {
        return okJson({
          available: false,
          message: 'Most Agent Command & Swarm Hub nie jest podłączony w tym trybie uruchomienia.',
          agents: [],
          swarms: [],
        })
      }
      try {
        const data = await bridge.listFleet(args.includePaused)
        return okJson({ available: true, ...data })
      } catch (err) {
        return fail(describeError(err))
      }
    },
  )

  server.registerTool(
    'agent_hub_dispatch',
    {
      title: 'Delegate a command to a managed specialist agent',
      description:
        'Dispatches an operational task or command directly to a registered specialist agent (matched by agent ID or slug), running least-privilege MCP planning, workflow matching, cost attribution, and returning the structured result.',
      inputSchema: z.object({
        agent: z.string().min(2).max(80).describe('Target managed agent ID (e.g. agent_arch_lead) or slug'),
        command: z.string().min(3).max(4000).describe('Clear task or instruction for the specialist agent'),
        mode: z.enum(['auto', 'mcp_pipeline', 'ai_run']).optional().default('auto'),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true },
    },
    async (args) => {
      const bridge = getBridge()
      if (!bridge) {
        return fail('Most Agent Command & Swarm Hub nie jest podłączony w tej instancji serwera.')
      }
      try {
        const result = await bridge.dispatchToAgent({
          agent: args.agent,
          command: args.command,
          mode: args.mode,
        })
        return okJson(result)
      } catch (err) {
        return fail(describeError(err))
      }
    },
  )

  server.registerTool(
    'agent_hub_swarm_launch',
    {
      title: 'Launch a parallel multi-agent swarm mission with USD circuit breaker',
      description:
        'Triggers a coordinated multi-agent swarm (matched by swarm ID or name) with parallel scoped MCP tool execution per member, shared blackboard synthesis, and a hard USD budget circuit breaker.',
      inputSchema: z.object({
        swarm: z.string().min(2).max(80).describe('Target swarm ID (e.g. swarm_release_guard) or swarm name'),
        missionPrompt: z.string().min(4).max(3000).describe('Mission objective for the swarm to execute'),
        maxMissionBudgetUsd: z
          .number()
          .positive()
          .max(10_000)
          .optional()
          .describe('Optional hard USD cap for this mission; trips circuit breaker immediately if exceeded'),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true },
    },
    async (args) => {
      const bridge = getBridge()
      if (!bridge) {
        return fail('Most Agent Command & Swarm Hub nie jest podłączony w tej instancji serwera.')
      }
      try {
        const result = await bridge.launchSwarm({
          swarm: args.swarm,
          missionPrompt: args.missionPrompt,
          maxMissionBudgetUsd: args.maxMissionBudgetUsd ?? null,
        })
        return okJson(result)
      } catch (err) {
        return fail(describeError(err))
      }
    },
  )

  server.registerTool(
    'agent_hub_activity',
    {
      title: 'Inspect live fleet activity stream and external agent heartbeats',
      description:
        'Returns recent real-time commands, scoped MCP tool calls, swarm turns, and external CLI/IDE agent presence heartbeats (online/busy/idle/offline).',
      inputSchema: z.object({
        agent: z.string().max(80).optional().describe('Optional agent ID or slug filter'),
        limit: z.number().int().min(1).max(100).optional().default(25),
      }),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      const bridge = getBridge()
      if (!bridge) {
        return okJson({ available: false, activity: [], externalPresence: [] })
      }
      try {
        const result = await bridge.getLiveActivity({
          agent: args.agent,
          limit: args.limit,
        })
        return okJson({ available: true, ...result })
      } catch (err) {
        return fail(describeError(err))
      }
    },
  )
}
