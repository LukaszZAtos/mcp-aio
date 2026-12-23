import { join } from 'node:path'
import type { McpServer } from '@modelcontextprotocol/server'
import { z } from 'zod'

import { auditBridgeUpstreams } from '../lib/bridge-audit.js'
import { describeError, fail, okJson } from '../lib/result.js'
import { bridgeServersForModel, type McpBridgeService } from '../store/bridge.js'
import { TOOL_GROUPS } from './env.js'

export interface BridgeToolOptions {
  auditFile?: string
  auditPathLabel?: string
  knownTools?: string[]
  /** Applies the bridge trust policy (allowlist, egress fields, budget, circuit, timeout). */
  guardCall?: <T extends { isError?: boolean }>(
    serverId: string,
    toolName: string,
    args: Record<string, unknown>,
    run: (sanitizedArgs: Record<string, unknown>) => Promise<T>,
  ) => Promise<T>
}

export function registerBridgeTools(server: McpServer, bridge: McpBridgeService,
  upstream?: (serverId: string, tool: string, args: Record<string, unknown>) => Promise<{ data: unknown; isError: boolean }>,
  options?: BridgeToolOptions,
): void {
  server.registerTool(
    'mcp_bridge_list',
    {
      title: 'List connected external MCP servers and bridged tools',
      description: 'Return all registered external MCP bridge servers (HTTP/SSE/stdio), their status, and cached tool catalogs.',
      inputSchema: z.object({}),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async () => {
      try {
        const servers = await bridge.list()
        return okJson({
          count: servers.length,
          totalBridgedTools: servers.reduce((sum, s) => sum + s.tools.length, 0),
          servers: bridgeServersForModel(servers),
        })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'mcp_bridge_add',
    {
      title: 'Register an external MCP server in the bridge',
      description: 'Connect an external MCP server (streamable-http, sse, or stdio) using an optional SecretStore credential reference. Protected by the Approval Gate.',
      inputSchema: z.object({
        name: z.string().min(1).max(80).describe('Human-friendly label for the external MCP server'),
        transport: z.enum(['streamable-http', 'sse', 'stdio']).default('streamable-http'),
        url: z.string().max(1000).optional().describe('HTTP/HTTPS MCP endpoint URL (for streamable-http or sse)'),
        command: z.string().max(200).optional().describe('Allowed stdio binary (node, npx, uvx, python3, tsx, bun, deno)'),
        args: z.array(z.string().max(300)).max(40).optional().describe('CLI arguments for stdio transport'),
        secretName: z.string().max(100).optional().describe('Optional secret name from SecretStore (never pass raw tokens)'),
        authHeaderName: z.string().max(60).optional().describe('HTTP header name for secret (default: Authorization)'),
        authPrefix: z.string().max(40).optional().describe('Header prefix (default: "Bearer ")'),
        envVarName: z.string().max(64).optional().describe('Environment variable name for stdio secret injection'),
        syncNow: z.boolean().default(true).describe('Immediately connect and discover tools after registration'),
        exposeNativeTools: z
          .boolean()
          .default(false)
          .describe('Mount discovered external tools directly as first-class bridge_* MCP tools'),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true },
    },
    async (args) => {
      try {
        const created = await bridge.add({
          name: args.name,
          transport: args.transport,
          url: args.url ?? null,
          command: args.command ?? null,
          args: args.args ?? [],
          secretName: args.secretName ?? null,
          authHeaderName: args.authHeaderName,
          authPrefix: args.authPrefix,
          envVarName: args.envVarName ?? null,
          exposeNativeTools: args.exposeNativeTools,
        })
        if (args.syncNow) {
          try {
            const synced = await bridge.sync(created.id)
            return okJson({ server: bridgeServersForModel([synced])[0], synced: true })
          } catch (syncErr) {
            const fallback = (await bridge.get(created.id)) ?? created
            return okJson({
              server: bridgeServersForModel([fallback])[0],
              synced: false,
              syncWarning: describeError(syncErr),
            })
          }
        }
        return okJson({ server: bridgeServersForModel([created])[0], synced: false })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'mcp_bridge_sync',
    {
      title: 'Refresh tool catalog from a bridged MCP server',
      description: 'Connect to an external MCP server and refresh its available tools and schemas.',
      inputSchema: z.object({
        serverId: z.string().min(1).max(80).describe('Bridged server ID (from mcp_bridge_list)'),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: true },
    },
    async (args) => {
      try {
        const serverRecord = await bridge.sync(args.serverId)
        return okJson({ server: bridgeServersForModel([serverRecord])[0], discoveredTools: serverRecord.tools.length })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'mcp_bridge_call',
    {
      title: 'Invoke a tool on a bridged external MCP server',
      description: 'Forward a tool call to an enabled external MCP server registered in the bridge. Protected by the Approval Gate.',
      inputSchema: z.object({
        serverId: z.string().min(1).max(80).describe('Bridged server ID'),
        toolName: z.string().min(1).max(160).describe('Exact tool name on the external MCP server'),
        arguments: z.record(z.string(), z.unknown()).default({}).describe('Tool arguments object'),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true },
    },
    async (args) => {
      try {
        const invoke = async (callArgs: Record<string, unknown>) => {
          if (args.serverId.startsWith('upstream:')) {
            if (!upstream) return fail('Upstream unavailable.')
            const response = await upstream(args.serverId, args.toolName, callArgs)
            return { ...okJson(response.data), isError: response.isError }
          }
          const outcome = await bridge.callTool(args.serverId, args.toolName, callArgs)
          return okJson(outcome)
        }
        if (args.serverId.startsWith('upstream:') || !options?.guardCall) {
          return await invoke(args.arguments)
        }
        return await options.guardCall(args.serverId, args.toolName, args.arguments, invoke)
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'mcp_bridge_toggle',
    {
      title: 'Enable/disable a bridged MCP server or native tool mounting',
      description: 'Update enabled or exposeNativeTools flags for a registered external MCP server. Protected by the Approval Gate.',
      inputSchema: z.object({
        serverId: z.string().min(1).max(80).describe('Bridged server ID'),
        enabled: z.boolean().optional().describe('Enable or pause forwarding calls to this server'),
        exposeNativeTools: z.boolean().optional().describe('Expose synced tools directly as bridge_* MCP tools'),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        if (args.enabled === undefined && args.exposeNativeTools === undefined) {
          return fail('Specify at least one of "enabled" or "exposeNativeTools".')
        }
        const updated = await bridge.updateOptions(args.serverId, {
          enabled: args.enabled,
          exposeNativeTools: args.exposeNativeTools,
        })
        return okJson({ server: bridgeServersForModel([updated])[0] })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'mcp_bridge_audit',
    {
      title: 'Audit bridged external MCP upstreams read-only',
      description:
        'Audit configured bridged MCP upstreams read-only: list pinned hashes, fetch fresh or cached tools/list, scan tool descriptions and server instructions for poisoning, and diff new, removed or changed tools. When to use: you need drift or injection review of bridged upstreams; not to repin, remove or call upstreams (use mcp_bridge_repin after review). Returns: compact summary by default, detail "full" for everything; side effects: writes the full audit log under the audit path only, never changes pins, removes or calls an upstream.',
      inputSchema: z.object({
        serverId: z.string().min(1).max(80).optional().describe('Audit only this bridged server ID; omit to audit every configured upstream'),
        detail: z.enum(['compact', 'full']).default('compact').describe('compact summary (risk lines and drift) or full (all tools, hashes, instructions and findings)'),
        refresh: z.boolean().default(true).describe('Try a fresh tools/list; false reads the cached copy only'),
        timeoutMs: z.number().int().min(500).max(30_000).default(5_000).describe('Per-upstream live fetch timeout in milliseconds'),
      }),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        const report = await auditBridgeUpstreams(
          {
            list: () => bridge.list(),
            probe: (record, probeOptions) => bridge.probeForAudit(record, probeOptions),
            auditFile: options?.auditFile ?? join(process.cwd(), 'audit', 'bridge-audit.json'),
            auditPathLabel: options?.auditPathLabel ?? 'audit/bridge-audit.json',
            knownTools: options?.knownTools ?? TOOL_GROUPS.flatMap((group) => group.tools),
          },
          {
            ...(args.serverId ? { serverId: args.serverId } : {}),
            detail: args.detail,
            refresh: args.refresh,
            timeoutMs: args.timeoutMs,
          },
        )
        return okJson(report)
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'mcp_bridge_repin',
    {
      title: 'Approve and re-pin SHA-256 tool hashes for a quarantined bridged MCP server',
      description:
        'Accept the latest synced tool descriptions and input schemas for an external MCP server, update its pinned SHA-256 fingerprint, and lift Tool-Poisoning quarantine. Protected by the Approval Gate.',
      inputSchema: z.object({
        serverId: z.string().min(1).max(80).describe('Bridged server ID to re-pin'),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        const repinned = await bridge.repin(args.serverId)
        return okJson({ server: bridgeServersForModel([repinned])[0] })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'mcp_bridge_remove',
    {
      title: 'Remove an external MCP server from the bridge',
      description: 'Unregister an external MCP server from the bridge. Protected by the Approval Gate.',
      inputSchema: z.object({
        serverId: z.string().min(1).max(80).describe('Bridged server ID to remove'),
      }),
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: false },
    },
    async (args) => {
      try {
        const removed = await bridge.remove(args.serverId)
        return okJson(removed)
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )
}
