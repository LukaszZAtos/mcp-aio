import { z } from 'zod'

/**
 * Output schemas for the three MCP Apps tools. They live here, next to the
 * tools, and their raw shapes are registered in `lib/tool-surface.ts` so the
 * catalogue and the structured-output tests see the same list of tools.
 */

const diffLineSchema = z.object({
  kind: z.enum(['add', 'del', 'context']),
  text: z.string(),
})

export const mcpAppsStatusOutput = z
  .object({
    ok: z.boolean(),
    generatedAt: z.string(),
    server: z.object({ name: z.string(), version: z.string() }),
    tools: z.object({
      total: z.number(),
      groups: z.number(),
      profiles: z.array(
        z.object({
          id: z.string(),
          name: z.string(),
          toolCount: z.number(),
          access: z.enum(['read', 'write']),
        }),
      ),
    }),
    lastEval: z
      .object({
        id: z.string(),
        suiteId: z.string(),
        suiteName: z.string(),
        passed: z.boolean(),
        passedAssertions: z.number(),
        totalAssertions: z.number(),
        tokensUsed: z.number(),
        durationMs: z.number(),
        createdAt: z.string(),
      })
      .nullable(),
    lastTrace: z
      .object({
        id: z.string(),
        ts: z.string(),
        kind: z.string(),
        status: z.string(),
        tool: z.string().nullable(),
        durationMs: z.number().nullable(),
      })
      .nullable(),
  })
  .passthrough()

export const mcpAppsDiffOutput = z
  .object({
    ok: z.boolean(),
    generatedAt: z.string(),
    isRepo: z.boolean(),
    path: z.string().nullable(),
    staged: z.boolean(),
    truncated: z.boolean(),
    originalChars: z.number(),
    stats: z.object({ files: z.number(), additions: z.number(), deletions: z.number() }),
    hunks: z.array(z.object({ header: z.string(), lines: z.array(diffLineSchema) })),
    diff: z.string(),
  })
  .passthrough()

export const mcpAppsBudgetOutput = z
  .object({
    ok: z.boolean(),
    generatedAt: z.string(),
    total: z.number(),
    envelopes: z.array(
      z.object({
        id: z.string(),
        scope: z.string(),
        ref: z.string(),
        note: z.string(),
        limitUsd: z.number(),
        limitTokens: z.number(),
        degradeAtPct: z.number(),
        hardStopPct: z.number(),
        spendUsd: z.number(),
        spendTokens: z.number(),
        usedPct: z.number().nullable(),
        remainingUsd: z.number(),
        remainingTokens: z.number(),
        calls: z.number(),
        state: z.enum(['ok', 'degrade', 'stop']),
      }),
    ),
    totals: z.object({ limitUsd: z.number(), spendUsd: z.number(), remainingUsd: z.number(), calls: z.number() }),
    journal: z.object({
      total: z.number(),
      skippedLines: z.number(),
      recent: z.array(
        z.object({
          id: z.string(),
          at: z.string(),
          type: z.string(),
          envelopeId: z.string().nullable(),
          reason: z.string(),
          spendUsd: z.number().nullable(),
          limitUsd: z.number().nullable(),
        }),
      ),
    }),
  })
  .passthrough()

/** Raw shapes merged into SURFACE_OUTPUT_SHAPES in lib/tool-surface.ts. */
export const MCP_APPS_OUTPUT_SHAPES = {
  mcp_apps_status: mcpAppsStatusOutput.shape,
  mcp_apps_diff: mcpAppsDiffOutput.shape,
  mcp_apps_budget: mcpAppsBudgetOutput.shape,
} satisfies Record<string, z.ZodRawShape>
