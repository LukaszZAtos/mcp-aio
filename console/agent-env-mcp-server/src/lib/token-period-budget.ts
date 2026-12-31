/**
 * R210 (G2): optional per-token period budgets (tokens and USD per UTC day,
 * ISO week or calendar month).
 *
 * Configuration is stored on the token record (`budget` in `tokens.json`) and
 * is never returned by the ordinary token listing. Usage counters live in a
 * separate state file updated under a file lock by `TokenBudgetStore`.
 *
 * Zero-config means report only: a token without `budget` has no limit and no
 * counter, and a configured budget stays read-only unless `mode` is `enforce`
 * (or `enforce: true`). Token budgets are independent from the R9 per-call and
 * per-session budgets and from the R125 in-memory tool rate limiter.
 */
import { resolveModelPricing } from './model-pricing.js'

export type TokenBudgetPeriod = 'day' | 'week' | 'month'
export type TokenBudgetMode = 'report' | 'enforce' | 'log-only'
export type TokenBudgetState = 'ok' | 'warning' | 'stop'
export type TokenBudgetDimension = 'tokens' | 'usd' | 'calls'

export const TOKEN_BUDGET_DEFAULT_WARNING_PCT = 80
export const TOKEN_BUDGET_DEFAULT_FORECAST_THRESHOLD_PCT = 80
export const TOKEN_BUDGET_DEFAULT_MODE: TokenBudgetMode = 'enforce'
export const TOKEN_BUDGET_DEFAULT_PERIOD: TokenBudgetPeriod = 'day'

/**
 * R581: built-in default budget policy applied to new keys when the owner has
 * not configured a policy and the token request does not opt out. Existing
 * keys are never rewritten by this policy. It is a safety cap with hard
 * cutoff, deliberately large for normal local use.
 */
export const BUILTIN_DEFAULT_TOKEN_BUDGET: Readonly<TokenBudgetConfig> = Object.freeze({
  period: 'day',
  limitTokens: 1_000_000,
  limitUsd: 10,
  limitCalls: 1000,
  warningPct: 80,
  mode: 'enforce',
  inputUsdPerMTok: null,
  outputUsdPerMTok: null,
})

export function builtinDefaultTokenBudget(): TokenBudgetConfig {
  return { ...BUILTIN_DEFAULT_TOKEN_BUDGET }
}

export interface TokenBudgetScopedOverride {
  enabled?: boolean
  limitTokens?: number | null
  limitUsd?: number | null
  limitCalls?: number | null
  warningPct?: number
  /** R556: per-scope exhaustion forecast alert threshold (0-100). */
  forecastThresholdPct?: number
  mode?: TokenBudgetMode
}

export interface TokenBudgetConfig {
  period: TokenBudgetPeriod
  limitTokens: number | null
  limitUsd: number | null
  limitCalls?: number | null
  warningPct: number
  /** R556: exhaustion forecast alert threshold (0-100, default 80). */
  forecastThresholdPct?: number
  mode: TokenBudgetMode
  inputUsdPerMTok: number | null
  outputUsdPerMTok: number | null
  /** R551: optional per-group and per-model limits; models inherit the group or key limits. */
  groupLimits?: Record<string, TokenBudgetScopedOverride>
  modelLimits?: Record<string, TokenBudgetScopedOverride>
  /** R552: optional per-tool limits, inherited from the tool group or key budget. */
  toolLimits?: Record<string, TokenBudgetScopedOverride>
}

export interface TokenBudgetWindow {
  windowStart: string
  windowEnd: string
  windowStartMs: number
  windowEndMs: number
}

export interface TokenBudgetAttributionBucket {
  calls: number
  tokens: number
  usd: number
  mismatches: number
}

export interface TokenBudgetCounters {
  windowStart: string
  windowEnd: string
  tokens: number
  usd: number
  calls: number
  updatedAt: string
  /** R583: SEP-2243 header-keyed breakdown (bounded), never used for blocking. */
  byMethod?: Record<string, TokenBudgetAttributionBucket>
  byName?: Record<string, TokenBudgetAttributionBucket>
}

export interface TokenBudgetRateForecast {
  /** `current_rate` extrapolates usage so far to the end of the window. */
  basis: 'current_rate'
  windowStart: string
  windowEnd: string
  elapsedMs: number
  remainingMs: number
  burnRateTokensPerDay: number
  burnRateUsdPerDay: number
  projectedTokens: number
  projectedUsd: number
  /** Days until the first configured limit is reached at the current rate; 0 when already exceeded. */
  daysToLimit: number | null
  projectedExceeded: boolean
  note: string
}

