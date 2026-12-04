import type { McpServer } from '@modelcontextprotocol/server'
import { z } from 'zod'

import type { AgentContext } from '../lib/context.js'
import { describeError, fail, okJson } from '../lib/result.js'
import type { SecretStore } from '../store/secrets.js'
import type { TraceStore } from '../store/traces.js'

export function registerSecretTools(
  server: McpServer,
  secrets: SecretStore,
  _traces: TraceStore,
  context: AgentContext,
): void {
  server.registerTool(
    'secret_set',
    {
      title: 'Store an encrypted secret',
      description: 'Save a credential encrypted with AES-256-GCM. Reference it later as {{secret:name}} without exposing the plaintext.',
      inputSchema: z.object({
        name: z.string().min(1).max(80),
        value: z.string().min(1).max(16_000),
        description: z.string().max(300).optional(),
        overwrite: z.boolean().optional().default(true),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        const res = await secrets.set({
          name: args.name,
          value: args.value,
          description: args.description,
          overwrite: args.overwrite,
          agent: context.agent,
        })
        return okJson({ status: res.status, secret: res.secret })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'secret_list',
    {
      title: 'List stored secret names',
      description: 'List secret names and metadata only (never returns secret values).',
      inputSchema: z.object({}),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async () => {
      try {
        const items = await secrets.list()
        return okJson({ count: items.length, secrets: items })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'secret_remove',
    {
      title: 'Remove a secret',
      description: 'Delete an encrypted secret from SecretStore by name.',
      inputSchema: z.object({
        name: z.string().min(1).max(80),
      }),
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        const removed = await secrets.remove(args.name)
        return okJson({ name: args.name, removed })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )
}
