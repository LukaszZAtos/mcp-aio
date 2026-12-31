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
import { writeLog } from '../lib/structured-log.js'
import { computeBudgetHistoryForecast, type BudgetHistoryForecast } from '../lib/budget-forecast.js'
import {
  buildTokenBudgetSnapshot,
  roundUsd,
  tokenBudgetCallCostUsd,
  tokenBudgetWindow,
  type TokenBudgetAttributionBucket,
  type TokenBudgetConfig,
  type TokenBudgetCounters,
  type TokenBudgetSnapshot,
} from '../lib/token-period-budget.js'

export interface TokenBudgetSample {
  at: string
  calls: number
  tokens: number
  usd: number
}

export interface TokenBudgetHistorySample extends TokenBudgetSample {
  periodStart: string
  deltaCalls: number
  deltaTokens: number
  deltaUsd: number
}

interface StoredCounter extends TokenBudgetCounters {
  tokenId: string
  period: TokenBudgetConfig['period']
  /** R223: threshold markers so each crossing fires one event per window. */
  alertedWarning?: boolean
  alertedExceeded?: boolean
  /** R553: sampled usage points for scope sparklines (bounded). */
  samples?: TokenBudgetSample[]
  /** R554: sampled usage kept across windows for history export/comparison. */
  history?: TokenBudgetHistorySample[]
  /** R555: window marker so the trend forecast alert fires once per window. */
  trendAlertedFor?: string | null
  /** R591: bounded call ids already charged in this window (prevents double charging). */
  chargedCallIds?: string[]
}

const MAX_BUDGET_HISTORY = 1000

const MAX_BUDGET_SAMPLES = 120

const MAX_CHARGED_CALL_IDS = 500

function sampleIntervalMs(): number {
  const raw = process.env.AGENT_ENV_TOKEN_BUDGET_SAMPLE_INTERVAL_MS?.trim()
  if (raw) {
    const parsed = Number(raw)
    if (Number.isFinite(parsed) && parsed >= 1000 && parsed <= 24 * 60 * 60 * 1000) return Math.floor(parsed)
  }
  return 60_000
}

export interface TokenBudgetChargeResult {
  snapshot: TokenBudgetSnapshot
  /** Thresholds crossed by this charge (never repeated inside one window). */
  alerts: { warning: boolean; exceeded: boolean }
  /** R555: trend forecast crossed the alert threshold; at most once per window. */
  trendAlert?: {
    scope: string
    scopeType: 'key' | 'group' | 'model' | 'tool'
    scopeName: string | null
    status: BudgetHistoryForecast['status']
    limitKind: BudgetHistoryForecast['limitKind']
    projectedPct: number | null
    ratePerHour: BudgetHistoryForecast['ratePerHour']
    etaAt: string | null
    windowEnd: string | null
    message: string
  } | null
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
  /** R591: one call id per tools/call request; a repeated charge is ignored. */
  callId?: string
  /** R583: SEP-2243 attribution for header-keyed breakdown (does not change limits). */
  attribution?: {
    method?: string | null
    name?: string | null
    source?: string | null
    mismatch?: boolean
  }
}

const MAX_BUDGET_ATTRIBUTION_KEYS = 100

export interface TokenBudgetInspectResult {
  allowed: boolean
  snapshot: TokenBudgetSnapshot
}

/** R551: optional group/model counter scope. */
export interface TokenBudgetScopeRef {
  key: string
  type: 'group' | 'model' | 'tool'
  name: string
}

function counterStorageKey(tokenId: string, scope?: TokenBudgetScopeRef | null): string {
  return scope ? `${tokenId}::${scope.key}` : tokenId
}