export interface TokenBudgetSnapshot {
  configured: true
  scope: 'token'
  /** R551: present only for group/model scoped snapshots. */
  scopeType?: 'group' | 'model' | 'tool'
  scopeName?: string | null
  period: TokenBudgetPeriod
  mode: TokenBudgetMode
  state: TokenBudgetState
  warningPct: number
  usedTokens: number
  limitTokens: number | null
  remainingTokens: number | null
  usedTokensPct: number | null
  usedUsd: number
  limitUsd: number | null
  remainingUsd: number | null
  usedUsdPct: number | null
  calls: number
  limitCalls: number | null
  remainingCalls: number | null
  usedCallsPct: number | null
  usedPct: number
  windowStart: string
  windowEnd: string
  resetsAt: string
  retryAfterSeconds: number
  exceeded: boolean
  exceededBy: TokenBudgetDimension | null
  blocked: boolean
  /** R223: forecast at the current burn rate, also embedded in warning/exceeded alerts. */
  forecast: TokenBudgetRateForecast
  message: string
  hint: string
  /** R583: optional header-keyed attribution breakdown for this counter window. */
  byMethod?: Record<string, TokenBudgetAttributionBucket>
  byName?: Record<string, TokenBudgetAttributionBucket>
}

/** R220: linear projection of the current period budget to the end of its window. */
export interface TokenBudgetForecast {
  basis: 'linear_window'
  elapsedPct: number
  projectedTokens: number
  projectedUsd: number
  projectedTokensPct: number | null
  projectedUsdPct: number | null
  projectedPct: number
  willExceed: boolean
  willExceedBy: TokenBudgetDimension | null
  state: TokenBudgetState
}
export type TokenBudgetParseResult =
  | { ok: true; value: TokenBudgetConfig | null }
  | { ok: false; error: string }

function asRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  return value as Record<string, unknown>
}

function firstDefined(record: Record<string, unknown>, keys: string[]): unknown {
  for (const key of keys) {
    if (record[key] !== undefined) return record[key]
  }
  return undefined
}

function parsePositiveNumber(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null
  const parsed = typeof value === 'number' ? value : typeof value === 'string' ? Number(value.trim()) : Number.NaN
  if (!Number.isFinite(parsed) || parsed <= 0) return null
  return parsed
}

function parseNonNegativeNumber(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null
  const parsed = typeof value === 'number' ? value : typeof value === 'string' ? Number(value.trim()) : Number.NaN
  if (!Number.isFinite(parsed) || parsed < 0) return null
  return parsed
}

function parsePeriod(value: unknown): TokenBudgetPeriod | null {
  const raw = typeof value === 'string' ? value.trim().toLowerCase() : ''
  if (raw === 'day' || raw === 'daily' || raw === '24h') return 'day'
  if (raw === 'week' || raw === 'weekly') return 'week'
  if (raw === 'month' || raw === 'monthly') return 'month'
  return null
}

