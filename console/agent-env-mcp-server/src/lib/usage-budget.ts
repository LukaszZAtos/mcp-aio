import { randomBytes } from 'node:crypto'
import type { Config } from '../config.js'
import { SESSION_BUDGET_IDLE_MS, perCallBudgetSnapshot, tokenBudgetFromConfig, tokenBudgetSnapshot, type TokenBudgetSnapshot } from './token-budget.js'
import type { OwnerAccess } from '../store/access.js'
import type { TraceStore } from '../store/traces.js'

export function newSessionId(): string {
  return `ses_${Date.now().toString(36)}_${randomBytes(4).toString('hex')}`
}

export interface LastCallBudget extends TokenBudgetSnapshot {
  tool: string
  ts: string
  inputTokens: number
  outputTokens: number
  totalTokens: number
  resultTokens: number
  measured: boolean
  source: 'measured' | 'estimated'
  tokenizer: string | null
  tokenizerEncoding: string | null
  tokenizerVersion: string | null
  /** Visible reason when source is estimated; null when measured. */
  measurementReason: string | null
}

export interface UsageBudget extends TokenBudgetSnapshot {
  sessionId: string
  perCallTokens: number
  sessionCalls: number
  sessionResultTokens: number
  lastCall: LastCallBudget | null
}

/**
 * One definition of the session token budget shared by `usage_report` and the
 * console `/api/costs` endpoint. `lastCall` carries the split into input and
 * output tokens, the tool, the time and whether the numbers were measured or
 * estimated; the console never reads a trace event to guess them.
 */
export async function buildUsageBudget(
  traces: TraceStore,
  config: Config | undefined,
  sessionId: string,
  access?: OwnerAccess,
): Promise<UsageBudget> {
  const [usage, current, events] = await Promise.all([
    traces.sessionTokenUsage(sessionId, access),
    // The same window the hard stop uses.
    traces.sessionTokenUsage(sessionId, access, SESSION_BUDGET_IDLE_MS),
    traces.read({ sessionId, limit: 2000, access }),
  ])
  const budget = config ? tokenBudgetFromConfig(config) : tokenBudgetFromConfig({})
  const lastEvent = events.find((event) => event.kind === 'tool' && event.meta?.dispatched !== true)
  let lastCall: LastCallBudget | null = null
  if (lastEvent) {
    const outputTokens = typeof lastEvent.resultTokens === 'number' && Number.isFinite(lastEvent.resultTokens)
      ? Math.max(0, lastEvent.resultTokens)
      : Math.max(0, Math.ceil((lastEvent.outputChars ?? 0) / 4))
    const totalTokens = typeof lastEvent.tokens === 'number' && Number.isFinite(lastEvent.tokens)
      ? Math.max(0, lastEvent.tokens)
      : outputTokens
    const inputTokens = Math.max(0, totalTokens - outputTokens)
    const measured =
      lastEvent.tokensMeasured === true || lastEvent.meta?.tokensMeasured === true
    const tokenizer =
      lastEvent.tokenizer ??
      (typeof lastEvent.meta?.tokenizer === 'string' ? (lastEvent.meta.tokenizer as string) : null)
    const tokenizerEncoding =
      lastEvent.tokenizerEncoding ??
      (typeof lastEvent.meta?.tokenizerEncoding === 'string' ? (lastEvent.meta.tokenizerEncoding as string) : null)
    const tokenizerVersion =
      lastEvent.tokenizerVersion ??
      (typeof lastEvent.meta?.tokenizerVersion === 'string' ? (lastEvent.meta.tokenizerVersion as string) : null)
    const measurementReason = measured
      ? null
      : lastEvent.tokenEstimateReason ??
        (typeof lastEvent.meta?.tokenEstimateReason === 'string'
          ? (lastEvent.meta.tokenEstimateReason as string)
          : 'trace event has no tokenizer measurement; used ceil(chars/4) estimate')
    lastCall = {
      ...perCallBudgetSnapshot(outputTokens, budget),
      tool: lastEvent.tool ?? 'unknown',
      ts: lastEvent.ts,
      inputTokens,
      outputTokens,
      totalTokens,
      resultTokens: outputTokens,
      measured,
      source: measured ? 'measured' : 'estimated',
      tokenizer,
      tokenizerEncoding,
      tokenizerVersion,
      measurementReason,
    }
  }
  return {
    sessionId,
    ...tokenBudgetSnapshot(current.tokens, budget),
    perCallTokens: budget.perCallTokens,
    sessionCalls: usage.calls,
    sessionResultTokens: usage.resultTokens,
    lastCall,
  }
}

