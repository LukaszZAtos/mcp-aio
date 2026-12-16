import type { McpServer } from '@modelcontextprotocol/server'
import { z } from 'zod'

import { convertTime } from '../lib/time-convert.js'
import { describeError, fail, okJson } from '../lib/result.js'

const timeOutputSchema = z.object({
  timezone: z.string(),
  fromTimezone: z.string().nullable(),
  input: z.string().nullable(),
  iso: z.string(),
  date: z.string(),
  time: z.string(),
  formatted: z.string(),
  weekday: z.string(),
  offsetMinutes: z.number(),
  offset: z.string(),
  epochMs: z.number(),
  isDst: z.boolean(),
  warnings: z.array(z.string()),
})

export function registerTimeTools(server: McpServer): void {
  server.registerTool(
    'time_convert',
    {
      title: 'Convert time between IANA time zones',
      description:
        'Convert an ISO instant, local date/time or HH:MM between IANA time zones, or return the current time in a zone. Use task_list to read stored tasks instead.',
      inputSchema: z.object({
        time: z.string().max(100).optional(),
        timezone: z.string().max(80).optional().default('UTC'),
        fromTimezone: z.string().max(80).optional(),
      }),
      outputSchema: timeOutputSchema,
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        const result = convertTime({
          time: args.time,
          timezone: args.timezone,
          fromTimezone: args.fromTimezone,
        })
        return okJson(result)
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )
}