function parseScopedOverride(raw: unknown, scopeType: 'group' | 'model' | 'tool', name: string): { ok: true; value: TokenBudgetScopedOverride } | { ok: false; error: string } {
  const record = asRecord(raw)
  if (!record) return { ok: false, error: `Token budget ${scopeType} "${name}" must be an object.` }
  const override: TokenBudgetScopedOverride = {}
  let hasField = false
  if (record.enabled !== undefined) {
    if (typeof record.enabled !== 'boolean') {
      return { ok: false, error: `Token budget ${scopeType} "${name}" enabled must be a boolean.` }
    }
    override.enabled = record.enabled
    hasField = true
  }
  if (record.limitTokens !== undefined && record.limitTokens !== null && record.limitTokens !== '') {
    const parsed = parsePositiveNumber(record.limitTokens)
    if (parsed === null) return { ok: false, error: `Token budget ${scopeType} "${name}" limitTokens must be a positive number.` }
    override.limitTokens = Math.max(1, Math.floor(parsed))
    hasField = true
  } else if (record.limitTokens === null) {
    override.limitTokens = null
    hasField = true
  }
  if (record.limitUsd !== undefined && record.limitUsd !== null && record.limitUsd !== '') {
    const parsed = parsePositiveNumber(record.limitUsd)
    if (parsed === null) return { ok: false, error: `Token budget ${scopeType} "${name}" limitUsd must be a positive number.` }
    override.limitUsd = parsed
    hasField = true
  } else if (record.limitUsd === null) {
    override.limitUsd = null
    hasField = true
  }
  if (record.limitCalls !== undefined && record.limitCalls !== null && record.limitCalls !== '') {
    const parsed = parsePositiveNumber(record.limitCalls)
    if (parsed === null) return { ok: false, error: `Token budget ${scopeType} "${name}" limitCalls must be a positive number.` }
    override.limitCalls = Math.max(1, Math.floor(parsed))
    hasField = true
  } else if (record.limitCalls === null) {
    override.limitCalls = null
    hasField = true
  }
  if (record.warningPct !== undefined && record.warningPct !== null && record.warningPct !== '') {
    const parsed = typeof record.warningPct === 'number' ? record.warningPct : Number(record.warningPct)
    if (!Number.isFinite(parsed) || parsed < 1 || parsed > 100) {
      return { ok: false, error: `Token budget ${scopeType} "${name}" warningPct must be between 1 and 100.` }
    }
    override.warningPct = Math.round(parsed)
    hasField = true
  }
  if (record.forecastThresholdPct !== undefined && record.forecastThresholdPct !== null && record.forecastThresholdPct !== '') {
    const parsed =
      typeof record.forecastThresholdPct === 'number'
        ? record.forecastThresholdPct
        : Number(String(record.forecastThresholdPct).trim())
    if (!Number.isFinite(parsed) || parsed < 0 || parsed > 100) {
      return { ok: false, error: 'invalid-budget-forecast-threshold' }
    }
    override.forecastThresholdPct = parsed
    hasField = true
  }
  if (record.mode !== undefined && record.mode !== null && record.mode !== '') {
    const parsed = parseBudgetMode(record.mode)
    if (!parsed) return { ok: false, error: `Token budget ${scopeType} "${name}" mode must be enforce, log-only or report.` }
    override.mode = parsed
    hasField = true
  }
  if (!hasField) {
    return { ok: false, error: `Token budget ${scopeType} "${name}" must set a limit, mode or warningPct.` }
  }
  if (scopeType === 'group' && override.enabled !== false && !('limitTokens' in override) && !('limitUsd' in override) && !('limitCalls' in override)) {
    return { ok: false, error: `Token budget group "${name}" must set limitTokens, limitUsd or limitCalls.` }
  }
  return { ok: true, value: override }
}

function parseScopedLimits(raw: unknown, scopeType: 'group' | 'model' | 'tool'): { ok: true; value: Record<string, TokenBudgetScopedOverride> | undefined } | { ok: false; error: string } {
  if (raw === undefined || raw === null) return { ok: true, value: undefined }
  const record = asRecord(raw)
  const entries: Array<[string, unknown]> = record
    ? Object.entries(record)
    : Array.isArray(raw)
      ? raw.map((item) => {
          const entry = asRecord(item)
          return [typeof entry?.name === 'string' ? entry.name : '', entry] as [string, unknown]
        })
      : []
  if (!record && !Array.isArray(raw)) {
    return { ok: false, error: `Token budget ${scopeType}Limits must be an object keyed by name.` }
  }
  const value: Record<string, TokenBudgetScopedOverride> = {}
  for (const [rawName, rawValue] of entries) {
    const name = String(rawName).trim()
    if (!name || name.length > 120) {
      return { ok: false, error: `Token budget ${scopeType}Limits has an empty or too long name.` }
    }
    const parsed = parseScopedOverride(rawValue, scopeType, name)
    if (!parsed.ok) return parsed
    value[name] = parsed.value
  }
  return { ok: true, value: Object.keys(value).length > 0 ? value : undefined }
}

function parseBudgetMode(value: unknown): TokenBudgetMode | null {
  if (typeof value !== 'string') return null
  const normalized = value.trim().toLowerCase().replace(/_/g, '-')
  if (normalized === 'enforce' || normalized === 'enforced' || normalized === 'block') return 'enforce'
  if (normalized === 'log-only' || normalized === 'logonly' || normalized === 'log' || normalized === 'observe') return 'log-only'
  if (normalized === 'report' || normalized === 'warn' || normalized === 'warning' || normalized === 'monitor') return 'report'
  return null
}

/**
 * Validate a budget definition. `null`, `undefined` and `{ enabled: false }`
 * mean "no budget" and clear a previous definition. Either `limitTokens` or
 * `limitUsd` (or both) is required; a malformed value is an error.
 */
