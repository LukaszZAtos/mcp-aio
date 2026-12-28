import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { McpServer } from '@modelcontextprotocol/server'
import { z } from 'zod'

import type { Config } from '../config.js'
import type { GitService } from '../git/service.js'
import {
  OobApprovalStore,
  approvalsOutOfBandEnabled,
  oobApprovalsFileFor,
  type OobApprovalRecord,
  type OobApprovalState,
} from '../irreversible/oob-approvals.js'
import { describeError, fail, okJson, withResultLimit } from '../lib/result.js'
import {
  TOKEN_BUDGET_DEFAULT_MODE,
  TOKEN_BUDGET_DEFAULT_WARNING_PCT,
  forecastTokenBudget,
  type TokenBudgetForecast,
  type TokenBudgetSnapshot,
} from '../lib/token-period-budget.js'
import { BudgetStore, statusOf, type BudgetScope } from '../store/budgets.js'
import type { EvalStore } from '../store/evals.js'
import type { EventStore } from '../store/events.js'
import { ReceiptStore } from '../store/routing.js'
import type { TokenBudgetStore } from '../store/token-budgets.js'
import type { TokenStore } from '../store/tokens.js'
import type { TraceStore } from '../store/traces.js'
import { MCP_CLIENT_PROFILES, TOOL_GROUPS, resolveMcpProfileSelection } from '../tools/env.js'
import { mcpAppsBudgetOutput, mcpAppsDiffOutput, mcpAppsStatusOutput } from './schemas.js'
import { MCP_APPS_TOOL_RESOURCE, mcpAppsEntrypointsFor, mcpAppsUiMeta } from './spec.js'

export interface McpAppsToolDeps {
  config: Config
  evals: EvalStore
  traces: TraceStore
  git: GitService
  tokens: TokenStore
  tokenBudgets: TokenBudgetStore
  events?: EventStore
  requestContext: () => { isAdmin: boolean; callerLabel: string }
}

interface SafeApprovalRow {
  id: string
  tool: string
  action: string | null
  status: OobApprovalState
  tokenId: string | null
  createdAt: string | null
  expiresAt: string | null
}

interface SafeTokenBudgetRow {
  tokenId: string
  label: string | null
  role: string | null
  active: boolean | null
  configured: boolean
  budget: {
    period: 'day' | 'week' | 'month'
    limitTokens: number | null
    limitUsd: number | null
    warningPct: number
    mode: 'report' | 'enforce' | 'log-only'
    inputUsdPerMTok: number | null
    outputUsdPerMTok: number | null
  } | null
  snapshot: TokenBudgetSnapshot | null
  forecast: TokenBudgetForecast | null
}

/** R212/R220 safe OOB row: never includes the digest, arguments, note, secrets or session details. */
function safeApproval(record: OobApprovalRecord): SafeApprovalRow {
  return {
    id: record.id,
    tool: record.tool,
    action: record.action || null,
    status: record.status,
    tokenId: record.tokenId ?? null,
    createdAt: record.createdAt ?? null,
    expiresAt: record.expiresAt ?? null,
  }
}

async function approvalsPayload(
  config: Config,
  isAdmin: boolean,
): Promise<{
  enabled: boolean
  restricted: boolean
  statusCounts: Record<OobApprovalState, number> | null
  items: SafeApprovalRow[]
}> {
  const enabled = approvalsOutOfBandEnabled(config)
  if (!isAdmin) {
    return { enabled, restricted: true, statusCounts: null, items: [] }
  }
  const store = new OobApprovalStore(oobApprovalsFileFor(config.consentsFile))
  const all = await store.list({ includeInactive: true })
  const statusCounts: Record<OobApprovalState, number> = {
    pending: 0,
    approved: 0,
    rejected: 0,
    expired: 0,
    consumed: 0,
  }
  for (const item of all) statusCounts[item.status] += 1
  return {
    enabled,
    restricted: false,
    statusCounts,
    items: all.filter((item) => item.status === 'pending').map(safeApproval),
  }
}

async function tokenBudgetsPayload(
  deps: McpAppsToolDeps,
  isAdmin: boolean,
): Promise<{
  restricted: boolean
  defaultMode: 'report' | 'enforce' | 'log-only'
  defaultWarningPct: number
  items: SafeTokenBudgetRow[]
}> {
  if (!isAdmin) {
    return {
      restricted: true,
      defaultMode: TOKEN_BUDGET_DEFAULT_MODE,
      defaultWarningPct: TOKEN_BUDGET_DEFAULT_WARNING_PCT,
      items: [],
    }
  }
  const rows = await deps.tokens.listWithBudgets()
  const items: SafeTokenBudgetRow[] = []
  for (const row of rows) {
    let snapshot: TokenBudgetSnapshot | null = null
    if (row.budget) {
      try {
        snapshot = (await deps.tokenBudgets.inspect(row.record.id, row.budget)).snapshot
      } catch {
        snapshot = null
      }
    }
    items.push({
      tokenId: row.record.id,
      label: row.record.label,
      role: row.record.role,
      active: row.record.active,
      configured: row.budget !== null,
      budget: row.budget
        ? {
            period: row.budget.period,
            limitTokens: row.budget.limitTokens,
            limitUsd: row.budget.limitUsd,
            warningPct: row.budget.warningPct,
            mode: row.budget.mode,
            inputUsdPerMTok: row.budget.inputUsdPerMTok,
            outputUsdPerMTok: row.budget.outputUsdPerMTok,
          }
        : null,
      snapshot,
      forecast: snapshot ? forecastTokenBudget(snapshot) : null,
    })
  }
  return {
    restricted: false,
    defaultMode: TOKEN_BUDGET_DEFAULT_MODE,
    defaultWarningPct: TOKEN_BUDGET_DEFAULT_WARNING_PCT,
    items,
  }
}

