import type { McpServer } from '@modelcontextprotocol/server'
import { z } from 'zod'

import { catalogAddInput, findCatalogEntry, searchCatalog } from '../lib/mcp-catalog.js'
import { describeError, fail, okJson } from '../lib/result.js'
import type { McpBridgeService } from '../store/bridge.js'
import type { SecretStore } from '../store/secrets.js'

export function registerBridgeTools(server: McpServer, bridge: McpBridgeService, secrets?: SecretStore): void {
  const secretNames = async (): Promise<string[]> => {
    if (!secrets) return []
    try {
      return (await secrets.list()).map((meta) => meta.name)
    } catch {
      return []
    }
  }

  server.registerTool(
    'mcp_catalog_list',
    {
      title: 'Search the catalogue of known MCP servers',
      description:
        'List installable MCP server presets with their transport, command or URL, and the SecretStore names each one needs; a preset is marked ready only when those secrets already exist.',
      inputSchema: z.object({
        query: z.string().max(120).optional().describe('Match against id, name, description and category'),
      }),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        const available = await secretNames()
        const matches = searchCatalog(args.query ?? '', available)
        return okJson({
          count: matches.length,
          readyCount: matches.filter((match) => match.ready).length,
          secretsAvailable: available.length,
          matches,
        })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'mcp_catalog_install',
    {
      title: 'Install an MCP server preset into the bridge',
      description:
        'Register one catalogue preset as an external MCP server, refusing to continue when a required SecretStore entry is missing so no bridge is created with an empty token.',
      inputSchema: z.object({
        id: z.string().min(2).max(60).describe('Catalogue preset id, for example filesystem or github'),
        secretName: z
          .string()
          .max(100)
          .optional()
          .describe('SecretStore name to use instead of the preset default; never a raw token'),
        syncNow: z.boolean().optional().default(true).describe('Connect and discover tools after registration'),
        exposeNativeTools: z
          .boolean()
          .optional()
          .default(false)
          .describe('Mount the discovered tools as first-class bridge_* tools'),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true },
    },
    async (args) => {
      try {
        const entry = findCatalogEntry(args.id)
        if (!entry) return fail(`unknown catalogue preset "${args.id}"; call mcp_catalog_list to see the ids`)
        const available = await secretNames()
        const needed = args.secretName ? [args.secretName] : entry.requiredSecrets
        const missing = needed.filter((name) => available.length > 0 && !available.includes(name))
        if (needed.length > 0 && !secrets) {
          return fail(`preset "${entry.id}" needs a secret but no SecretStore is wired into this server`)
        }
        if (missing.length > 0) {
          return fail(
            `preset "${entry.id}" needs the SecretStore entry ${missing.map((name) => `"${name}"`).join(', ')}; add it first so no bridge is created with an empty token`,
          )
        }
        const created = await bridge.add({
          ...catalogAddInput(entry, { secretName: args.secretName }),
          exposeNativeTools: args.exposeNativeTools,
        })
        if (!args.syncNow) return okJson({ server: created, synced: false, preset: entry.id })
        try {
          const synced = await bridge.sync(created.id)
          return okJson({ server: synced, synced: true, preset: entry.id })
        } catch (syncError) {
          return okJson({
            server: created,
            synced: false,
            preset: entry.id,
            syncError: describeError(syncError),
          })
        }
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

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
          servers,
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
            return okJson({ server: synced, synced: true })
          } catch (syncErr) {
            return okJson({
              server: (await bridge.get(created.id)) ?? created,
              synced: false,
              syncWarning: describeError(syncErr),
            })
          }
        }
        return okJson({ server: created, synced: false })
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
        return okJson({ server: serverRecord, discoveredTools: serverRecord.tools.length })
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
        const outcome = await bridge.callTool(args.serverId, args.toolName, args.arguments)
        return okJson(outcome)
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
        return okJson({ server: updated })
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
        return okJson({ server: repinned })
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
        return okJson(await bridge.remove(args.serverId))
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )
}
