import type { McpServer } from '@modelcontextprotocol/server'
import { z } from 'zod'

import type { Config } from '../config.js'
import type { AgentContext } from '../lib/context.js'
import {
  estimateTokens,
  rankAndPack,
  tokenizeContext,
  type ContextCandidate,
} from '../lib/context-optimizer.js'
import { describeError, fail, okJson } from '../lib/result.js'
import type { AgentCoordinationAndEnvHubStore } from '../store/agent-coordination-hub.js'
import type { ContextOptimizerStore } from '../store/context-optimizer.js'
import type { ContextPackStore } from '../store/context-pack.js'
import type { ConfigAuditStore } from '../store/config-audit.js'
import { buildContextPackFromStores } from '../lib/context-pack-run.js'
import { normalizeContextPackPeriod } from '../lib/context-pack.js'
import { INSTINCT_PROJECT_PATTERN, type InstinctStore } from '../store/instincts.js'
import type { KnowledgeVaultStore } from '../store/cost-attribution-vault.js'
import type { GroundedReflectionStore } from '../store/grounded-reflections.js'
import type { HandoverStore } from '../store/handovers.js'
import type { MemoryStore } from '../store/memory.js'
import type { OutcomeStore } from '../store/outcomes.js'
import type { PromptHistoryEntry, PromptHistoryStore } from '../store/prompt-history.js'
import type { RagStore } from '../store/rag.js'
import type { ReflectionStore } from '../store/reflections.js'
import type { SecretStore } from '../store/secrets.js'
import type { SkillRecord, SkillStore } from '../store/skills.js'
import type { TraceStore } from '../store/traces.js'
import { mineToolSequences } from '../trajectory/mine.js'

export interface ContextOptimizerDeps {
  config: Config
  optimizer: ContextOptimizerStore
  promptHistory: PromptHistoryStore
  handovers: HandoverStore
  traces: TraceStore
  memory: MemoryStore
  skills: SkillStore
  reflections: ReflectionStore
  groundedReflections: GroundedReflectionStore
  knowledgeVault: KnowledgeVaultStore
  rag: RagStore
  coordinationHub: AgentCoordinationAndEnvHubStore
  secrets: SecretStore
  outcomes: OutcomeStore
  /** ECC point 4: active instincts are injected only when enabled and opted in. */
  instincts?: InstinctStore
  /** R592: deterministic context pack store and audit trail. */
  contextPack?: ContextPackStore
  configAudit?: ConfigAuditStore
  ownerId?: () => string | null
}

async function safe<T>(promise: Promise<T>, fallback: T): Promise<T> {
  try {
    return await promise
  } catch {
    return fallback
  }
}