export function normalizeTokenBudgetConfig(raw: unknown): TokenBudgetParseResult {
  if (raw === null || raw === undefined) return { ok: true, value: null }
  const record = asRecord(raw)
  if (!record) return { ok: false, error: 'Token budget must be an object or null.' }
  if (record.enabled === false) return { ok: true, value: null }
  if (record.enabled !== undefined && record.enabled !== true) {
    return { ok: false, error: 'Token budget "enabled" must be true, false or omitted.' }
  }

  const rawPeriod = firstDefined(record, ['period', 'window', 'interval'])
  const period = rawPeriod === undefined || rawPeriod === null || rawPeriod === ''
    ? TOKEN_BUDGET_DEFAULT_PERIOD
    : parsePeriod(rawPeriod)
  if (!period) return { ok: false, error: 'Token budget period must be day, week or month.' }

  const rawLimitTokens = firstDefined(record, ['limitTokens', 'tokens', 'tokenLimit', 'maxTokens'])
  let limitTokens: number | null = null
  if (rawLimitTokens !== undefined && rawLimitTokens !== null && rawLimitTokens !== '') {
    limitTokens = parsePositiveNumber(rawLimitTokens)
    if (limitTokens === null) return { ok: false, error: 'Token budget limitTokens must be a positive number.' }
    limitTokens = Math.floor(limitTokens)
    if (limitTokens < 1) return { ok: false, error: 'Token budget limitTokens must be at least 1.' }
  }

  const rawLimitUsd = firstDefined(record, ['limitUsd', 'usd', 'usdLimit', 'maxUsd', 'costUsdLimit'])
  let limitUsd: number | null = null
  if (rawLimitUsd !== undefined && rawLimitUsd !== null && rawLimitUsd !== '') {
    limitUsd = parsePositiveNumber(rawLimitUsd)
    if (limitUsd === null) return { ok: false, error: 'Token budget limitUsd must be a positive number.' }
  }

  const rawLimitCalls = firstDefined(record, ['limitCalls', 'calls', 'maxCalls', 'callLimit'])
  let limitCalls: number | null = null
  if (rawLimitCalls !== undefined && rawLimitCalls !== null && rawLimitCalls !== '') {
    limitCalls = parsePositiveNumber(rawLimitCalls)
    if (limitCalls === null) return { ok: false, error: 'Token budget limitCalls must be a positive number.' }
    limitCalls = Math.floor(limitCalls)
    if (limitCalls < 1) return { ok: false, error: 'Token budget limitCalls must be at least 1.' }
  }

  if (limitTokens === null && limitUsd === null && limitCalls === null) {
    return { ok: false, error: 'Token budget needs limitTokens, limitUsd or limitCalls.' }
  }

  const rawWarning = firstDefined(record, ['warningPct', 'warningPercent', 'warnPct'])
  let warningPct = TOKEN_BUDGET_DEFAULT_WARNING_PCT
  if (rawWarning !== undefined && rawWarning !== null && rawWarning !== '') {
    const parsed =
      typeof rawWarning === 'number' ? rawWarning : typeof rawWarning === 'string' ? Number(rawWarning.trim()) : Number.NaN
    if (!Number.isFinite(parsed) || parsed < 1 || parsed > 100) {
      return { ok: false, error: 'Token budget warningPct must be between 1 and 100.' }
    }
    warningPct = Math.round(parsed)
  }

  let forecastThresholdPct: number | undefined
  const rawForecast = firstDefined(record, ['forecastThresholdPct', 'forecastAlertThresholdPct'])
  if (rawForecast !== undefined && rawForecast !== null && rawForecast !== '') {
    const parsed =
      typeof rawForecast === 'number' ? rawForecast : typeof rawForecast === 'string' ? Number(rawForecast.trim()) : Number.NaN
    if (!Number.isFinite(parsed) || parsed < 0 || parsed > 100) {
      return { ok: false, error: 'invalid-budget-forecast-threshold' }
    }
    forecastThresholdPct = parsed
  }

  let mode: TokenBudgetMode = TOKEN_BUDGET_DEFAULT_MODE
  const rawMode = record.mode
  if (rawMode !== undefined && rawMode !== null && rawMode !== '') {
    const parsedMode = parseBudgetMode(rawMode)
    if (!parsedMode) return { ok: false, error: 'Token budget mode must be enforce, log-only or report.' }
    mode = parsedMode
  }
  if (record.enforce !== undefined) {
    if (typeof record.enforce !== 'boolean') return { ok: false, error: 'Token budget enforce must be a boolean.' }
    if (record.enforce) mode = 'enforce'
  }

  const rawInputRate = firstDefined(record, ['inputUsdPerMTok', 'inputUsdPer1M', 'usdPerMTokIn'])
  let inputUsdPerMTok: number | null = null
  if (rawInputRate !== undefined && rawInputRate !== null && rawInputRate !== '') {
    inputUsdPerMTok = parseNonNegativeNumber(rawInputRate)
    if (inputUsdPerMTok === null) {
      return { ok: false, error: 'Token budget inputUsdPerMTok must be a non-negative number.' }
    }
  }
  const rawOutputRate = firstDefined(record, ['outputUsdPerMTok', 'outputUsdPer1M', 'usdPerMTokOut'])
  let outputUsdPerMTok: number | null = null
  if (rawOutputRate !== undefined && rawOutputRate !== null && rawOutputRate !== '') {
    outputUsdPerMTok = parseNonNegativeNumber(rawOutputRate)
    if (outputUsdPerMTok === null) {
      return { ok: false, error: 'Token budget outputUsdPerMTok must be a non-negative number.' }
    }
  }

  const parsedGroups = parseScopedLimits(firstDefined(record, ['groupLimits', 'groups']), 'group')
  if (!parsedGroups.ok) return parsedGroups
  const parsedModels = parseScopedLimits(firstDefined(record, ['modelLimits', 'models']), 'model')
  if (!parsedModels.ok) return parsedModels
  const parsedTools = parseScopedLimits(firstDefined(record, ['toolLimits', 'perToolLimits']), 'tool')
  if (!parsedTools.ok) return parsedTools

  return {
    ok: true,
    value: {
      period,
      limitTokens,
      limitUsd,
      limitCalls,
      warningPct,
      ...(forecastThresholdPct !== undefined ? { forecastThresholdPct } : {}),
      mode,
      inputUsdPerMTok,
      outputUsdPerMTok,
      ...(parsedGroups.value ? { groupLimits: parsedGroups.value } : {}),
      ...(parsedModels.value ? { modelLimits: parsedModels.value } : {}),
      ...(parsedTools.value ? { toolLimits: parsedTools.value } : {}),
    },
  }
}

