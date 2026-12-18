/**
 * R210: durable per-token period counters.
 *
 * The state file holds one window counter per configured token. Every update
 * happens under a file lock and is written atomically, so a restart (or two
 * processes sharing AGENT_ENV_HOME) keeps the same period usage. Tokens without
 * a configured budget never get a counter. Window boundaries are UTC: day,
 * ISO week (Monday start) and calendar month.
 */
import { readFile } from 'node:fs/promises'
import { dirname } from 'node:path'
import { randomBytes } from 'node:crypto'

import { ensureDir, writeFileAtomic } from '../lib/fsx.js'
import { withLock } from '../lib/lock.js'
import {
  buildTokenBudgetSnapshot,
  roundUsd,
  tokenBudgetCallCostUsd,
  tokenBudgetWindow,
  type TokenBudgetConfig,
  type TokenBudgetCounters,
  type TokenBudgetSnapshot,
} from '../lib/token-period-budget.js'

interface StoredCounter extends TokenBudgetCounters {
  tokenId: string
  period: TokenBudgetConfig['period']
}

interface TokenBudgetStateFile {
  version: 1
  counters: Record<string, StoredCounter>
}

export interface TokenBudgetUsageCharge {
  tokens: number
  inputTokens?: number
  outputTokens?: number
  usd?: number
}

export interface TokenBudgetInspectResult {
  allowed: boolean
  snapshot: TokenBudgetSnapshot
}

export class TokenBudgetStore {
  private readonly lockDir: string

  constructor(readonly filePath: string) {
    this.lockDir = dirname(filePath)
  }

  private async lock<T>(fn: () => Promise<T>): Promise<T> {
    await ensureDir(this.lockDir)
    const lockDir = `${this.lockDir}/.locks`
    return withLock(lockDir, 'token-budget-state', fn)
  }

  private async loadState(): Promise<TokenBudgetStateFile> {
    let raw: string
    try {
      raw = await readFile(this.filePath, 'utf8')
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return { version: 1, counters: {} }
      throw error
    }
    try {
      const parsed = JSON.parse(raw) as { version?: unknown; counters?: unknown }
      const counters: Record<string, StoredCounter> = {}
      if (parsed && typeof parsed === 'object' && parsed.counters && typeof parsed.counters === 'object') {
        for (const [tokenId, value] of Object.entries(parsed.counters as Record<string, unknown>)) {
          if (!value || typeof value !== 'object' || Array.isArray(value)) continue
          const row = value as Record<string, unknown>
          const windowStart = typeof row.windowStart === 'string' ? row.windowStart : ''
          const windowEnd = typeof row.windowEnd === 'string' ? row.windowEnd : ''
          if (!windowStart || !windowEnd) continue
          const period = row.period === 'week' || row.period === 'month' ? row.period : 'day'
          counters[tokenId] = {
            tokenId,
            period,
            windowStart,
            windowEnd,
            tokens: Math.max(0, Math.round(Number(row.tokens) || 0)),
            usd: roundUsd(Number(row.usd) || 0),
            calls: Math.max(0, Math.round(Number(row.calls) || 0)),
            updatedAt: typeof row.updatedAt === 'string' ? row.updatedAt : new Date(0).toISOString(),
          }
        }
      }
      return { version: 1, counters }
    } catch {
      // A damaged counter file must not crash the server; keep a copy next to
      // it and start the current window from zero.
      await writeFileAtomic(`${this.filePath}.corrupt-${randomBytes(4).toString('hex')}`, raw, { mode: 0o600 }).catch(
        () => undefined,
      )
      return { version: 1, counters: {} }
    }
  }

  private async persistState(state: TokenBudgetStateFile): Promise<void> {
    await ensureDir(dirname(this.filePath))
    await writeFileAtomic(this.filePath, JSON.stringify(state, null, 2), { mode: 0o600 })
  }

  private rollCounter(tokenId: string, config: TokenBudgetConfig, existing: StoredCounter | undefined, nowMs: number) {
    const window = tokenBudgetWindow(config.period, nowMs)
    if (
      existing &&
      existing.period === config.period &&
      existing.windowStart === window.windowStart &&
      existing.windowEnd === window.windowEnd
    ) {
      return existing
    }
    return {
      tokenId,
      period: config.period,
      windowStart: window.windowStart,
      windowEnd: window.windowEnd,
      tokens: 0,
      usd: 0,
      calls: 0,
      updatedAt: new Date(nowMs).toISOString(),
    } satisfies StoredCounter
  }

  /**
   * Check the current period without charging it. Report mode always allows
   * the call; enforce mode refuses once either configured limit is reached.
   * A fresh period starts at zero; its row is persisted on the first charge.
   */
  async inspect(tokenId: string, config: TokenBudgetConfig, nowMs = Date.now()): Promise<TokenBudgetInspectResult> {
    return this.lock(async () => {
      const state = await this.loadState()
      const counter = this.rollCounter(tokenId, config, state.counters[tokenId], nowMs)
      const snapshot = buildTokenBudgetSnapshot({ config, counters: counter, nowMs })
      return { allowed: !snapshot.blocked, snapshot }
    })
  }

  /**
   * Charge one executed call and return the post-call snapshot. Tokens are the
   * measured (or estimated) input + output tokens from the trace; USD uses the
   * budget's optional rates or the shipped pricing catalog fallback.
   */
  async charge(
    tokenId: string,
    config: TokenBudgetConfig,
    usage: TokenBudgetUsageCharge,
    nowMs = Date.now(),
  ): Promise<TokenBudgetSnapshot> {
    return this.lock(async () => {
      const state = await this.loadState()
      const existing = state.counters[tokenId]
      const counter = { ...this.rollCounter(tokenId, config, existing, nowMs) }
      const tokens = Math.max(0, Math.round(Number(usage.tokens) || 0))
      const inputTokens =
        usage.inputTokens !== undefined ? Math.max(0, Math.round(Number(usage.inputTokens) || 0)) : 0
      const outputTokens =
        usage.outputTokens !== undefined ? Math.max(0, Math.round(Number(usage.outputTokens) || 0)) : Math.max(0, tokens - inputTokens)
      const usd =
        usage.usd !== undefined
          ? roundUsd(usage.usd)
          : tokenBudgetCallCostUsd({ inputTokens, outputTokens, config })
      counter.tokens = Math.max(0, counter.tokens) + tokens
      counter.usd = roundUsd(counter.usd + usd)
      counter.calls = Math.max(0, counter.calls) + 1
      counter.updatedAt = new Date(nowMs).toISOString()
      state.counters[tokenId] = counter
      await this.persistState(state)
      return buildTokenBudgetSnapshot({ config, counters: counter, nowMs })
    })
  }

  /** Remove a token's counter (used when its budget is cleared). */
  async clear(tokenId: string): Promise<boolean> {
    return this.lock(async () => {
      const state = await this.loadState()
      if (!(tokenId in state.counters)) return false
      delete state.counters[tokenId]
      await this.persistState(state)
      return true
    })
  }

  /** Read the raw persisted counter without rolling it (tests / diagnostics). */
  async readCounter(tokenId: string): Promise<StoredCounter | null> {
    const state = await this.loadState()
    return state.counters[tokenId] ?? null
  }
}
