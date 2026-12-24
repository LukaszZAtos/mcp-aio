/**
 * R10: what counts as one successful skill run.
 *
 * This is the single definition used by the skill gate. A skill run comes from
 * one trace event that names a skill (`meta.skillSlug` / `meta.skillName` or
 * `meta.skill`). The run is successful only when every condition holds:
 *
 * - at least one tool call was made (`calls >= 1`, default 1);
 * - the result was not an error (`status === 'ok'` and no error text);
 * - the user did not cancel or roll back the run;
 * - the cost stayed inside the R9 token budget (no budget stop, and the result
 *   tokens do not exceed the per-call budget).
 */
import type { TokenBudgetSettings } from './token-budget.js'

export type SkillRunFailureReason =
  | 'no_calls'
  | 'tool_error'
  | 'run_error'
  | 'step_limit'
  | 'duration_limit'
  | 'user_cancelled'
  | 'token_budget_exceeded'

export interface SkillRunTraceInput {
  kind?: string
  id: string
  ts: string
  sessionId?: string
  tool?: string
  status: 'ok' | 'error'
  error?: string
  durationMs?: number
  tokens?: number
  resultTokens?: number
  meta?: Record<string, unknown>
}

export interface SkillRunEvaluation {
  successful: boolean
  reasons: SkillRunFailureReason[]
  calls: number
  costTokens: number
  durationMs: number
  cancelledByUser: boolean
  withinBudget: boolean
}

function finiteNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

export function evaluateSkillRun(
  event: SkillRunTraceInput,
  budget: Pick<TokenBudgetSettings, 'perCallTokens'>,
): SkillRunEvaluation {
  const meta = (event.meta ?? {}) as Record<string, unknown>
  const callsRaw = finiteNumber(meta.calls)
  const calls = callsRaw === null ? 1 : Math.max(0, Math.floor(callsRaw))
  const costTokens = Math.max(0, Math.round(finiteNumber(event.resultTokens) ?? finiteNumber(event.tokens) ?? 0))
  const durationMs = Math.max(0, Math.round(finiteNumber(event.durationMs) ?? 0))
  const reasons: SkillRunFailureReason[] = []

  if (calls < 1) reasons.push('no_calls')

  const errorText = typeof event.error === 'string' ? event.error.trim() : ''
  const limit = event.kind === 'session-end' ? meta.runLimit : null
  if (limit === 'steps') reasons.push('step_limit')
  if (limit === 'duration') reasons.push('duration_limit')
  const stoppedByLimit = limit === 'steps' || limit === 'duration' || limit === 'tokens'
  const cancelledByUser =
    meta.cancelledByUser === true ||
    meta.userCancelled === true ||
    meta.userRollback === true ||
    /\b(USER_CANCELLED|USER_ROLLBACK)\b/.test(errorText)
  // Dojo distinguishes a failed run (e.g. unavailable provider) from a
  // failed tool. Older traces lack this signal and keep their original reason.
  const noToolFailure = event.kind === 'session-end' && meta.failedTool === false
  const unexplainedFailure = event.status !== 'ok' && !stoppedByLimit && !(noToolFailure && cancelledByUser)
  // A finished run names its own stop reason in `error`; a limit or a cancel already has a reason here.
  const unexplainedError = errorText && !(event.kind === 'session-end' && (stoppedByLimit || cancelledByUser))
  if (meta.failedTool === true || unexplainedError || unexplainedFailure) {
    reasons.push(noToolFailure ? 'run_error' : 'tool_error')
  }
  if (cancelledByUser) reasons.push('user_cancelled')

  const tokenBudget = meta.tokenBudget as { state?: unknown } | undefined
  const budgetStop =
    meta.budgetStop === true ||
    meta.budgetPerCallStop === true ||
    tokenBudget?.state === 'stop'
  // Dojo reports the sum for cost attribution. R9 limits each result separately.
  // Keep the conservative aggregate check for old or inconsistent traces.
  const results = meta.callResultTokens
  const validBreakdown = event.kind === 'session-end' && Array.isArray(results) &&
    results.length === calls && results.every(n => Number.isSafeInteger(n) && n >= 0) &&
    results.reduce((sum, n) => sum + n, 0) === costTokens
  const perCallLimit = Math.max(1, budget.perCallTokens)
  const withinBudget = !budgetStop && limit !== 'tokens' &&
    (validBreakdown ? results.every(n => n <= perCallLimit) : costTokens <= perCallLimit)
  if (!withinBudget) reasons.push('token_budget_exceeded')

  return {
    successful: reasons.length === 0,
    reasons,
    calls,
    costTokens,
    durationMs,
    cancelledByUser,
    withinBudget,
  }
}

export function skillMarkerOf(event: SkillRunTraceInput): { slug: string | null; name: string | null } | null {
  const meta = (event.meta ?? {}) as Record<string, unknown>
  if (event.kind === 'session-start') return null
  if (meta.skillGateEvent === true || event.tool === 'skill_gate') return null
  const slug = typeof meta.skillSlug === 'string' && meta.skillSlug.trim() ? meta.skillSlug.trim() : null
  const name = typeof meta.skillName === 'string' && meta.skillName.trim() ? meta.skillName.trim() : null
  const rawSkill = typeof meta.skill === 'string' && meta.skill.trim() ? meta.skill.trim() : null
  if (!slug && !name && !rawSkill) return null
  return { slug: slug ?? rawSkill, name: name ?? rawSkill }
}