/**
 * R551: resolve a group or model scoped limit. A model inherits the parent
 * (group config when the tool belongs to a group, otherwise the key budget)
 * for every field it does not override. Returns null when no override exists.
 */
export function resolveTokenBudgetConfig(
  base: TokenBudgetConfig,
  scopeType: 'group' | 'model' | 'tool',
  name: string,
  parent?: TokenBudgetConfig | null,
): TokenBudgetConfig | null {
  const override =
    scopeType === 'group'
      ? base.groupLimits?.[name]
      : scopeType === 'model'
        ? base.modelLimits?.[name]
        : base.toolLimits?.[name]
  if (!override) return null
  if (override.enabled === false) return null
  const inherited = parent ?? base
  return {
    ...inherited,
    limitTokens: override.limitTokens !== undefined ? override.limitTokens : inherited.limitTokens,
    limitUsd: override.limitUsd !== undefined ? override.limitUsd : inherited.limitUsd,
    limitCalls: override.limitCalls !== undefined ? override.limitCalls : inherited.limitCalls ?? null,
    warningPct: override.warningPct ?? inherited.warningPct,
    forecastThresholdPct: override.forecastThresholdPct ?? inherited.forecastThresholdPct,
    mode: override.mode ?? inherited.mode,
    groupLimits: undefined,
    modelLimits: undefined,
    toolLimits: undefined,
  }
}

/** Lenient reader for persisted records: a malformed budget is ignored, never fatal. */
export function readTokenBudgetConfig(raw: unknown): TokenBudgetConfig | null {
  const parsed = normalizeTokenBudgetConfig(raw)
  return parsed.ok ? parsed.value : null
}

export function tokenBudgetWindow(period: TokenBudgetPeriod, nowMs = Date.now()): TokenBudgetWindow {
  const date = new Date(nowMs)
  const year = date.getUTCFullYear()
  const month = date.getUTCMonth()
  const day = date.getUTCDate()
  let startMs: number
  let endMs: number
  if (period === 'day') {
    startMs = Date.UTC(year, month, day)
    endMs = Date.UTC(year, month, day + 1)
  } else if (period === 'week') {
    const weekday = date.getUTCDay()
    const daysSinceMonday = (weekday + 6) % 7
    startMs = Date.UTC(year, month, day - daysSinceMonday)
    endMs = Date.UTC(year, month, day - daysSinceMonday + 7)
  } else {
    startMs = Date.UTC(year, month, 1)
    endMs = Date.UTC(year, month + 1, 1)
  }
  return {
    windowStart: new Date(startMs).toISOString(),
    windowEnd: new Date(endMs).toISOString(),
    windowStartMs: startMs,
    windowEndMs: endMs,
  }
}

/** Cost of one tool call in USD using the configured rates or the shipped catalog. */
export function tokenBudgetCallCostUsd(input: {
  inputTokens: number
  outputTokens: number
  config?: TokenBudgetConfig | null
}): number {
  const fallback = resolveModelPricing()
  const inputRate = input.config?.inputUsdPerMTok ?? fallback.inputUsdPer1M
  const outputRate = input.config?.outputUsdPerMTok ?? fallback.outputUsdPer1M
  const inputTokens = Math.max(0, Math.round(Number(input.inputTokens) || 0))
  const outputTokens = Math.max(0, Math.round(Number(input.outputTokens) || 0))
  const usd = (inputTokens / 1_000_000) * inputRate + (outputTokens / 1_000_000) * outputRate
  return roundUsd(usd)
}

