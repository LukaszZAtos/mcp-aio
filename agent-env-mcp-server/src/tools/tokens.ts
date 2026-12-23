import type { McpServer } from '@modelcontextprotocol/server'
import { z } from 'zod'

import type { Config } from '../config.js'
import { describeError, fail, okJson, okJsonFreshSecret } from '../lib/result.js'
import { DEFAULT_AGENT_SCOPES, SCOPES, type Scope, type TokenStore } from '../store/tokens.js'

export function registerTokenTools(server: McpServer, tokens: TokenStore, config: Config): void {
  server.registerTool(
    'token_create',
    {
      title: 'Create an agent token',
      description: `Mint a scoped token for another agent or script that talks to the dashboard HTTP API. The plaintext token is returned exactly once — store it where it will be used, never in a file that gets committed.

Args:
  - label (string): who or what the token is for, e.g. "ci-triage-bot".
  - scopes (string[]): any of ${SCOPES.join(', ')}. Default ${DEFAULT_AGENT_SCOPES.join(', ')}.
  - expires_in_days (number): 1-365, default no expiry.

Only agent tokens are created here (admin tokens come from the CLI), so a tool call can never escalate its own privileges.

Returns: JSON {id, label, prefix, scopes, expiresAt, token} where token is the only time the secret is visible.
Use token_list to audit and token_revoke to disable.`,
      inputSchema: z.object({
        label: z.string().min(1).max(80).describe('Who the token is for'),
        scopes: z.array(z.enum(SCOPES)).min(1).optional().describe('Permissions for the token'),
        expires_in_days: z.number().int().min(1).max(365).optional(),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    },
    async (args) => {
      try {
        const { record, token } = await tokens.create({
          label: args.label,
          role: 'agent',
          scopes: (args.scopes ?? DEFAULT_AGENT_SCOPES) as Scope[],
          ...(args.expires_in_days !== undefined ? { expiresInDays: args.expires_in_days } : {}),
        })
        return okJsonFreshSecret({
          id: record.id,
          label: record.label,
          prefix: record.prefix,
          scopes: record.scopes,
          expiresAt: record.expiresAt,
          token,
          warning: 'This is the only time the token is shown. Send it as "Authorization: Bearer <token>".',
          dashboard: `start the console with: agent-env-mcp --ui (default http://${config.uiHost}:${config.uiPort})`,
        })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'token_list',
    {
      title: 'List tokens',
      description: `Audit the issued tokens: label, role, scopes, prefix, uses, last use, expiry and revocation. Secrets are never returned — only the prefix, so a token can be recognised in a log.

Args: none.

Returns: JSON {count, tokens: [{id, label, role, scopes, prefix, createdAt, expiresAt, lastUsedAt, uses, revokedAt, expired, active}]}.
Revoke with token_revoke.`,
      inputSchema: z.object({}),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async () => {
      try {
        const all = await tokens.list()
        return okJson({ count: all.length, active: all.filter((token) => token.active).length, tokens: all })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'token_revoke',
    {
      title: 'Revoke a token',
      description: `Disable a token immediately. Requests already made are unaffected; the next one with that token gets 401.

Args:
  - id (string): the token id or its prefix, e.g. "aenv_1a2b3c4d".

Returns: JSON {revoked: true, id, label, revokedAt}. A miss lists the active ids.`,
      inputSchema: z.object({
        id: z.string().min(1).max(120),
      }),
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        const revoked = await tokens.revoke(args.id)
        if (!revoked) {
          const all = await tokens.list()
          return fail(
            `No token matching "${args.id}".`,
            all.length > 0 ? `Known tokens: ${all.map((token) => `${token.prefix} (${token.label})`).join(', ')}.` : 'No tokens have been created yet.',
          )
        }
        return okJson({ revoked: true, id: revoked.id, label: revoked.label, revokedAt: revoked.revokedAt })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )
}