const scopeSchema = z.enum(['task', 'agent', 'run', 'project'])

function mcpAppsToolMeta(
  tool: string,
  options: { appOnly?: boolean } = {},
): Record<string, unknown> | undefined {
  const resourceUri = MCP_APPS_TOOL_RESOURCE[tool]
  if (!resourceUri) return undefined
  return mcpAppsUiMeta(resourceUri, { ...options, entrypoints: mcpAppsEntrypointsFor(tool) })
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
      title: 'Show MCP-AIO server status and OOB approvals in an interactive view',
      description:
        'Read the server name and version, the number of registered tools and groups, every client profile with its tool count, the latest eval run and trace event, and pending out-of-band approvals for an admin caller. Returns text plus structuredContent for every host, and an interactive MCP Apps view when the host declares io.modelcontextprotocol/ui. An admin caller may pair approvalId with decision approved or rejected to decide one pending OOB approval; other callers never see approval details.',
      inputSchema: z.object({
        approvalId: z
          .string()
          .min(3)
          .max(160)
          .optional()
          .describe('Admin only: pending out-of-band approval id to decide; pair with decision'),
        decision: z
          .enum(['approved', 'rejected'])
          .optional()
          .describe('Admin only: decision for approvalId; omit both for a read-only status call'),
      }),
      outputSchema: mcpAppsStatusOutput,
      _meta: mcpAppsToolMeta('mcp_apps_status'),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async (args) => {
      try {
        const decisionRequested = args.approvalId !== undefined || args.decision !== undefined
        let decision: { ok: boolean; id: string; status: OobApprovalState; decidedAt: string | null } | undefined
        if (decisionRequested) {
          if (!args.approvalId || !args.decision) {
            return fail('INVALID_ARGUMENTS: Provide approvalId and decision together.')
          }
          const context = deps.requestContext()
          if (!context.isAdmin) {
            return fail('FORBIDDEN: Admin scope is required to decide out-of-band approvals.')
          }
          if (config.readOnly) {
            return fail('READ_ONLY_MODE: Out-of-band approval decisions are disabled in read-only mode.')
          }
          if (!approvalsOutOfBandEnabled(config)) {
            return fail('OOB_DISABLED: Out-of-band approvals are disabled in the server configuration.')
          }
          const store = new OobApprovalStore(oobApprovalsFileFor(config.consentsFile), {
            onEvent: deps.events
              ? async (event) => {
                  await deps.events!.record(event).catch(() => undefined)
                }
              : undefined,
          })
          const result = await store.decide(args.approvalId, args.decision, context.callerLabel, null)
          if (!result.ok) {
            if (result.reason === 'not_found') {
              return fail(`APPROVAL_NOT_FOUND: Out-of-band approval "${args.approvalId}" was not found.`)
            }
            if (result.reason === 'expired') {
              return fail(`CONSENT_EXPIRED: Out-of-band approval "${args.approvalId}" has expired.`)
            }
            return fail(
              `CONSENT_ALREADY_DECIDED: Out-of-band approval "${args.approvalId}" is already ${result.record?.status ?? 'decided'}.`,
            )
          }
          decision = {
            ok: true,
            id: result.record.id,
            status: result.record.status,
            decidedAt: result.record.decidedAt,
          }
        }
        const context = deps.requestContext()
        const [evalRuns, traceEvents, approvals] = await Promise.all([
          evals.listResults({ limit: 1 }),
          traces.read({ limit: 1 }),
          approvalsPayload(config, context.isAdmin),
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
          approvals,
          ...(decision ? { decision } : {}),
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
      title: 'Show budget, token cost and forecast in an interactive view',
      description:
        'Read every budget envelope with its spend in USD and tokens, remaining limits, used percent, call count and state ok, degrade or stop, plus totals and recent journal events. An admin caller also receives R210 per-token period budgets: period day, week or month, limitTokens and limitUsd, warningPct, used and remaining values, state and a linear end-of-window forecast. Returns text plus structuredContent for every host, and an interactive cost table when the host declares MCP Apps.',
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
        const [journal, tokenBudgets] = await Promise.all([
          budgets.events(10),
          tokenBudgetsPayload(deps, deps.requestContext().isAdmin),
        ])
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
          tokenBudgets,
        })
      } catch (error) {
        return fail(describeError(error))
      }
    },
  )
}