export function roundUsd(value: number): number {
  if (!Number.isFinite(value)) return 0
  return Math.round(Math.max(0, value) * 1_000_000_000) / 1_000_000_000
}

function roundPct(value: number): number {
  return Number(value.toFixed(1))
}

function roundTo(value: number, digits: number): number {
  if (!Number.isFinite(value)) return 0
  const factor = 10 ** digits
  return Math.round(value * factor) / factor
}

/**
 * R223: forecast the period from the current burn rate. The window start and
 * end come from the same UTC window the counter uses; with no usage yet the
 * forecast says so and leaves daysToLimit null instead of inventing a rate.
 */
export function buildTokenBudgetForecast(input: {
  usedTokens: number
  usedUsd: number
  limitTokens: number | null
  limitUsd: number | null
  remainingTokens: number | null
  remainingUsd: number | null
  exceeded: boolean
  calls: number
  windowStartMs: number
  windowEndMs: number
  nowMs: number
}): TokenBudgetRateForecast {
  const windowStartMs = input.windowStartMs
  const windowEndMs = Math.max(windowStartMs, input.windowEndMs)
  const windowMs = Math.max(1, windowEndMs - windowStartMs)
  const elapsedMs = Math.min(windowMs, Math.max(1, input.nowMs - windowStartMs))
  const remainingMs = Math.max(0, windowEndMs - input.nowMs)
  const hasUsage = input.calls > 0 || input.usedTokens > 0 || input.usedUsd > 0
  const burnRateTokensPerMs = hasUsage ? input.usedTokens / elapsedMs : 0
  const burnRateUsdPerMs = hasUsage ? input.usedUsd / elapsedMs : 0
  const projectedTokens = Math.max(input.usedTokens, Math.round(input.usedTokens + burnRateTokensPerMs * remainingMs))
  const projectedUsd = roundUsd(Math.max(input.usedUsd, input.usedUsd + burnRateUsdPerMs * remainingMs))
  let daysToLimit: number | null = null
  if (input.exceeded) {
    daysToLimit = 0
  } else if (hasUsage) {
    const candidates: number[] = []
    const dayMs = 86_400_000
    if (input.limitTokens !== null && input.remainingTokens !== null && burnRateTokensPerMs > 0) {
      candidates.push(input.remainingTokens / (burnRateTokensPerMs * dayMs))
    }
    if (input.limitUsd !== null && input.remainingUsd !== null && burnRateUsdPerMs > 0) {
      candidates.push(input.remainingUsd / (burnRateUsdPerMs * dayMs))
    }
    if (candidates.length > 0) daysToLimit = roundTo(Math.max(0, Math.min(...candidates)), 2)
  }
  const projectedExceeded =
    input.exceeded ||
    (input.limitTokens !== null && projectedTokens >= input.limitTokens) ||
    (input.limitUsd !== null && projectedUsd + 1e-12 >= input.limitUsd)
  const note = !hasUsage
    ? 'No usage in this window yet; the forecast shows no burn rate.'
    : input.exceeded
      ? 'The limit is already reached in this window.'
      : daysToLimit !== null
        ? `At the current rate the next limit is reached in ${daysToLimit} day(s).`
        : 'At the current rate the window limit is not reached before the reset.'
  return {
    basis: 'current_rate',
    windowStart: new Date(windowStartMs).toISOString(),
    windowEnd: new Date(windowEndMs).toISOString(),
    elapsedMs,
    remainingMs,
    burnRateTokensPerDay: roundTo(burnRateTokensPerMs * 86_400_000, 2),
    burnRateUsdPerDay: roundTo(burnRateUsdPerMs * 86_400_000, 6),
    projectedTokens,
    projectedUsd,
    daysToLimit,
    projectedExceeded,
    note,
  }
}