export function registerContextOptimizerTool(
  server: McpServer,
  deps: ContextOptimizerDeps,
  context: AgentContext,
): void {
  server.registerTool(
    'context_optimizer',
    {
      title: 'Build a cited, budgeted context pack from prompt history, handovers, traces and workspace knowledge',
      description:
        'One orchestrator for task-start context. Use it at the start of a complex task, after a handover, or after a long pause. Action "pack" collects similar prompt history entries, handovers, handoff capsules, repeated successful trace patterns, memory, verified facts, reflections, skills, knowledge vault entries and RAG hits; ranks them; removes duplicates; redacts secrets; and compresses them into one package strictly within a token budget (default about 900, configurable 200-4000). Every item carries its source citation. Returns the ready-to-inject package plus package vs source token counts and rejected item counts. Action "build" (R592) builds the deterministic context pack from prompt history, handovers and traces in one hard token limit (resolved per key and project), returns the package hash, byte size, token counter and clipped sections with reasons. Action "feedback" records which pack items were used and the task outcome, then changes source-type and term relevance weights (never rules by tool id or name) and appends an outcome ledger entry. Action "history" lists the short redacted prompt history entries; full prompt text is never stored. Reads only local workspace stores and never makes a network call.',
      inputSchema: z.object({
        action: z.enum(['pack', 'feedback', 'history', 'build']).default('pack'),
        query: z.string().trim().min(2).max(500).optional().describe('Task query used to rank and compress context for action "pack".'),
        tokenBudget: z
          .number()
          .int()
          .min(200)
          .max(4000)
          .optional()
          .describe('Hard token budget for the package (default from AGENT_ENV_CONTEXT_PACK_BUDGET, normally 900).'),
        limit: z.number().int().min(1).max(50).optional().describe('Maximum entries returned by action "history".'),
        packId: z.string().min(3).max(80).optional().describe('Pack id returned by action "pack"; defaults to the latest pack for this session.'),
        usedItemIds: z
          .array(z.string().min(1).max(80))
          .max(100)
          .optional()
          .describe('Item ids from the pack that were actually used (for example ["item-1", "item-2"]).'),
        outcome: z.enum(['success', 'partial', 'failed', 'unknown']).optional().describe('Task outcome for action "feedback".'),
        projectId: z.string().trim().min(1).max(64).regex(INSTINCT_PROJECT_PATTERN).optional().describe('Project id for action "pack" or "build". For "pack", when instincts are enabled and this project is opted in, promoted instincts are added as cited candidates; candidates and disabled projects add nothing. For "build", filters prompt history, handovers and traces to this project and applies its limit.'),
        period: z.enum(['24h', '7d', '30d', 'all']).optional().describe('R592 source period for action "build" (default all).'),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    },
    async (args) => {
      try {
        if (args.action === 'history') {
          const limit = args.limit ?? 20
          const queryLower = (args.query ?? '').trim().toLowerCase()
          const terms = queryLower ? tokenizeContext(queryLower) : []
          // R261: a query must search the whole stored file, not only the newest `limit` or the newest 500 entries.
          const listed = await deps.promptHistory.list({
            limit,
            ...(queryLower
              ? {
                  match: (entry: PromptHistoryEntry) => {
                    const text = `${entry.snippet} ${entry.toolsUsed.join(' ')} ${entry.profile}`.toLowerCase()
                    return text.includes(queryLower) || terms.some((term) => text.includes(term))
                  },
                }
              : {}),
          })
          const entries = listed.entries
          return okJson({
            ok: true,
            action: 'history',
            enabled: deps.promptHistory.enabled,
            count: entries.length,
            entries,
            skippedLines: listed.skippedLines,
            fullContentStored: false,
          })
        }

        if (args.action === 'build') {
          if (!deps.contextPack) {
            return fail('Context pack store is not configured on this server.')
          }
          const projectId = args.projectId ?? null
          const period = normalizeContextPackPeriod(args.period)
          const actor = context.tokenId ?? context.agent ?? 'agent'
          const result = await buildContextPackFromStores({
            store: deps.contextPack,
            promptHistory: deps.promptHistory,
            handovers: deps.handovers,
            traces: deps.traces,
            secrets: deps.secrets,
            defaultLimit: deps.config.contextOptimizerBudget ?? 900,
            query: (args.query ?? '').trim(),
            projectId,
            period,
            keyId: context.tokenId ?? null,
            requestedLimit: args.tokenBudget ?? null,
            save: true,
            actor,
            source: 'agent',
          })
          const { built, pack, limit, counts } = result
          if (deps.configAudit) {
            await deps.configAudit
              .record({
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
          }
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
            projectId: built.projectId,
            period: built.period,
            howToUse: 'Inject the package text at the start of the task. The package never exceeds the hard token limit; items listed in clipped were left out or shortened.',
          })
        }

        if (args.action === 'feedback') {
          if (!args.outcome) {
            return fail('Give outcome (success, partial, failed or unknown) for action "feedback".', 'Use the verdict from outcome_record or submit_feedback when available.')
          }
          const result = await deps.optimizer.applyFeedback({
            packId: args.packId,
            sessionId: context.sessionId,
            usedItemIds: args.usedItemIds ?? [],
            outcome: args.outcome,
          })
          if (!result.ok || !result.pack || !result.feedback) {
            return fail(result.error ?? 'Could not apply context optimizer feedback.')
          }
          const usedCount = result.feedback.usedItemIds.length
          const relevanceAccuracy =
            result.pack.includedItems > 0
              ? Math.round((usedCount / result.pack.includedItems) * 10000) / 10000
              : null
          const metrics = {
            packageTokens: result.pack.packageTokens,
            sourceTokens: result.pack.sourceTokens,
            includedItems: result.pack.includedItems,
            usedItems: usedCount,
            relevanceAccuracy,
          }
          const ledger = deps.outcomes.append({
            source: 'context_optimizer',
            kind: 'context_pack_feedback',
            outcome: args.outcome,
            ...(context.sessionId ? { sessionId: context.sessionId } : {}),
            ...(context.agent ? { agent: context.agent } : {}),
            evidence: {
              packId: result.pack.id,
              feedbackId: result.feedback.id,
              feedbackAt: result.feedback.at,
              usedItemIds: result.feedback.usedItemIds,
              unusedItemIds: result.feedback.unusedItemIds,
              sourceDeltas: result.feedback.sourceDeltas,
              termDelta: result.feedback.termDelta,
              workPerformed: false,
              ...metrics,
            },
          })
          await deps.outcomes.waitForPending()
          return okJson({
            ok: true,
            action: 'feedback',
            packId: result.pack.id,
            outcome: args.outcome,
            usedItemIds: result.feedback.usedItemIds,
            unusedItemIds: result.feedback.unusedItemIds,
            feedback: result.feedback,
            weights: result.weights,
            outcomeLedgerId: ledger.id,
            metrics,
          })
        }

        const query = (args.query ?? '').trim()
        if (query.length < 2) {
          return fail('Give a task query (query) for action "pack".', 'Pass the user task or a short description of the work you are starting.')
        }
        const maxTokenBudget = args.tokenBudget ?? deps.config.contextOptimizerBudget ?? 900
        const extraSecrets = await safe(deps.secrets.rawValues(), [])

        const [historyListed, handoverList, capsules, traces, memoryHits, factRecords, reflections, grounded, skillMetas, vaultEntries, ragResult] =
          await Promise.all([
            safe(deps.promptHistory.list({ limit: 200 }), { entries: [], skippedLines: 0 }),
            safe(deps.handovers.list(40), []),
            safe(deps.coordinationHub.listHandoffCapsules(20), []),
            safe(deps.traces.read({ limit: 2000 }), []),
            safe(deps.memory.search({ query, limit: 12 }), { hits: [], total: 0 }),
            Promise.all([
              safe(deps.memory.list({ activeOnly: true, tag: 'fact' }), []),
              safe(deps.memory.list({ activeOnly: true, tag: 'verified' }), []),
            ]),
            safe(deps.reflections.list(), []),
            safe(deps.groundedReflections.list({ status: 'grounded', limit: 30 }), {
              records: [],
              total: 0,
              skippedLines: 0,
              byStatus: { grounded: 0, rejected: 0 },
              file: '',
            }),
            safe(deps.skills.list(), []),
            safe(deps.knowledgeVault.listEntries(), []),
            deps.rag.search({ query, limit: 6 }).catch(() => null),
          ])

        const candidates: ContextCandidate[] = []
        for (const entry of historyListed.entries) {
          candidates.push({
            sourceType: 'prompt_history',
            sourceRef: entry.id,
            title: `Prompt: ${entry.snippet.slice(0, 70)}`,
            excerpt: `"${entry.snippet}" | profile ${entry.profile} | tool ${entry.tool} | outcome ${entry.outcome} | tokens ${entry.inputTokens}/${entry.outputTokens}`,
            timestamp: entry.ts,
            contentHash: entry.contentHash,
          })
        }
        for (const handover of handoverList) {
          const parts = [
            handover.summary,
            handover.done.length > 0 ? `done: ${handover.done.slice(0, 3).join('; ')}` : '',
            handover.next.length > 0 ? `next: ${handover.next.slice(0, 3).join('; ')}` : '',
            handover.blockers.length > 0 ? `blockers: ${handover.blockers.slice(0, 2).join('; ')}` : '',
          ].filter(Boolean)
          candidates.push({
            sourceType: 'handover',
            sourceRef: handover.id,
            title: `Handover: ${handover.title}`,
            excerpt: parts.join(' | '),
            timestamp: handover.updatedAt,
          })
        }
        for (const capsule of capsules) {
          const parts = [
            capsule.executiveSummary,
            capsule.completedDeliverables.length > 0 ? `done: ${capsule.completedDeliverables.slice(0, 3).join('; ')}` : '',
            capsule.nextStepChecklist.length > 0 ? `next: ${capsule.nextStepChecklist.slice(0, 3).join('; ')}` : '',
          ].filter(Boolean)
          candidates.push({
            sourceType: 'handoff_capsule',
            sourceRef: capsule.id,
            title: `Handoff capsule: ${capsule.taskTitle}`,
            excerpt: parts.join(' | '),
            timestamp: capsule.createdAt,
            contentHash: capsule.capsuleSha256,
          })
        }
        const mined = mineToolSequences(traces, {
          minLength: 2,
          maxLength: 5,
          minSupport: 2,
          limit: 20,
          groupBy: 'timeline',
        })
        for (const pattern of mined.patterns) {
          candidates.push({
            sourceType: 'trace_pattern',
            sourceRef: pattern.key,
            title: `Repeated successful trace pattern (${pattern.length} steps)`,
            excerpt: `repeated successful path: ${pattern.tools.join(' -> ')} | support ${pattern.support} | sessions ${pattern.sessions.length}`,
            timestamp: pattern.lastAt,
          })
        }

        const factByKey = new Map<string, (typeof factRecords)[number][number]>()
        for (const fact of [...factRecords[0], ...factRecords[1]]) factByKey.set(fact.key, fact)
        for (const fact of factByKey.values()) {
          candidates.push({
            sourceType: 'fact',
            sourceRef: fact.key,
            title: `Verified fact: ${fact.key}`,
            excerpt: fact.value,
            timestamp: fact.updatedAt,
          })
        }
        for (const hit of memoryHits.hits) {
          if (factByKey.has(hit.key)) continue
          candidates.push({
            sourceType: 'memory',
            sourceRef: hit.key,
            title: `Memory: ${hit.key}`,
            excerpt: hit.excerpt,
            timestamp: hit.updatedAt,
          })
        }
        for (const reflection of reflections.slice(0, 40)) {
          candidates.push({
            sourceType: 'reflection',
            sourceRef: reflection.id,
            title: `Reflection: ${reflection.title}`,
            excerpt: `${reflection.observations.slice(0, 3).join('; ')} | hypothesis: ${reflection.rootCauseHypothesis} | status ${reflection.verificationStatus}`,
            timestamp: reflection.updatedAt,
          })
        }
        for (const reflection of grounded.records) {
          candidates.push({
            sourceType: 'reflection',
            sourceRef: reflection.id,
            title: `Grounded reflection: ${reflection.claim.slice(0, 90)}`,
            excerpt: `${reflection.claim} | why: ${reflection.rationale} | evidence: ${reflection.resolvedEvidence.slice(0, 2).map((ev) => ev.excerpt ?? ev.ref).join('; ')}`,
            timestamp: reflection.at,
          })
        }
        const loadedSkills = (
          await Promise.all(skillMetas.slice(0, 20).map((meta) => safe(deps.skills.read(meta.slug), null)))
        ).filter((skill): skill is SkillRecord => skill !== null)
        for (const skill of loadedSkills) {
          candidates.push({
            sourceType: 'skill',
            sourceRef: skill.slug,
            title: `Skill: ${skill.name}`,
            excerpt: `${skill.description} | ${skill.instructions.slice(0, 320)}`,
            timestamp: skill.updatedAt,
          })
        }
        for (const entry of vaultEntries) {
          const latest = entry.versions[entry.versions.length - 1]
          if (!latest) continue
          candidates.push({
            sourceType: 'knowledge',
            sourceRef: entry.slug,
            title: `Knowledge: ${entry.title}`,
            excerpt: `${latest.summary} | ${latest.content.slice(0, 320)}`,
            timestamp: latest.committedAt,
          })
        }
        for (const hit of ragResult?.hits ?? []) {
          candidates.push({
            sourceType: 'rag',
            sourceRef: `${hit.docId}#${hit.chunkIndex}`,
            title: `RAG L${hit.startLine}-L${hit.endLine}: ${hit.sourcePath || hit.title}`,
            excerpt: hit.excerpt,
          })
        }

        if (args.projectId && deps.instincts) {
          const active = deps.instincts.activeForPrompt(deps.ownerId?.() ?? null, args.projectId)
          for (const instinct of active) {
            candidates.push({
              sourceType: 'instinct',
              sourceRef: instinct.id,
              title: `Instinct: ${instinct.trigger}`,
              excerpt: `${instinct.action} | confidence ${instinct.confidence.toFixed(3)} | evidence ${instinct.evidence.successes}/${instinct.evidence.successes + instinct.evidence.failures}`,
              timestamp: instinct.updatedAt,
              authority: 0.9,
            })
          }
        }
        const weights = await deps.optimizer.weights()
        const packed = rankAndPack({
          query,
          maxTokenBudget,
          candidates,
          weights,
          extraSecrets,
        })
        const pack = await deps.optimizer.savePack({
          sessionId: context.sessionId,
          queryHash: packed.queryHash,
          queryTerms: packed.queryTerms,
          maxTokenBudget: packed.metrics.maxTokenBudget,
          packageTokens: packed.metrics.packageTokens,
          sourceTokens: packed.metrics.sourceTokens,
          includedItems: packed.metrics.includedItems,
          rejectedItems: packed.metrics.rejectedItems,
          items: packed.items.map((item) => ({
            id: item.id,
            sourceType: item.sourceType,
            sourceRef: item.sourceRef,
            tokens: item.tokens,
            relevance: item.relevance,
          })),
        })
        const sourcesUsed: Record<string, number> = {}
        for (const item of packed.items) sourcesUsed[item.sourceType] = (sourcesUsed[item.sourceType] ?? 0) + 1

        const included = sourcesUsed.rag ?? 0
        const ragStatus = !ragResult ? 'unavailable'
          : !ragResult.totalCandidates ? 'empty_index'
          : !ragResult.hits.length ? 'no_match'
          : included ? 'included' : 'excluded'

        return okJson({
          ok: true,
          action: 'pack',
          rag: { status: ragStatus, retrieved: ragResult?.hits.length ?? null, included },
          packId: pack.id,
          package: packed.package,
          items: packed.items,
          metrics: packed.metrics,
          sourcesUsed,
          promptHistory: {
            enabled: deps.promptHistory.enabled,
            entriesConsidered: historyListed.entries.length,
            skippedLines: historyListed.skippedLines,
          },
          weightsUsed: weights,
          howToUse: 'Inject the package text at the start of the task. After the task, call action "feedback" with the pack items you actually used and the outcome.',
        })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )
}

export { estimateTokens }
