/**
 * R9: token cost control.
 *
 * Every tool call is charged against two budgets measured in estimated tokens
 * of the result (output size / 4, the same estimate the trace has always used):
 * a per-call budget and a per-session budget kept in `TraceStore`. At the
 * warning threshold the result carries a `tokenBudgetWarning`; at the hard stop
 * the call is refused with a stable code and a hint.
 */
export interface TokenBudgetSettings {
  perCallTokens: number
  perSessionTokens: number
  warningPct: number
  hardStopPct: number
}

export const DEFAULT_TOKEN_BUDGET: TokenBudgetSettings = {
  perCallTokens: 25_000,
  perSessionTokens: 2_000_000,
  warningPct: 80,
  hardStopPct: 100,
}

/** A session budget starts again after this long without an accepted call. */
export const SESSION_BUDGET_IDLE_MS = 30 * 60_000

export function sessionBudgetHint(perSessionTokens: number): string {
  return `The budget resets after ${SESSION_BUDGET_IDLE_MS / 60_000} minutes without an accepted call. Wait, or ask the operator to raise AGENT_ENV_TOKEN_BUDGET_PER_SESSION (currently ${perSessionTokens}); run token_savings_report after the reset to see where tokens go.`
}

export type TokenBudgetState = 'ok' | 'warning' | 'stop'

export interface TokenBudgetSnapshot {
  limitTokens: number
  usedTokens: number
  remainingTokens: number
  usedPct: number
  warningAtPct: number
  hardStopAtPct: number
  warningAtTokens: number
  hardStopAtTokens: number
  state: TokenBudgetState
}

export interface TokenBudgetWarning {
  scope: 'session' | 'call'
  state: TokenBudgetState
  usedTokens: number
  limitTokens: number
  remainingTokens: number
  usedPct: number
  warningAtPct: number
  hardStopAtPct: number
  message: string
  hint: string
}

function clampPct(value: number, fallback: number): number {
  if (!Number.isFinite(value)) return fallback
  return Math.min(100, Math.max(1, Math.round(value)))
}

export function tokenBudgetFromConfig(input: {
  tokenBudgetPerCall?: number
  tokenBudgetPerSession?: number
  tokenBudgetWarningPct?: number
  tokenBudgetHardStopPct?: number
}): TokenBudgetSettings {
  const perCall = input.tokenBudgetPerCall && input.tokenBudgetPerCall > 0 ? Math.floor(input.tokenBudgetPerCall) : DEFAULT_TOKEN_BUDGET.perCallTokens
  const perSession =
    input.tokenBudgetPerSession && input.tokenBudgetPerSession > 0
      ? Math.floor(input.tokenBudgetPerSession)
      : DEFAULT_TOKEN_BUDGET.perSessionTokens
  const hardStopPct = clampPct(input.tokenBudgetHardStopPct ?? DEFAULT_TOKEN_BUDGET.hardStopPct, DEFAULT_TOKEN_BUDGET.hardStopPct)
  let warningPct = clampPct(input.tokenBudgetWarningPct ?? DEFAULT_TOKEN_BUDGET.warningPct, DEFAULT_TOKEN_BUDGET.warningPct)
  if (warningPct >= hardStopPct) warningPct = Math.max(1, hardStopPct - 1)
  return { perCallTokens: perCall, perSessionTokens: perSession, warningPct, hardStopPct }
}

export function tokenBudgetSnapshot(usedTokens: number, settings: TokenBudgetSettings): TokenBudgetSnapshot {
  const limitTokens = Math.max(1, settings.perSessionTokens)
  const used = Math.max(0, Math.round(usedTokens))
  const warningAtTokens = Math.max(1, Math.floor((limitTokens * settings.warningPct) / 100))
  const hardStopAtTokens = Math.max(1, Math.floor((limitTokens * settings.hardStopPct) / 100))
  const state: TokenBudgetState = used >= hardStopAtTokens ? 'stop' : used >= warningAtTokens ? 'warning' : 'ok'
  return {
    limitTokens,
    usedTokens: used,
    remainingTokens: Math.max(0, hardStopAtTokens - used),
    usedPct: Number(((used / limitTokens) * 100).toFixed(1)),
    warningAtPct: settings.warningPct,
    hardStopAtPct: settings.hardStopPct,
    warningAtTokens,
    hardStopAtTokens,
    state,
  }
}