export function buildTokenBudgetSnapshot(input: {
  config: TokenBudgetConfig
  counters: Pick<TokenBudgetCounters, 'windowStart' | 'windowEnd' | 'tokens' | 'usd' | 'calls' | 'byMethod' | 'byName'>
  nowMs?: number
  scope?: { type: 'group' | 'model' | 'tool'; name: string } | null
}): TokenBudgetSnapshot {
  const nowMs = input.nowMs ?? Date.now()
  const config = input.config
  const usedTokens = Math.max(0, Math.round(input.counters.tokens))
  const usedUsd = roundUsd(input.counters.usd)
  const usedCalls = Math.max(0, Math.round(input.counters.calls))
  const limitTokens = config.limitTokens === null ? null : Math.max(1, Math.floor(config.limitTokens))
  const limitUsd = config.limitUsd === null ? null : Math.max(0, config.limitUsd)
  const limitCalls = config.limitCalls === null || config.limitCalls === undefined ? null : Math.max(1, Math.floor(config.limitCalls))
  const remainingTokens = limitTokens === null ? null : Math.max(0, limitTokens - usedTokens)
  const remainingUsd = limitUsd === null ? null : roundUsd(Math.max(0, limitUsd - usedUsd))
  const remainingCalls = limitCalls === null ? null : Math.max(0, limitCalls - usedCalls)
  const usedTokensPct = limitTokens === null ? null : roundPct((usedTokens / limitTokens) * 100)
  const usedUsdPct = limitUsd === null ? null : roundPct((usedUsd / limitUsd) * 100)
  const usedCallsPct = limitCalls === null ? null : roundPct((usedCalls / limitCalls) * 100)
  const tokensExceeded = limitTokens !== null && usedTokens >= limitTokens
  const usdExceeded = limitUsd !== null && usedUsd + 1e-12 >= limitUsd
  const callsExceeded = limitCalls !== null && usedCalls >= limitCalls
  const exceededBy: TokenBudgetDimension | null = tokensExceeded ? 'tokens' : usdExceeded ? 'usd' : callsExceeded ? 'calls' : null
  const exceeded = exceededBy !== null
  const maxPct = Math.max(usedTokensPct ?? 0, usedUsdPct ?? 0, usedCallsPct ?? 0)
  const state: TokenBudgetState = exceeded ? 'stop' : maxPct >= config.warningPct ? 'warning' : 'ok'
  const window = tokenBudgetWindow(config.period, nowMs)
  const windowStartMs = Date.parse(input.counters.windowStart) || window.windowStartMs
  const windowEndMs = Date.parse(input.counters.windowEnd) || window.windowEndMs
  const retryAfterSeconds = Math.max(1, Math.ceil(Math.max(0, windowEndMs - nowMs) / 1000))
  const blocked = config.mode === 'enforce' && exceeded
  const forecast = buildTokenBudgetForecast({
    usedTokens,
    usedUsd,
    limitTokens,
    limitUsd,
    remainingTokens,
    remainingUsd,
    exceeded,
    calls: usedCalls,
    windowStartMs,
    windowEndMs,
    nowMs,
  })
  const forecastText =
    state === 'ok'
      ? ''
      : forecast.daysToLimit === null
        ? ` Forecast: ${forecast.projectedTokens} tokens / ${forecast.projectedUsd} USD by window end at the current rate.`
        : forecast.daysToLimit === 0
          ? ` Forecast: limit already reached; ${forecast.projectedTokens} tokens / ${forecast.projectedUsd} USD projected by window end at the current rate.`
          : ` Forecast: ${forecast.projectedTokens} tokens / ${forecast.projectedUsd} USD by window end; limit in ${forecast.daysToLimit} day(s) at the current rate.`
  const limitText = [
    limitTokens !== null ? `${usedTokens} / ${limitTokens} tokens` : null,
    limitUsd !== null ? `${usedUsd} / ${limitUsd} USD` : null,
    limitCalls !== null ? `${usedCalls} / ${limitCalls} calls` : null,
  ]
    .filter(Boolean)
    .join(', ')
  const scopeLabel = input.scope ? `${input.scope.type} "${input.scope.name}" ` : ''
  const scopeSuffix = input.scope ? ` [scope=${input.scope.type}:${input.scope.name}]` : ''
  const limitKind = exceededBy ?? 'limit'
  const limitDetail =
    limitKind === 'tokens'
      ? `${usedTokens} / ${limitTokens ?? 'unlimited'} tokens`
      : limitKind === 'usd'
        ? `${usedUsd} / ${limitUsd ?? 'unlimited'} USD`
        : `${usedCalls} / ${limitCalls ?? 'unlimited'} calls`
  const windowEndIso = new Date(windowEndMs).toISOString()
  const message = exceeded
    ? `${input.scope ? `Token ${config.period} budget for ${input.scope.type} "${input.scope.name}"` : `Token ${config.period} budget`} exceeded by ${limitKind} limit (${limitDetail}); all limits: ${limitText}. Limit renews at ${windowEndIso} (${retryAfterSeconds}s).${forecastText}${scopeSuffix}`
    : state === 'warning'
      ? `${input.scope ? `Token ${config.period} budget warning for ${input.scope.type} "${input.scope.name}"` : `Token ${config.period} budget warning`}: ${maxPct}% used (${limitText}; warning at ${config.warningPct}%).${forecastText}${scopeSuffix}`
      : `${input.scope ? `Token ${config.period} budget OK for ${input.scope.type} "${input.scope.name}"` : `Token ${config.period} budget OK`} (${limitText}).${scopeLabel ? '' : ''}`
  const hint = exceeded
    ? `Limit ${limitKind} renews at ${windowEndIso} (Retry-After ${retryAfterSeconds} s), or ask the operator to raise the ${input.scope ? `${input.scope.type} "${input.scope.name}"` : 'token'} budget.`
    : input.scope
      ? `The ${input.scope.type} "${input.scope.name}" token budget is monitored in ${config.mode} mode.`
      : `The token budget is monitored in ${config.mode} mode.`
  return {
    configured: true,
    scope: 'token',
    ...(input.scope ? { scopeType: input.scope.type, scopeName: input.scope.name } : {}),
    period: config.period,
    mode: config.mode,
    state,
    warningPct: config.warningPct,
    usedTokens,
    limitTokens,
    remainingTokens,
    usedTokensPct,
    usedUsd,
    limitUsd,
    remainingUsd,
    usedUsdPct,
    calls: usedCalls,
    limitCalls,
    remainingCalls,
    usedCallsPct,
    usedPct: roundPct(maxPct),
    windowStart: input.counters.windowStart,
    windowEnd: input.counters.windowEnd,
    resetsAt: input.counters.windowEnd,
    retryAfterSeconds,
    exceeded,
    exceededBy,
    blocked,
    forecast,
    message,
    hint,
    ...(input.counters.byMethod ? { byMethod: input.counters.byMethod } : {}),
    ...(input.counters.byName ? { byName: input.counters.byName } : {}),
  }
}

