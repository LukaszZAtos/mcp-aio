import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { McpServer } from '@modelcontextprotocol/server'
import { z } from 'zod'

import type { Config } from '../config.js'
import type { GitService } from '../git/service.js'
import { describeError, fail, okJson, withResultLimit } from '../lib/result.js'
import { BudgetStore, statusOf, type BudgetScope } from '../store/budgets.js'
import type { EvalStore } from '../store/evals.js'
import { ReceiptStore } from '../store/routing.js'
import type { TraceStore } from '../store/traces.js'
import { MCP_CLIENT_PROFILES, TOOL_GROUPS, resolveMcpProfileSelection } from '../tools/env.js'
import { mcpAppsBudgetOutput, mcpAppsDiffOutput, mcpAppsStatusOutput } from './schemas.js'
import { MCP_APPS_TOOL_RESOURCE } from './spec.js'

export interface McpAppsToolDeps {
  config: Config
  evals: EvalStore
  traces: TraceStore
  git: GitService
}

const scopeSchema = z.enum(['task', 'agent', 'run', 'project'])

function mcpAppsToolMeta(tool: string): Record<string, unknown> | undefined {
  const resourceUri = MCP_APPS_TOOL_RESOURCE[tool]
  if (!resourceUri) return undefined
  return { ui: { resourceUri, visibility: ['model', 'app'] } }
}

function parseUnifiedDiff(diff: string): {
  stats: { files: number; additions: number; deletions: number }
  hunks: Array<{ header: string; lines: Array<{ kind: 'add' | 'del' | 'context'; text: string }> }>
} {
  let files = 0
  let additions = 0
  let deletions = 0
  const hunks: Array<{ header: string; lines: Array<{ kind: 'add' | 'del' | 'context'; text: string }> }> = []
  let current: { header: string; lines: Array<{ kind: 'add' | 'del' | 'context'; text: string }> } | null = null
  for (const raw of diff.split('\n')) {
    if (raw.startsWith('diff --git ')) {
      files += 1
      current = null
      continue
    }
    if (raw.startsWith('@@')) {
      current = { header: raw, lines: [] }
      hunks.push(current)
      continue
    }
    if (!current) continue
    if (raw.startsWith('+')) {
      additions += 1
      current.lines.push({ kind: 'add', text: raw.slice(1) })
    } else if (raw.startsWith('-')) {
      deletions += 1
      current.lines.push({ kind: 'del', text: raw.slice(1) })
    } else if (raw.startsWith(' ')) {
      current.lines.push({ kind: 'context', text: raw.slice(1) })
    }
  }
  return { stats: { files, additions, deletions }, hunks }
}

function budgetStorePaths(config: Config): { budgets: BudgetStore; receipts: ReceiptStore } {
  return {
    budgets: new BudgetStore(config.budgetsFile, config.budgetsJournalFile),
    receipts: new ReceiptStore(config.receiptsFile),
  }
}

/**
 * Three read-only tools that work on every host and gain a view on a host that
 * declares MCP Apps. Every answer is the same object as text and as
 * `structuredContent`; `_meta.ui.resourceUri` only adds the interactive view.
 */