/** R223: claim one threshold once per window (used on the pre-call denial path). */
export interface TokenBudgetAlertClaim {
  claimed: boolean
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
          const samples: TokenBudgetSample[] = []
          if (Array.isArray(row.samples)) {
            for (const candidate of row.samples.slice(-MAX_BUDGET_SAMPLES)) {
              if (!candidate || typeof candidate !== 'object') continue
              const sample = candidate as Record<string, unknown>
              const at = typeof sample.at === 'string' ? sample.at : ''
              if (!at || !Number.isFinite(Date.parse(at))) continue
              samples.push({
                at,
                calls: Math.max(0, Math.round(Number(sample.calls) || 0)),
                tokens: Math.max(0, Math.round(Number(sample.tokens) || 0)),
                usd: roundUsd(Number(sample.usd) || 0),
              })
            }
          }
          const history: TokenBudgetHistorySample[] = []
          if (Array.isArray(row.history)) {
            for (const candidate of row.history.slice(-MAX_BUDGET_HISTORY)) {
              if (!candidate || typeof candidate !== 'object') continue
              const sample = candidate as Record<string, unknown>
              const at = typeof sample.at === 'string' ? sample.at : ''
              if (!at || !Number.isFinite(Date.parse(at))) continue
              history.push({
                at,
                periodStart: typeof sample.periodStart === 'string' ? sample.periodStart : windowStart,
                calls: Math.max(0, Math.round(Number(sample.calls) || 0)),
                tokens: Math.max(0, Math.round(Number(sample.tokens) || 0)),
                usd: roundUsd(Number(sample.usd) || 0),
                deltaCalls: Math.max(0, Math.round(Number(sample.deltaCalls) || 0)),
                deltaTokens: Math.max(0, Math.round(Number(sample.deltaTokens) || 0)),
                deltaUsd: roundUsd(Number(sample.deltaUsd) || 0),
              })
            }
          }
          const parseAttributionMap = (rawMap: unknown): Record<string, TokenBudgetAttributionBucket> | undefined => {
            if (!rawMap || typeof rawMap !== 'object' || Array.isArray(rawMap)) return undefined
            const output: Record<string, TokenBudgetAttributionBucket> = {}
            for (const [key, rawBucket] of Object.entries(rawMap as Record<string, unknown>).slice(0, MAX_BUDGET_ATTRIBUTION_KEYS)) {
              if (!key || !rawBucket || typeof rawBucket !== 'object' || Array.isArray(rawBucket)) continue
              const bucket = rawBucket as Record<string, unknown>
              output[key.slice(0, 120)] = {
                calls: Math.max(0, Math.round(Number(bucket.calls) || 0)),
                tokens: Math.max(0, Math.round(Number(bucket.tokens) || 0)),
                usd: roundUsd(Number(bucket.usd) || 0),
                mismatches: Math.max(0, Math.round(Number(bucket.mismatches) || 0)),
              }
            }
            return Object.keys(output).length > 0 ? output : undefined
          }
          const byMethod = parseAttributionMap(row.byMethod)
          const byName = parseAttributionMap(row.byName)
          const chargedCallIds = Array.isArray(row.chargedCallIds)
            ? row.chargedCallIds.filter((id): id is string => typeof id === 'string' && id.length > 0).slice(-MAX_CHARGED_CALL_IDS)
            : undefined
          counters[tokenId] = {
            tokenId,
            period,
            windowStart,
            windowEnd,
            tokens: Math.max(0, Math.round(Number(row.tokens) || 0)),
            usd: roundUsd(Number(row.usd) || 0),
            calls: Math.max(0, Math.round(Number(row.calls) || 0)),
            updatedAt: typeof row.updatedAt === 'string' ? row.updatedAt : new Date(0).toISOString(),
            alertedWarning: row.alertedWarning === true,
            alertedExceeded: row.alertedExceeded === true,
            trendAlertedFor: typeof row.trendAlertedFor === 'string' ? row.trendAlertedFor : null,
            samples,
            history,
            ...(chargedCallIds && chargedCallIds.length > 0 ? { chargedCallIds } : {}),
            ...(byMethod ? { byMethod } : {}),
            ...(byName ? { byName } : {}),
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
      alertedWarning: false,
      alertedExceeded: false,
      samples: [],
      history: existing?.history ? [...existing.history] : [],
      chargedCallIds: [],
    } satisfies StoredCounter
  }

  /**
   * Check the current period without charging it. Report mode always allows
   * the call; enforce mode refuses once either configured limit is reached.
   * A fresh period starts at zero; its row is persisted on the first charge.
   */
  async inspect(
    tokenId: string,
    config: TokenBudgetConfig,
    nowMs = Date.now(),
    scope?: TokenBudgetScopeRef | null,
  ): Promise<TokenBudgetInspectResult> {
    return this.lock(async () => {
      const state = await this.loadState()
      const key = counterStorageKey(tokenId, scope)
      const counter = this.rollCounter(tokenId, config, state.counters[key], nowMs)
      const snapshot = buildTokenBudgetSnapshot({
        config,
        counters: counter,
        nowMs,
        scope: scope ? { type: scope.type, name: scope.name } : null,
      })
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
    return (await this.chargeWithAlerts(tokenId, config, usage, nowMs)).snapshot
  }

  /**
   * R223: charge one call and report which budget thresholds were crossed for
   * the first time in this window. The markers are stored with the counter, so
   * one warning and one exceeded alert fire per threshold per period and the
   * next window starts clean.
   */
  async chargeWithAlerts(
    tokenId: string,
    config: TokenBudgetConfig,
    usage: TokenBudgetUsageCharge,
    nowMs = Date.now(),
    scope?: TokenBudgetScopeRef | null,
  ): Promise<TokenBudgetChargeResult> {
    return this.lock(async () => {
      const state = await this.loadState()
      const storageKey = counterStorageKey(tokenId, scope)
      const existing = state.counters[storageKey]
      const counter = { ...this.rollCounter(tokenId, config, existing, nowMs) }
      const callId = typeof usage.callId === 'string' ? usage.callId.trim().slice(0, 120) : ''
      const chargedCallIds = Array.isArray(counter.chargedCallIds) ? [...counter.chargedCallIds] : []
      if (callId && chargedCallIds.includes(callId)) {
        const snapshot = buildTokenBudgetSnapshot({
          config,
          counters: counter,
          nowMs,
          scope: scope ? { type: scope.type, name: scope.name } : null,
        })
        return { snapshot, alerts: { warning: false, exceeded: false }, trendAlert: null }
      }
      const warnedBefore = counter.alertedWarning === true
      const exceededBefore = counter.alertedExceeded === true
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
      if (callId) {
        chargedCallIds.push(callId)
        if (chargedCallIds.length > MAX_CHARGED_CALL_IDS) chargedCallIds.splice(0, chargedCallIds.length - MAX_CHARGED_CALL_IDS)
        counter.chargedCallIds = chargedCallIds
      }
      if (usage.attribution) {
        const applyAttribution = (
          field: 'byMethod' | 'byName',
          rawKey: string | null | undefined,
        ): void => {
          const key = typeof rawKey === 'string' ? rawKey.trim().slice(0, 120) : ''
          if (!key) return
          const map = counter[field] ?? {}
          let bucket = map[key]
          if (!bucket) {
            if (Object.keys(map).length >= MAX_BUDGET_ATTRIBUTION_KEYS) return
            bucket = { calls: 0, tokens: 0, usd: 0, mismatches: 0 }
            map[key] = bucket
          }
          bucket.calls += 1
          bucket.tokens += tokens
          bucket.usd = roundUsd(bucket.usd + usd)
          if (usage.attribution?.mismatch) bucket.mismatches += 1
          counter[field] = map
        }
        applyAttribution('byMethod', usage.attribution.method)
        applyAttribution('byName', usage.attribution.name)
      }
      const snapshot = buildTokenBudgetSnapshot({
        config,
        counters: counter,
        nowMs,
        scope: scope ? { type: scope.type, name: scope.name } : null,
      })
      const warning = !warnedBefore && (snapshot.state === 'warning' || snapshot.exceeded)
      const exceeded = !exceededBefore && snapshot.exceeded
      if (warning || snapshot.exceeded) counter.alertedWarning = true
      if (exceeded || snapshot.exceeded) counter.alertedExceeded = true
      const samples = Array.isArray(counter.samples) ? [...counter.samples] : []
      const lastSample = samples[samples.length - 1]
      const lastAt = lastSample ? Date.parse(lastSample.at) : Number.NaN
      if (!lastSample || !Number.isFinite(lastAt) || nowMs - lastAt >= sampleIntervalMs()) {
        const at = new Date(nowMs).toISOString()
        const deltaCalls = Math.max(0, counter.calls - (lastSample?.calls ?? 0))
        const deltaTokens = Math.max(0, counter.tokens - (lastSample?.tokens ?? 0))
        const deltaUsd = roundUsd(Math.max(0, counter.usd - (lastSample?.usd ?? 0)))
        samples.push({
          at,
          calls: counter.calls,
          tokens: counter.tokens,
          usd: counter.usd,
        })
        if (samples.length > MAX_BUDGET_SAMPLES) samples.splice(0, samples.length - MAX_BUDGET_SAMPLES)
        counter.samples = samples
        const history = Array.isArray(counter.history) ? [...counter.history] : []
        history.push({
          at,
          periodStart: counter.windowStart,
          calls: counter.calls,
          tokens: counter.tokens,
          usd: counter.usd,
          deltaCalls,
          deltaTokens,
          deltaUsd,
        })
        if (history.length > MAX_BUDGET_HISTORY) history.splice(0, history.length - MAX_BUDGET_HISTORY)
        counter.history = history
      }
      let trendAlert: TokenBudgetChargeResult['trendAlert'] = null
      const trendWindowKey = counter.windowStart
      if (counter.trendAlertedFor !== trendWindowKey) {
        const history = Array.isArray(counter.history) ? counter.history : []
        const forecast = computeBudgetHistoryForecast(history, {
          nowMs,
          limitCalls: config.limitCalls ?? null,
          limitTokens: config.limitTokens,
          limitUsd: config.limitUsd,
          warningPct: config.forecastThresholdPct ?? 80,
          windowEnd: counter.windowEnd,
        })
        if (forecast.sufficientData && (forecast.status === 'warning' || forecast.status === 'critical')) {
          counter.trendAlertedFor = trendWindowKey
          const scopeType = scope?.type ?? 'key'
          const scopeName = scope?.name ?? null
          const scopeLabel = scopeName ? `${scopeType}:${scopeName}` : 'key'
          trendAlert = {
            scope: scopeLabel,
            scopeType,
            scopeName,
            status: forecast.status,
            limitKind: forecast.limitKind,
            projectedPct: forecast.projectedPct,
            ratePerHour: forecast.ratePerHour,
            etaAt: forecast.etaAt,
            windowEnd: forecast.windowEnd,
            message: forecast.message,
          }
          writeLog({
            level: 'warning',
            msg: `token budget trend alert: scope=${scopeLabel} status=${forecast.status} limitKind=${forecast.limitKind ?? 'none'} projectedPct=${forecast.projectedPct ?? 'n/a'} etaAt=${forecast.etaAt ?? 'none'} windowEnd=${forecast.windowEnd ?? 'none'} ratePerHourCalls=${forecast.ratePerHour?.calls ?? 0} ratePerHourTokens=${forecast.ratePerHour?.tokens ?? 0} — ${forecast.message}`,
            method: 'tools/call',
            tool: scope?.type === 'tool' ? scope.name : null,
            durationMs: 0,
            status: 'warning',
          })
        }
      }
      state.counters[storageKey] = counter
      await this.persistState(state)
      return { snapshot, alerts: { warning, exceeded }, trendAlert }
    })
  }

  /**
   * R223: on a pre-call refusal claim the exceeded (and, if needed, warning)
   * threshold once for this window without charging any usage.
   */
  async claimAlert(
    tokenId: string,
    config: TokenBudgetConfig,
    kind: 'warning' | 'exceeded',
    nowMs = Date.now(),
    scope?: TokenBudgetScopeRef | null,
  ): Promise<TokenBudgetAlertClaim> {
    return this.lock(async () => {
      const state = await this.loadState()
      const storageKey = counterStorageKey(tokenId, scope)
      const existing = state.counters[storageKey]
      const counter = { ...this.rollCounter(tokenId, config, existing, nowMs) }
      const snapshot = buildTokenBudgetSnapshot({
        config,
        counters: counter,
        nowMs,
        scope: scope ? { type: scope.type, name: scope.name } : null,
      })
      const already = kind === 'warning' ? counter.alertedWarning === true : counter.alertedExceeded === true
      if (already) return { claimed: false, snapshot }
      const eligible = kind === 'warning' ? snapshot.state === 'warning' || snapshot.exceeded : snapshot.exceeded
      if (!eligible) return { claimed: false, snapshot }
      if (kind === 'warning') counter.alertedWarning = true
      else counter.alertedExceeded = true
      state.counters[storageKey] = counter
      await this.persistState(state)
      return { claimed: true, snapshot }
    })
  }

  /** Remove a token's counter (used when its budget is cleared). */
  async clear(tokenId: string): Promise<boolean> {
    return this.lock(async () => {
      const state = await this.loadState()
      const keys = Object.keys(state.counters).filter((key) => key === tokenId || key.startsWith(`${tokenId}::`))
      if (keys.length === 0) return false
      for (const key of keys) delete state.counters[key]
      await this.persistState(state)
      return true
    })
  }

  /** R553: sampled usage points for sparklines (current window, oldest first). */
  async readSamples(tokenId: string, scope?: TokenBudgetScopeRef | null): Promise<TokenBudgetSample[]> {
    const state = await this.loadState()
    const counter = state.counters[counterStorageKey(tokenId, scope)]
    return Array.isArray(counter?.samples) ? counter.samples : []
  }

  /** R554: sampled usage history across windows for export and period comparison. */
  async readHistory(tokenId: string, scope?: TokenBudgetScopeRef | null): Promise<TokenBudgetHistorySample[]> {
    const state = await this.loadState()
    const counter = state.counters[counterStorageKey(tokenId, scope)]
    return Array.isArray(counter?.history) ? counter.history : []
  }

  /** Read the raw persisted counter without rolling it (tests / diagnostics). */
  async readCounter(tokenId: string, scope?: TokenBudgetScopeRef | null): Promise<StoredCounter | null> {
    const state = await this.loadState()
    return state.counters[counterStorageKey(tokenId, scope)] ?? null
  }
}
