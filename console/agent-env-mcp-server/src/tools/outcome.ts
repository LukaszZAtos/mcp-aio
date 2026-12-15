import type { McpServer } from '@modelcontextprotocol/server'
import { z } from 'zod'

import { describeError, fail, okJson } from '../lib/result.js'
import { cursorField, detailField, limitField, offsetField, pageMeta, paginateItems, readPageWindow, resolveDetail } from '../lib/tool-results.js'
import { OutcomeStore, type OutcomeStatus } from '../store/outcomes.js'

const OUTCOME_VALUES = ['success', 'partial', 'failed', 'unknown'] as const

/**
 * The ledger tools. `outcome_query` and `outcome_summary` read the JSONL file
 * on every call, so a second process or a restart sees the same history.
 */
export function registerOutcomeTools(server: McpServer, store: OutcomeStore): void {
  server.registerTool(
    'outcome_record',
    {
      title: 'Record the outcome of a piece of work',
      description:
        'Append one line to the outcome ledger: what kind of work, whether it succeeded, and the evidence behind that verdict. Test runs record themselves through `test_run`; this tool records a verdict from anywhere else (a human review, a deploy health check, a diff read). Append-only: nothing is rewritten. Returns the stored record and whether the line reached the disk.',
      inputSchema: z.object({
        outcome: z.enum(OUTCOME_VALUES).describe('success, partial, failed or unknown'),
        source: z.string().min(1).max(40).default('manual').describe('Where the verdict came from: manual, deploy, review, ...'),
        kind: z.string().min(1).max(60).default('manual').describe('The exact action, for example deploy_run or human_review'),
        note: z.string().max(1000).optional().describe('One sentence a reader needs to understand the verdict'),
        project: z.string().max(400).optional().describe('Project the work belongs to, relative to the workspace'),
        taskId: z.string().max(80).optional(),
        sessionId: z.string().max(80).optional(),
        agent: z.string().max(80).optional(),
        previousRunId: z
          .string()
          .max(80)
          .optional()
          .describe('Run this one follows, when it is a retry or a rerun'),
        evidence: z
          .record(z.string(), z.unknown())
          .optional()
          .describe('Small JSON object: url, exitCode, summary, failures, diff, whatever proves the verdict'),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    },
    async (args) => {
      try {
        const { evidence, ...rest } = args
        const result = await store.record({
          ...rest,
          evidence: {
            ...(evidence ?? {}),
            ...(args.note ? { note: args.note } : {}),
            ...(args.project ? { project: args.project } : {}),
          },
        })
        return okJson({
          ok: result.ok,
          recorded: result.ok,
          file: store.filePath,
          record: result.record,
          ...(result.error ? { error: result.error } : {}),
        })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'outcome_query',
    {
      title: 'Read the outcome ledger with filters',
      description:
        'Return stored outcome records, newest first by default, filtered by source, kind, outcome, project, runId or a time range, plus the trend for the matched window. A damaged line is skipped and counted in `skippedLines`; it never hides the rest. Reads the file on disk, so it answers after a restart.',
      inputSchema: z.object({
        source: z.string().max(40).optional(),
        kind: z.string().max(60).optional(),
        outcome: z.enum(OUTCOME_VALUES).optional(),
        project: z.string().max(400).optional(),
        runId: z.string().max(80).optional().describe('Match a test run or a linked run id'),
        since: z.string().max(40).optional().describe('Inclusive ISO timestamp lower bound'),
        until: z.string().max(40).optional().describe('Inclusive ISO timestamp upper bound'),
        order: z.enum(['newest', 'oldest']).default('newest'),
        limit: limitField,
        cursor: cursorField,
        offset: offsetField,
        detail: detailField,
        includeTrend: z.boolean().default(true),
      }),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        const pageArgs = readPageWindow(
          { cursor: args.cursor, offset: args.offset, limit: args.limit },
          { defaultLimit: 20, maxLimit: 500 },
        )
        if (pageArgs.error) return pageArgs.error
        const { includeTrend, ...filter } = args
        const detail = resolveDetail(args.detail)
        const { records: all, skippedLines } = await store.all()
        const matched = all.filter((record) => {
          if (filter.source && record.source !== filter.source) return false
          if (filter.kind && record.kind !== filter.kind) return false
          if (filter.outcome && record.outcome !== filter.outcome) return false
          if (filter.project && record.evidence?.project !== filter.project) return false
          if (filter.runId && record.evidence?.runId !== filter.runId) return false
          if (filter.since && record.at < filter.since) return false
          if (filter.until && record.at > filter.until) return false
          return true
        })
        const ordered = filter.order === 'oldest' ? matched : [...matched].reverse()
        const page = paginateItems(ordered, pageArgs.window)
        const records =
          detail === 'full'
            ? page.items
            : page.items.map((record) => ({
                id: record.id,
                at: record.at,
                source: record.source,
                kind: record.kind,
                outcome: record.outcome,
              }))
        const result = {
          records,
          total: page.total,
          count: page.returned,
          returned: page.returned,
          detail,
          ...pageMeta(page),
          skippedLines,
          file: store.filePath,
        }
        if (!includeTrend) return okJson(result)
        const trend = await store.trend({
          source: filter.source,
          kind: filter.kind,
          project: filter.project,
          since: filter.since,
          until: filter.until,
          order: filter.order,
          limit: page.limit,
        })
        return okJson({ ...result, trend })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'outcome_summary',
    {
      title: 'Summarise the outcome ledger as a trend',
      description:
        'Return the numbers behind the ledger: how many runs in the window, green, red and unknown, the success rate, the current streak, the last failure and the last success, the median duration, and a breakdown per project and per source. Counts come from stored lines, never from a model. Empty ledger returns zeros with `successRate: null`.',
      inputSchema: z.object({
        project: z.string().max(400).optional(),
        source: z.string().max(40).optional(),
        kind: z.string().max(60).optional(),
        since: z.string().max(40).optional(),
        until: z.string().max(40).optional(),
        limit: z.number().int().min(1).max(500).default(50).describe('How many newest records form the window'),
      }),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        return okJson(await store.trend(args))
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )
}

export type { OutcomeStatus }
