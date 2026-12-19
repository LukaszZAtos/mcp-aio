import type { McpServer } from '@modelcontextprotocol/server'
import { z } from 'zod'

import { lookupCapabilities } from '../lib/capabilities.js'
import { currentRequestLang } from '../lib/request-lang.js'
import { describeError, fail, okJson } from '../lib/result.js'

const capabilityToolSchema = z.object({
  name: z.string(),
  profiles: z.array(z.string()),
})

const capabilityMatchSchema = z.object({
  id: z.string(),
  category: z.string(),
  status: z.enum(['full', 'partial', 'none']),
  statusLabel: z.string().min(1).describe('label'),
  score: z.number(),
  tools: z.array(capabilityToolSchema),
  profiles: z.array(z.string()),
  limitation: z.string(),
  missing: z.string().nullable(),
  nearestAlternative: z
    .object({
      categoryId: z.string(),
      category: z.string(),
      tools: z.array(z.string()),
      note: z.string(),
    })
    .nullable(),
  group: z.string().nullable(),
})

const capabilityOutputSchema = z.object({
  query: z.string(),
  count: z.number(),
  matches: z.array(capabilityMatchSchema),
  hint: z.string().nullable(),
})

export function registerDiscoveryTools(server: McpServer): void {
  server.registerTool(
    'capability_lookup',
    {
      title: 'Look up whether the server can do a task',
      description:
        'Answer a natural-language question or category name with matching capability categories, their status, the tools that do the work, the profiles where those tools are available, the limitation, and what is missing with the nearest alternative. Use tool_search for exact tool names instead.',
      inputSchema: z.object({
        query: z.string().min(1).max(500),
        limit: z.number().int().min(1).max(10).optional().default(3),
      }),
      outputSchema: capabilityOutputSchema,
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        return okJson(lookupCapabilities(args.query, args.limit, currentRequestLang()))
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )
}