type MetaResult = {
  _meta?: Record<string, unknown>
  [key: string]: unknown
}

/**
 * R220: project the end-of-window usage from the current snapshot.
 *
 * Uses only the snapshot window and counters, so callers see the same number
 * whether they read `/api/token-budgets`, a tool result or an MCP Apps view.
 * A window that has not started or has already ended projects the current
 * usage unchanged instead of dividing by zero.
 */
export function forecastTokenBudget(snapshot: TokenBudgetSnapshot, nowMs = Date.now()): TokenBudgetForecast {
  const startMs = Date.parse(snapshot.windowStart)
  const endMs = Date.parse(snapshot.windowEnd)
  const validWindow = Number.isFinite(startMs) && Number.isFinite(endMs) && endMs > startMs
  const totalMs = validWindow ? endMs - startMs : 1
  const elapsedMs = validWindow ? Math.max(0, Math.min(endMs, nowMs) - startMs) : totalMs
  const elapsedFraction = validWindow ? Math.max(0, Math.min(1, elapsedMs / totalMs)) : 1
  const factor = elapsedFraction > 0 ? 1 / elapsedFraction : 1
  const projectedTokens = Math.round(snapshot.usedTokens * factor)
  const projectedUsd = roundUsd(snapshot.usedUsd * factor)
  const projectedTokensPct = snapshot.limitTokens === null ? null : roundPct((projectedTokens / snapshot.limitTokens) * 100)
  const projectedUsdPct = snapshot.limitUsd === null ? null : roundPct((projectedUsd / snapshot.limitUsd) * 100)
  const projectedPct = roundPct(Math.max(projectedTokensPct ?? 0, projectedUsdPct ?? 0))
  const tokensExceeded = snapshot.limitTokens !== null && projectedTokens >= snapshot.limitTokens
  const usdExceeded = snapshot.limitUsd !== null && projectedUsd + 1e-12 >= snapshot.limitUsd
  const willExceedBy: TokenBudgetDimension | null = tokensExceeded ? 'tokens' : usdExceeded ? 'usd' : null
  return {
    basis: 'linear_window',
    elapsedPct: roundPct(elapsedFraction * 100),
    projectedTokens,
    projectedUsd,
    projectedTokensPct,
    projectedUsdPct,
    projectedPct,
    willExceed: willExceedBy !== null,
    willExceedBy,
    state: willExceedBy !== null ? 'stop' : projectedPct >= snapshot.warningPct ? 'warning' : 'ok',
  }
}

/** Add (or replace) `_meta.tokenBudget` on a tool result without touching its text/JSON body. */
export function withTokenBudgetMeta<T>(result: T, snapshot: TokenBudgetSnapshot): T {
  if (!result || typeof result !== 'object' || Array.isArray(result)) return result
  const target = result as MetaResult
  const existing =
    target._meta && typeof target._meta === 'object' && !Array.isArray(target._meta) ? target._meta : {}
  return {
    ...(target as object),
    _meta: { ...existing, tokenBudget: snapshot },
  } as T
}
