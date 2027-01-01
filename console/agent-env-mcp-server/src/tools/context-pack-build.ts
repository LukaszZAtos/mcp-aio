import type { McpServer } from '@modelcontextprotocol/server'
import { z } from 'zod'

import type { Config } from '../config.js'
import type { AgentContext } from '../lib/context.js'
import {
  CONTEXT_PACK_MAX_LIMIT,
  CONTEXT_PACK_MIN_LIMIT,
  buildContextPack,
  normalizeContextPackPeriod,
  type ContextPackSourceItem,
} from '../lib/context-pack.js'
import { buildContextPackFromStores } from '../lib/context-pack-run.js'
import { contextPackBudgetSettlement } from '../lib/context-pack-settlement.js'
import { describeError, fail, okJson } from '../lib/result.js'
import type { ConfigAuditStore } from '../store/config-audit.js'
import type { ContextPackStore } from '../store/context-pack.js'
import type { HandoverStore } from '../store/handovers.js'
import type { PromptHistoryStore } from '../store/prompt-history.js'
import { INSTINCT_PROJECT_PATTERN } from '../store/instincts.js'
import type { SecretStore } from '../store/secrets.js'
import type { TraceStore } from '../store/traces.js'

export interface ContextPackBuildDeps {
  config: Config
  contextPack?: ContextPackStore
  configAudit?: ConfigAuditStore
  promptHistory: PromptHistoryStore
  handovers: HandoverStore
  traces: TraceStore
  secrets: SecretStore
}

const contextPackSourceSchema = z.object({
  id: z.string().trim().min(1).max(80).describe('Stable source item id.'),
  section: z.enum(['handovers', 'prompts', 'traces']).describe('Source section: handovers, prompts or traces.'),
  title: z.string().trim().min(1).max(200).describe('Short source title.'),
  body: z.string().max(4000).describe('Source body text; secrets are redacted before packing.'),
  timestamp: z.string().trim().max(40).optional().describe('ISO timestamp used for recency and display.'),
  importance: z.number().min(0).max(2).optional().describe('Optional importance score from 0 to 2.'),
})

/**
 * R600: MCP product surface for building a deterministic context pack.
 *
 * Without `sources`, it reads the same local stores and uses the same
 * `buildContextPackFromStores` path as POST /api/context-packs/build, so the
 * same inputs give the same package and hash. With `sources`, callers can pass
 * explicit source items. The response always carries the package plus the
 * per-source budget settlement (allocated, used, returned).
 */
