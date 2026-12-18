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
    approvals: z.object({
      enabled: z.boolean(),
      restricted: z.boolean(),
      statusCounts: z
        .object({
          pending: z.number(),
          approved: z.number(),
          rejected: z.number(),
          expired: z.number(),
          consumed: z.number(),
        })
        .nullable(),
      items: z.array(
        z.object({
          id: z.string(),
          tool: z.string(),
          action: z.string().nullable(),
          status: z.enum(['pending', 'approved', 'rejected', 'expired', 'consumed']),
          tokenId: z.string().nullable(),
          createdAt: z.string().nullable(),
          expiresAt: z.string().nullable(),
        }),
      ),
    }),
    decision: z
      .object({
        ok: z.boolean(),
        id: z.string(),
        status: z.enum(['pending', 'approved', 'rejected', 'expired', 'consumed']),
        decidedAt: z.string().nullable(),
      })
      .nullable()
      .optional(),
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
    tokenBudgets: z.object({
      restricted: z.boolean(),
      defaultMode: z.enum(['report', 'enforce']),
      defaultWarningPct: z.number(),
      items: z.array(
        z.object({
          tokenId: z.string(),
          label: z.string().nullable(),
          role: z.string().nullable(),
          active: z.boolean().nullable(),
          configured: z.boolean(),
          budget: z
            .object({
              period: z.enum(['day', 'week', 'month']),
              limitTokens: z.number().nullable(),
              limitUsd: z.number().nullable(),
              warningPct: z.number(),
              mode: z.enum(['report', 'enforce']),
              inputUsdPerMTok: z.number().nullable(),
              outputUsdPerMTok: z.number().nullable(),
            })
            .nullable(),
          snapshot: z
            .object({
              configured: z.literal(true),
              scope: z.literal('token'),
              period: z.enum(['day', 'week', 'month']),
              mode: z.enum(['report', 'enforce']),
              state: z.enum(['ok', 'warning', 'stop']),
              warningPct: z.number(),
              usedTokens: z.number(),
              limitTokens: z.number().nullable(),
              remainingTokens: z.number().nullable(),
              usedTokensPct: z.number().nullable(),
              usedUsd: z.number(),
              limitUsd: z.number().nullable(),
              remainingUsd: z.number().nullable(),
              usedUsdPct: z.number().nullable(),
              usedPct: z.number(),
              calls: z.number(),
              windowStart: z.string(),
              windowEnd: z.string(),
              resetsAt: z.string(),
              retryAfterSeconds: z.number(),
              exceeded: z.boolean(),
              exceededBy: z.enum(['tokens', 'usd']).nullable(),
              blocked: z.boolean(),
              message: z.string(),
              hint: z.string(),
            })
            .nullable(),
          forecast: z
            .object({
              basis: z.literal('linear_window'),
              elapsedPct: z.number(),
              projectedTokens: z.number(),
              projectedUsd: z.number(),
              projectedTokensPct: z.number().nullable(),
              projectedUsdPct: z.number().nullable(),
              projectedPct: z.number(),
              willExceed: z.boolean(),
              willExceedBy: z.enum(['tokens', 'usd']).nullable(),
              state: z.enum(['ok', 'warning', 'stop']),
            })
            .nullable(),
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