export function perCallBudgetSnapshot(resultTokens: number, settings: TokenBudgetSettings): TokenBudgetSnapshot {
  const limitTokens = Math.max(1, settings.perCallTokens)
  const used = Math.max(0, Math.round(resultTokens))
  const warningAtTokens = Math.max(1, Math.floor((limitTokens * settings.warningPct) / 100))
  const hardStopAtTokens = Math.max(1, Math.floor((limitTokens * settings.hardStopPct) / 100))
  const state: TokenBudgetState = used > hardStopAtTokens ? 'stop' : used >= warningAtTokens ? 'warning' : 'ok'
  return {
    limitTokens,
    usedTokens: used,
    remainingTokens: Math.max(0, hardStopAtTokens - used),
    usedPct: Number(((used / limitTokens) * 100).toFixed(1)),
    warningAtPct: settings.warningPct,
    hardStopAtPct: settings.hardStopPct,
    warningAtTokens,
    hardStopAtTokens,
    state,
  }
}

export function tokenBudgetWarning(
  snapshot: TokenBudgetSnapshot,
  scope: 'session' | 'call',
  settings: TokenBudgetSettings,
): TokenBudgetWarning {
  if (snapshot.state === 'stop') {
    return {
      scope,
      state: 'stop',
      usedTokens: snapshot.usedTokens,
      limitTokens: snapshot.limitTokens,
      remainingTokens: snapshot.remainingTokens,
      usedPct: snapshot.usedPct,
      warningAtPct: snapshot.warningAtPct,
      hardStopAtPct: snapshot.hardStopAtPct,
      message:
        scope === 'session'
          ? `Session token budget reached: ${snapshot.usedTokens} of ${snapshot.limitTokens} tokens used (${snapshot.usedPct}%). Further tool calls in this session are refused.`
          : `Per-call token budget exceeded: ${snapshot.usedTokens} of ${snapshot.limitTokens} tokens (${snapshot.usedPct}%). The result was withheld.`,
      hint:
        scope === 'session'
          ? sessionBudgetHint(settings.perSessionTokens)
          : `Ask for less data (smaller limit or narrower filter) or raise AGENT_ENV_TOKEN_BUDGET_PER_CALL (currently ${settings.perCallTokens}); run token_savings_report to find costly tools.`,
    }
  }
  return {
    scope,
    state: 'warning',
    usedTokens: snapshot.usedTokens,
    limitTokens: snapshot.limitTokens,
    remainingTokens: snapshot.remainingTokens,
    usedPct: snapshot.usedPct,
    warningAtPct: snapshot.warningAtPct,
    hardStopAtPct: snapshot.hardStopAtPct,
    message:
      scope === 'session'
        ? `Token budget warning: ${snapshot.usedTokens} of ${snapshot.limitTokens} tokens used (${snapshot.usedPct}%). At ${snapshot.hardStopAtPct}% calls are refused.`
        : `Per-call token warning: ${snapshot.usedTokens} of ${snapshot.limitTokens} tokens (${snapshot.usedPct}%).`,
    hint: `Run token_savings_report to see the most expensive tools and profiles before the hard stop.`,
  }
}

interface ContentBlock {
  type?: string
  text?: string
  [key: string]: unknown
}

interface NoticeResult {
  content?: ContentBlock[]
  structuredContent?: Record<string, unknown>
  _meta?: Record<string, unknown>
  [key: string]: unknown
}

/**
 * Adds the warning to the result the agent sees: the JSON body gets
 * `tokenBudgetWarning`, `structuredContent` gets the same field, and `_meta`
 * carries it for clients that read metadata. A non-JSON body gets a separate
 * text block with the notice.
 */
export function withTokenBudgetWarning<T extends NoticeResult>(result: T, warning: TokenBudgetWarning): T {
  let applied = false
  const content = (result.content ?? []).map((block) => {
    if (applied || block.type !== 'text' || typeof block.text !== 'string') return block
    try {
      const parsed = JSON.parse(block.text) as unknown
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        const next = { ...(parsed as Record<string, unknown>), tokenBudgetWarning: warning }
        applied = true
        return { ...block, text: JSON.stringify(next, null, 2) }
      }
    } catch {
      // not JSON: keep the block and add a notice block below
    }
    return block
  })
  if (!applied) {
    content.push({ type: 'text', text: JSON.stringify({ tokenBudgetWarning: warning }, null, 2) })
  }
  const next: T = {
    ...result,
    content,
    _meta: { ...(result._meta ?? {}), tokenBudgetWarning: warning },
  }
  if (result.structuredContent && typeof result.structuredContent === 'object') {
    next.structuredContent = { ...result.structuredContent, tokenBudgetWarning: warning }
  }
  return next
}