export function registerContextPackBuildTool(
  server: McpServer,
  deps: ContextPackBuildDeps,
  context: AgentContext,
): void {
  server.registerTool(
    'context_pack_build',
    {
      title: 'Build a deterministic context pack with a per-source token budget settlement',
      description:
        'Build a deterministic context pack within a hard token limit and return the package with per-source budget settlement. When to use: start a task from local prompt history, handovers and traces, or pass explicit sources; use context_optimizer action "pack" for the broader cited workspace pack. Returns: the package, SHA-256 hash, token metrics, clipped items and a settlement with allocated, used and returned tokens per source plus total. Side effects: writes one stored pack and an audit row; reads local stores only and makes no network call. Limits outside 200-4000 tokens are rejected with a clear error.',
      inputSchema: z.object({
        task: z.string().trim().min(2).max(500).describe('Task or query used to rank context items.'),
        tokenBudget: z
          .number()
          .int()
          .min(CONTEXT_PACK_MIN_LIMIT)
          .max(CONTEXT_PACK_MAX_LIMIT)
          .optional()
          .describe(`Hard token limit between ${CONTEXT_PACK_MIN_LIMIT} and ${CONTEXT_PACK_MAX_LIMIT} (default 900).`),
        sources: z
          .array(contextPackSourceSchema)
          .max(200)
          .optional()
          .describe('Optional explicit source items. When omitted, reads prompt history, handovers and traces from local stores; an empty array builds a header-only pack.'),
        projectId: z
          .string()
          .trim()
          .min(1)
          .max(64)
          .regex(INSTINCT_PROJECT_PATTERN)
          .optional()
          .describe('Optional project filter and project-limit lookup.'),
        period: z.enum(['24h', '7d', '30d', 'all']).optional().describe('Optional local source period (default all).'),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    },
    async (args) => {
      try {
        if (!deps.contextPack) {
          return fail('Context pack store is not configured on this server.')
        }
        if (args.tokenBudget !== undefined) {
          if (!Number.isInteger(args.tokenBudget) || args.tokenBudget < CONTEXT_PACK_MIN_LIMIT || args.tokenBudget > CONTEXT_PACK_MAX_LIMIT) {
            return fail(
              `Token limit ${String(args.tokenBudget)} is outside the allowed range ${CONTEXT_PACK_MIN_LIMIT}-${CONTEXT_PACK_MAX_LIMIT} tokens.`,
              `Pass tokenBudget between ${CONTEXT_PACK_MIN_LIMIT} and ${CONTEXT_PACK_MAX_LIMIT}, or omit it for the active limit.`,
            )
          }
        }
        const projectId = args.projectId ?? null
        const period = normalizeContextPackPeriod(args.period)
        const actor = context.tokenId ?? context.agent ?? 'agent'
        const query = args.task.trim()
        const defaultLimit = deps.config.contextOptimizerBudget ?? 900

        if (args.sources !== undefined) {
          const limit = await deps.contextPack.resolveLimit(defaultLimit, {
            keyId: context.tokenId ?? null,
            projectId,
            requested: args.tokenBudget ?? null,
          })
          const extraSecrets = await deps.secrets.rawValues().catch(() => [])
          const sources: ContextPackSourceItem[] = args.sources.map((source) => ({
            id: source.id,
            section: source.section,
            timestamp: source.timestamp ?? null,
            title: source.title,
            body: source.body,
            projectId,
            ...(source.importance !== undefined ? { importance: source.importance } : {}),
          }))
          const built = await buildContextPack({
            query,
            limitTokens: limit.limitTokens,
            projectId,
            period,
            sources,
            extraSecrets,
          })
          const pack = await deps.contextPack.savePack(built, {
            limitSource: limit.source,
            keyId: context.tokenId ?? null,
            actor,
            source: 'agent',
          })
          await deps.configAudit
            ?.record({
              actor,
              actorRole: 'agent',
              category: 'other',
              action: 'context_pack_build',
              target: `context-pack:${built.hash}`,
              before: null,
              after: {
                packId: pack.id,
                hash: built.hash,
                bytes: built.bytes,
                usedTokens: built.usedTokens,
                limitTokens: built.limitTokens,
                limitSource: limit.source,
                clippedSections: built.clippedSections,
                clippedItems: built.clippedItems,
                projectId: built.projectId,
                period: built.period,
                keyId: context.tokenId ?? null,
                source: 'agent',
                explicitSources: sources.length,
              },
            })
            .catch(() => undefined)
          return okJson({
            ok: true,
            action: 'build',
            packId: pack.id,
            package: built.package,
            hash: built.hash,
            bytes: built.bytes,
            chars: built.chars,
            metrics: {
              usedTokens: built.usedTokens,
              limitTokens: built.limitTokens,
              remainingTokens: built.remainingTokens,
              utilizationPct: built.utilizationPct,
              sourceTokens: built.sourceTokens,
              includedItems: built.includedItems,
              candidateItems: built.candidateItems,
              clippedSections: built.clippedSections,
              clippedItems: built.clippedItems,
            },
            limit,
            sections: built.sections,
            clipped: built.clipped,
            sourceCounts: built.sourceCounts,
            settlement: contextPackBudgetSettlement(built),
            projectId: built.projectId,
            period: built.period,
            howToUse:
              'Inject the package text at the start of the task. settlement.rows shows allocatedTokens, usedTokens and returnedTokens per source; settlement.total.allocatedTokens is the hard limit.',
          })
        }

        const result = await buildContextPackFromStores({
          store: deps.contextPack,
          promptHistory: deps.promptHistory,
          handovers: deps.handovers,
          traces: deps.traces,
          secrets: deps.secrets,
          defaultLimit,
          query,
          projectId,
          period,
          keyId: context.tokenId ?? null,
          requestedLimit: args.tokenBudget ?? null,
          save: true,
          actor,
          source: 'agent',
        })
        const { built, pack, limit, counts } = result
        await deps.configAudit
          ?.record({
            actor,
            actorRole: 'agent',
            category: 'other',
            action: 'context_pack_build',
            target: `context-pack:${built.hash}`,
            before: null,
            after: {
              packId: pack?.id ?? null,
              hash: built.hash,
              bytes: built.bytes,
              usedTokens: built.usedTokens,
              limitTokens: built.limitTokens,
              limitSource: limit.source,
              clippedSections: built.clippedSections,
              clippedItems: built.clippedItems,
              projectId: built.projectId,
              period: built.period,
              keyId: context.tokenId ?? null,
              source: 'agent',
            },
          })
          .catch(() => undefined)
        return okJson({
          ok: true,
          action: 'build',
          packId: pack?.id ?? null,
          package: built.package,
          hash: built.hash,
          bytes: built.bytes,
          chars: built.chars,
          metrics: {
            usedTokens: built.usedTokens,
            limitTokens: built.limitTokens,
            remainingTokens: built.remainingTokens,
            utilizationPct: built.utilizationPct,
            sourceTokens: built.sourceTokens,
            includedItems: built.includedItems,
            candidateItems: built.candidateItems,
            clippedSections: built.clippedSections,
            clippedItems: built.clippedItems,
          },
          limit,
          sections: built.sections,
          clipped: built.clipped,
          sourceCounts: counts,
          settlement: contextPackBudgetSettlement(built),
          projectId: built.projectId,
          period: built.period,
          howToUse:
            'Inject the package text at the start of the task. settlement.rows shows allocatedTokens, usedTokens and returnedTokens per source; settlement.total.allocatedTokens is the hard limit.',
        })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )
}