export function registerMcpAppsTools(server: McpServer, deps: McpAppsToolDeps): void {
  const { config, evals, traces, git } = deps

  server.registerTool(
    'mcp_apps_status',
    {
      title: 'Show MCP-AIO server status in an interactive view',
      description:
        'Read the server name and version, the number of registered tools and groups, every client profile with its tool count, and the latest eval run and trace event. Returns text plus structuredContent for every host, and an interactive MCP Apps view when the host declares io.modelcontextprotocol/ui.',
      inputSchema: z.object({}),
      outputSchema: mcpAppsStatusOutput,
      _meta: mcpAppsToolMeta('mcp_apps_status'),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async () => {
      try {
        const [evalRuns, traceEvents] = await Promise.all([
          evals.listResults({ limit: 1 }),
          traces.read({ limit: 1 }),
        ])
        const lastEval = evalRuns[0]
          ? {
              id: evalRuns[0].id,
              suiteId: evalRuns[0].suiteId,
              suiteName: evalRuns[0].suiteName,
              passed: evalRuns[0].passed,
              passedAssertions: evalRuns[0].passedAssertions,
              totalAssertions: evalRuns[0].totalAssertions,
              tokensUsed: evalRuns[0].tokensUsed,
              durationMs: evalRuns[0].durationMs,
              createdAt: evalRuns[0].createdAt,
            }
          : null
        const lastTrace = traceEvents[0]
          ? {
              id: traceEvents[0].id!.toString(),
              ts: traceEvents[0].ts,
              kind: String(traceEvents[0].kind),
              status: String(traceEvents[0].status),
              tool: traceEvents[0].tool ?? null,
              durationMs: traceEvents[0].durationMs ?? null,
            }
          : null
        const totalTools = new Set(TOOL_GROUPS.flatMap((group) => group.tools)).size
        const profiles = MCP_CLIENT_PROFILES.map((profile) => ({
          id: profile.id,
          name: profile.name,
          toolCount: resolveMcpProfileSelection({ profile: profile.id }).toolCount,
          access: profile.access,
        }))
        return okJson({
          ok: true,
          generatedAt: new Date().toISOString(),
          server: { name: config.name, version: config.version },
          tools: { total: totalTools, groups: TOOL_GROUPS.length, profiles },
          lastEval,
          lastTrace,
        })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'mcp_apps_diff',
    {
      title: 'Preview a workspace diff in an interactive view',
      description:
        'Read a read-only unified Git diff for one workspace-relative path, with file, addition and deletion counts and coloured hunks for the interactive view. Returns text plus structuredContent for every host. When the host supports elicitation, a missing path is asked for with input_required instead of an error.',
      inputSchema: z.object({
        path: z
          .string()
          .min(1)
          .max(400)
          .describe('Workspace-relative file path to diff against Git HEAD, for example README.md'),
        staged: z
          .boolean()
          .optional()
          .default(false)
          .describe('Diff the staged index (git diff --cached) instead of the working tree'),
      }),
      outputSchema: mcpAppsDiffOutput,
      _meta: mcpAppsToolMeta('mcp_apps_diff'),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        const result = await git.diff({ path: args.path, staged: args.staged === true, maxChars: 24_000, fullDiff: true })
        const parsed = result.diff ? parseUnifiedDiff(result.diff) : { stats: { files: 0, additions: 0, deletions: 0 }, hunks: [] }
        return withResultLimit(
          okJson({
            ok: true,
            generatedAt: new Date().toISOString(),
            isRepo: result.isRepo,
            path: result.path,
            staged: result.staged,
            truncated: false,
            originalChars: result.originalChars,
            stats: parsed.stats,
            hunks: parsed.hunks,
            diff: result.diff,
          }),
          24_000,
        )
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )

  server.registerTool(
    'mcp_apps_budget',
    {
      title: 'Show budget and cost envelopes in an interactive view',
      description:
        'Read every budget envelope with its spend in USD and tokens, remaining limits, used percent, call count and state ok, degrade or stop, plus totals and recent journal events. Returns text plus structuredContent for every host, and an interactive cost table when the host declares MCP Apps.',
      inputSchema: z.object({
        scope: scopeSchema.optional().describe('Filter envelopes by scope: task, agent, run or project'),
        ref: z.string().max(120).optional().describe('Filter envelopes by reference id, such as a task or agent id'),
      }),
      outputSchema: mcpAppsBudgetOutput,
      _meta: mcpAppsToolMeta('mcp_apps_budget'),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        const { budgets, receipts } = budgetStorePaths(config)
        const [catalog, allReceipts] = await Promise.all([budgets.read(), receipts.all()])
        const scope = args.scope as BudgetScope | undefined
        const envelopes = Object.values(catalog.envelopes).filter((envelope) => {
          if (scope && envelope.scope !== scope) return false
          if (args.ref && envelope.ref !== args.ref) return false
          return true
        })
        const statuses = envelopes.map((envelope) => statusOf(envelope, allReceipts))
        const journal = await budgets.events(10)
        const rows = statuses.map((status) => ({
          id: status.envelope.id,
          scope: status.envelope.scope,
          ref: status.envelope.ref,
          note: status.envelope.note,
          limitUsd: status.envelope.limitUsd,
          limitTokens: status.envelope.limitTokens,
          degradeAtPct: status.envelope.degradeAtPct,
          hardStopPct: status.envelope.hardStopPct,
          spendUsd: status.spendUsd,
          spendTokens: status.spendTokens,
          usedPct: status.usedPct,
          remainingUsd: status.remainingUsd,
          remainingTokens: status.remainingTokens,
          calls: status.calls,
          state: status.state,
        }))
        const totals = rows.reduce(
          (sum, row) => ({
            limitUsd: sum.limitUsd + row.limitUsd,
            spendUsd: sum.spendUsd + row.spendUsd,
            remainingUsd: sum.remainingUsd + row.remainingUsd,
            calls: sum.calls + row.calls,
          }),
          { limitUsd: 0, spendUsd: 0, remainingUsd: 0, calls: 0 },
        )
        return okJson({
          ok: true,
          generatedAt: new Date().toISOString(),
          total: rows.length,
          envelopes: rows,
          totals,
          journal: {
            total: journal.total,
            skippedLines: journal.skippedLines,
            recent: journal.events.slice(-10).map((event) => ({
              id: event.id,
              at: event.at,
              type: event.type,
              envelopeId: event.envelopeId,
              reason: event.reason,
              spendUsd: event.spendUsd,
              limitUsd: event.limitUsd,
            })),
          },
        })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )
}
