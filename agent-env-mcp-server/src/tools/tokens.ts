import type { McpServer } from '@modelcontextprotocol/server'
import { z } from 'zod'

import type { Config } from '../config.js'
import { describeError, fail, okJson } from '../lib/result.js'
import { SCOPES, type TokenStore } from '../store/tokens.js'
import { MCP_PROFILE_IDS } from './env.js'

export function registerTokenTools(server: McpServer, tokens: TokenStore, _config: Config): void {
  server.registerTool(
    'token_create',
    {
      title: 'Create a scoped agent API token',
      description: 'Mint a new aenv_* bearer token stored as a SHA-256 hash with optional MCP profile/group ceiling and pinned default session ID. The plaintext token is returned only once.',
      inputSchema: z.object({
        label: z.string().min(1).max(80),
        role: z.enum(['admin', 'agent']).optional().default('agent'),
        scopes: z.array(z.enum(SCOPES)).optional(),
        mcpProfile: z.enum(MCP_PROFILE_IDS).nullable().optional(),
        mcpAllowedGroups: z.array(z.string().min(1).max(40)).max(32).nullable().optional(),
        defaultSessionId: z.string().min(3).max(64).nullable().optional(),
        expiresInDays: z.number().int().min(1).max(3650).nullable().optional(),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    },
    async (args) => {
      try {
        const created = await tokens.create(args)
        return {
          content: [
            {
              type: 'text',
              text: JSON.stringify(
                {
                  record: created.record,
                  token: created.token,
                  notice: 'Copy this token now; it cannot be retrieved again.',
                },
                null,
                2,
              ),
            },
          ],
        }
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'token_list',
    {
      title: 'List API tokens',
      description: 'List token metadata, prefixes, scopes, and active/revoked status.',
      inputSchema: z.object({}),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async () => {
      try {
        const items = await tokens.list()
        return okJson({ count: items.length, tokens: items })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'token_revoke',
    {
      title: 'Revoke an API token',
      description: 'Immediately revoke an API token by its ID.',
      inputSchema: z.object({
        id: z.string().min(1).max(80),
      }),
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        const revoked = await tokens.revoke(args.id)
        if (!revoked) return fail(`Token "${args.id}" not found.`)
        return okJson({ token: revoked })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )
}
