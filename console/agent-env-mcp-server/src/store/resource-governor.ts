import { cpus, freemem, loadavg, totalmem } from 'node:os'
import { dirname, join, resolve } from 'node:path'

import { ensureDir, writeFileAtomic } from '../lib/fsx.js'
import { readJsonStateFile } from '../lib/json-store.js'
import { withLock } from '../lib/lock.js'
import type { RunStore } from './runs.js'
import type { TraceStore } from './traces.js'

export type ResourcePressureLevel = 'nominal' | 'elevated' | 'high' | 'critical'
export type TaskPriorityTier = 'critical' | 'high' | 'normal' | 'low'

export interface ResourceGovernorConfig {
  autoThrottleEnabled: boolean
  autoScaleConcurrencyEnabled: boolean
  priorityBalancingEnabled: boolean
  minConcurrencyFloor: number
  maxConcurrencyCeiling: number
  criticalReservedSlots: number
  manualOverrideLimit: number | null
  targetP95LatencyMs: number
  minTargetSuccessRatePct: number
  maxAcceptableErrorRatePct: number
  cpuLoadThresholdPct: number
  memoryThresholdPct: number
  minAvailableMemoryMb: number
  maxParallelTokenBudget: number
  updatedAt: string
}

export interface ResourceGovernorAdjustmentEvent {
  ts: string
  previousLimit: number
  newLimit: number
  pressureLevel: ResourcePressureLevel
  reason: string
}

export interface LoadBalancerTierPolicy {
  tier: TaskPriorityTier
  maxConcurrency: number
  guaranteedSlots: number
  status: 'unthrottled' | 'prioritized' | 'throttled' | 'deferred'
  rationale: string
}

export interface SystemLoadBalancerState {
  priorityBalancingEnabled: boolean
  criticalReservedSlots: number
  minTargetSuccessRatePct: number
  tierLimits: Record<TaskPriorityTier, number>
  tierPolicies: LoadBalancerTierPolicy[]
}

export interface ResourceGovernorTelemetry {
  evaluatedAt: string
  config: ResourceGovernorConfig
  pressureLevel: ResourcePressureLevel
  recommendedConcurrency: number
  effectiveConcurrencyLimit: number
  adaptationReason: string
  loadBalancer: SystemLoadBalancerState
  metrics: {
    cpuLoadPct: number
    cpuCores: number
    memoryUsedMb: number
    memoryTotalMb: number
    memoryAvailableMb: number
    memoryUtilizationPct: number
    activeRunsCount: number
    queuedRunsCount: number
    activeBatchesCount: number
    activeTokenBudgetCommitted: number
    activeTokensConsumed: number
    tokenBudgetUtilizationPct: number
    oomPreventionActive: boolean
    tokenBudgetThrottled: boolean
    historicalRunsAnalyzed: number
    historicalP95LatencyMs: number
    historicalAvgLatencyMs: number
    historicalSuccessRatePct: number
    historicalErrorRatePct: number
    recentTimeoutsOrFailures: number
  }
  history: ResourceGovernorAdjustmentEvent[]
}

interface ResourceGovernorStateFile {
  version: 1
  config: ResourceGovernorConfig
  lastEffectiveLimit: number
  history: ResourceGovernorAdjustmentEvent[]
}

const DEFAULT_CONFIG: ResourceGovernorConfig = {
  autoThrottleEnabled: true,
  autoScaleConcurrencyEnabled: true,
  priorityBalancingEnabled: true,
  minConcurrencyFloor: 1,
  maxConcurrencyCeiling: 4,
  criticalReservedSlots: 1,
  manualOverrideLimit: null,
  targetP95LatencyMs: 2200,
  minTargetSuccessRatePct: 85,
  maxAcceptableErrorRatePct: 20,
  cpuLoadThresholdPct: 75,
  memoryThresholdPct: 82,
  minAvailableMemoryMb: 256,
  maxParallelTokenBudget: 96_000,
  updatedAt: new Date(0).toISOString(),
}

const PRIORITY_WEIGHTS: Record<TaskPriorityTier, number> = {
  critical: 4,
  high: 3,
  normal: 2,
  low: 1,
}

export function normalizeTaskPriority(raw?: string | null): TaskPriorityTier {
  if (raw === 'critical' || raw === 'high' || raw === 'normal' || raw === 'low') {
    return raw
  }
  return 'normal'
}

export function compareTaskPriority(a?: TaskPriorityTier | null, b?: TaskPriorityTier | null): number {
  const wa = PRIORITY_WEIGHTS[normalizeTaskPriority(a)]
  const wb = PRIORITY_WEIGHTS[normalizeTaskPriority(b)]
  return wb - wa
}

function isResourceGovernorFile(value: unknown): boolean {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value) &&
    Boolean((value as Partial<ResourceGovernorStateFile>).config)
}

export class GlobalResourceGovernor {
  private readonly file: string
  private stateCache: ResourceGovernorStateFile | null = null

  constructor(file: string) {
    this.file = resolve(file)
  }

  private get lockDir(): string {
    return join(dirname(this.file), '.locks')
  }

  async init(): Promise<void> {
    await ensureDir(dirname(this.file))
    await ensureDir(this.lockDir)
    await readJsonStateFile(this.file, { store: 'resource-governor', validate: isResourceGovernorFile })
  }

  private async loadState(): Promise<ResourceGovernorStateFile> {
    if (this.stateCache) return this.stateCache
    const read = await readJsonStateFile(this.file, { store: 'resource-governor', validate: isResourceGovernorFile })
    if (!read.ok) throw read.error
    if (!read.missing) {
      const parsed = read.value as Partial<ResourceGovernorStateFile>
      if (parsed.config && typeof parsed.config.maxConcurrencyCeiling === 'number') {
        const syncedAutoScale =
          parsed.config.autoScaleConcurrencyEnabled ??
          parsed.config.autoThrottleEnabled ??
          DEFAULT_CONFIG.autoScaleConcurrencyEnabled
        this.stateCache = {
          version: 1,
          config: {
            ...DEFAULT_CONFIG,
            ...parsed.config,
            autoThrottleEnabled: syncedAutoScale,
            autoScaleConcurrencyEnabled: syncedAutoScale,
          },
          lastEffectiveLimit: parsed.lastEffectiveLimit ?? parsed.config.maxConcurrencyCeiling,
          history: Array.isArray(parsed.history) ? parsed.history.slice(-30) : [],
        }
        return this.stateCache
      }
    }
    this.stateCache = {
      version: 1,
      config: { ...DEFAULT_CONFIG, updatedAt: new Date().toISOString() },
      lastEffectiveLimit: DEFAULT_CONFIG.maxConcurrencyCeiling,
      history: [],
    }
    return this.stateCache
  }

  private async saveState(state: ResourceGovernorStateFile): Promise<void> {
    this.stateCache = state
    await writeFileAtomic(this.file, `${JSON.stringify(state, null, 2)}\n`)
  }

  async updateConfig(patch: Partial<Omit<ResourceGovernorConfig, 'updatedAt'>>): Promise<ResourceGovernorConfig> {
    return withLock(this.lockDir, 'resource-governor', async () => {
      const state = await this.loadState()
      const minFloor = Math.max(1, Math.min(patch.minConcurrencyFloor ?? state.config.minConcurrencyFloor, 6))
      const maxCeil = Math.max(minFloor, Math.min(patch.maxConcurrencyCeiling ?? state.config.maxConcurrencyCeiling, 6))
      const reserved = Math.max(
        1,
        Math.min(patch.criticalReservedSlots ?? state.config.criticalReservedSlots ?? 1, maxCeil),
      )
      const manual =
        patch.manualOverrideLimit === undefined
          ? state.config.manualOverrideLimit
          : patch.manualOverrideLimit === null
            ? null
            : Math.max(1, Math.min(Math.round(patch.manualOverrideLimit), 6))

      const minSuccess =
        patch.minTargetSuccessRatePct !== undefined
          ? Math.max(10, Math.min(Math.round(patch.minTargetSuccessRatePct), 99))
          : (state.config.minTargetSuccessRatePct ?? 85)

      const maxErr =
        patch.maxAcceptableErrorRatePct !== undefined
          ? Math.max(2, Math.min(Math.round(patch.maxAcceptableErrorRatePct), 90))
          : patch.minTargetSuccessRatePct !== undefined
            ? Math.max(2, 100 - minSuccess)
            : state.config.maxAcceptableErrorRatePct

      const resolvedAutoScale =
        patch.autoScaleConcurrencyEnabled !== undefined
          ? patch.autoScaleConcurrencyEnabled
          : patch.autoThrottleEnabled !== undefined
            ? patch.autoThrottleEnabled
            : (state.config.autoScaleConcurrencyEnabled ?? state.config.autoThrottleEnabled)

      state.config = {
        autoThrottleEnabled: resolvedAutoScale,
        autoScaleConcurrencyEnabled: resolvedAutoScale,
        priorityBalancingEnabled: patch.priorityBalancingEnabled ?? state.config.priorityBalancingEnabled ?? true,
        minConcurrencyFloor: minFloor,
        maxConcurrencyCeiling: maxCeil,
        criticalReservedSlots: reserved,
        manualOverrideLimit: manual,
        targetP95LatencyMs: Math.max(
          200,
          Math.min(patch.targetP95LatencyMs ?? state.config.targetP95LatencyMs, 30_000),
        ),
        minTargetSuccessRatePct: minSuccess,
        maxAcceptableErrorRatePct: maxErr,
        cpuLoadThresholdPct: Math.max(20, Math.min(patch.cpuLoadThresholdPct ?? state.config.cpuLoadThresholdPct, 98)),
        memoryThresholdPct: Math.max(30, Math.min(patch.memoryThresholdPct ?? state.config.memoryThresholdPct, 98)),
        minAvailableMemoryMb: Math.max(
          64,
          Math.min(patch.minAvailableMemoryMb ?? state.config.minAvailableMemoryMb ?? 256, 4096),
        ),
        maxParallelTokenBudget: Math.max(
          10_000,
          Math.min(patch.maxParallelTokenBudget ?? state.config.maxParallelTokenBudget ?? 96_000, 1_000_000),
        ),
        updatedAt: new Date().toISOString(),
      }
      await this.saveState(state)
      return state.config
    })
  }

  async evaluate(
    runsStore: RunStore,
    tracesStore: TraceStore,
    activeBatchesCount = 0,
    simulatedLoadOverride?: {
      cpuLoadPct?: number
      memoryUtilizationPct?: number
      memoryAvailableMb?: number
      activeTokenBudgetCommitted?: number
      historicalP95LatencyMs?: number
      historicalErrorRatePct?: number
      historicalSuccessRatePct?: number
    },
  ): Promise<ResourceGovernorTelemetry> {
    const state = await this.loadState()
    const cfg = state.config

    // 1. Sample OS / process load
    const coreCount = Math.max(1, cpus().length)
    const load1m = loadavg()[0] ?? 0
    const rawCpuPct = Math.min(100, Math.max(4, Math.round((load1m / coreCount) * 100)))
    const totalMemMb = Math.max(256, Math.round(totalmem() / (1024 * 1024)))
    const freeMemMb = Math.max(0, Math.round(freemem() / (1024 * 1024)))
    const procRssMb = Math.round(process.memoryUsage().rss / (1024 * 1024))
    const sysMemPct = Math.round(((totalMemMb - freeMemMb) / totalMemMb) * 100)
    const procEnvelopePct = Math.min(95, Math.round((procRssMb / Math.min(totalMemMb, 4096)) * 100))
    const rawMemPct = Math.max(10, Math.min(98, Math.round(procEnvelopePct * 0.65 + sysMemPct * 0.35)))
    const rawAvailableMemMb = Math.max(32, Math.max(freeMemMb, Math.round(totalMemMb * ((100 - rawMemPct) / 100))))

    // 2. Sample historical Dojo runs and tool execution traces
    const [recentRuns, traceAnalysis] = await Promise.all([runsStore.list(40), tracesStore.analyze({ limit: 400 })])

    const runningOrWaitingRuns = recentRuns.filter((r) => r.status === 'running' || r.status === 'awaiting_approval')
    const queuedRunsCount = recentRuns.filter((r) => r.status === 'queued').length
    const activeRunsCount = runningOrWaitingRuns.length + queuedRunsCount

    const rawActiveTokenBudgetCommitted = runningOrWaitingRuns.reduce(
      (sum, r) => sum + Math.max(1000, r.maxTokenBudget || 24_000),
      0,
    )
    const activeTokensConsumed = runningOrWaitingRuns.reduce((sum, r) => sum + (r.tokensUsed || 0), 0)

    const finishedRuns = recentRuns.filter(
      (r) => r.status === 'succeeded' || r.status === 'failed' || r.status === 'timed_out',
    )
    const recentFailures = finishedRuns.filter(
      (r) => r.status === 'failed' || r.status === 'timed_out' || r.budgetExceeded !== null,
    ).length

    const runErrorRatePct = finishedRuns.length > 0 ? Math.round((recentFailures / finishedRuns.length) * 100) : 0
    const traceErrorRatePct = Math.round((traceAnalysis.totals.errorRate ?? 0) * 100)

    const cpuLoadPct = simulatedLoadOverride?.cpuLoadPct ?? rawCpuPct
    const memoryUtilizationPct = simulatedLoadOverride?.memoryUtilizationPct ?? rawMemPct
    const memoryAvailableMb =
      simulatedLoadOverride?.memoryAvailableMb !== undefined
        ? simulatedLoadOverride.memoryAvailableMb
        : simulatedLoadOverride?.memoryUtilizationPct !== undefined
          ? Math.max(16, Math.round(totalMemMb * ((100 - simulatedLoadOverride.memoryUtilizationPct) / 100)))
          : rawAvailableMemMb

    const activeTokenBudgetCommitted =
      simulatedLoadOverride?.activeTokenBudgetCommitted ?? rawActiveTokenBudgetCommitted
    const tokenBudgetUtilizationPct = Math.min(
      100,
      Math.round((activeTokenBudgetCommitted / Math.max(1, cfg.maxParallelTokenBudget)) * 100),
    )

    const historicalP95LatencyMs =
      simulatedLoadOverride?.historicalP95LatencyMs ?? Math.round(traceAnalysis.totals.p95Ms || 0)
    const historicalAvgLatencyMs = Math.round(traceAnalysis.totals.averageMs || 0)

    const rawErrorRatePct = Math.max(runErrorRatePct, traceErrorRatePct)
    const historicalErrorRatePct =
      simulatedLoadOverride?.historicalErrorRatePct !== undefined
        ? simulatedLoadOverride.historicalErrorRatePct
        : simulatedLoadOverride?.historicalSuccessRatePct !== undefined
          ? Math.max(0, 100 - simulatedLoadOverride.historicalSuccessRatePct)
          : rawErrorRatePct
    const historicalSuccessRatePct =
      simulatedLoadOverride?.historicalSuccessRatePct !== undefined
        ? simulatedLoadOverride.historicalSuccessRatePct
        : Math.max(0, 100 - historicalErrorRatePct)

    // 3. Compute pressure level, OOM guard, token budget headroom, and recommended concurrency
    let penaltySteps = 0
    const reasons: string[] = []

    const oomPreventionActive =
      memoryAvailableMb <= cfg.minAvailableMemoryMb || memoryUtilizationPct >= Math.max(cfg.memoryThresholdPct, 90)

    const tokenBudgetThrottled = activeTokenBudgetCommitted >= Math.round(cfg.maxParallelTokenBudget * 0.85)

    if (cpuLoadPct >= cfg.cpuLoadThresholdPct) {
      penaltySteps += cpuLoadPct >= 90 ? 2 : 1
      reasons.push(`CPU load ${cpuLoadPct}% (threshold ${cfg.cpuLoadThresholdPct}%)`)
    }
    if (memoryUtilizationPct >= cfg.memoryThresholdPct) {
      penaltySteps += memoryUtilizationPct >= 92 ? 2 : 1
      reasons.push(`RAM ${memoryUtilizationPct}% (threshold ${cfg.memoryThresholdPct}%)`)
    }
    if (memoryAvailableMb <= cfg.minAvailableMemoryMb) {
      penaltySteps += memoryAvailableMb <= Math.round(cfg.minAvailableMemoryMb * 0.65) ? 3 : 2
      reasons.push(`OOM protection: available RAM ${memoryAvailableMb} MB (minimum ${cfg.minAvailableMemoryMb} MB)`)
    }
    if (tokenBudgetThrottled) {
      penaltySteps += activeTokenBudgetCommitted >= cfg.maxParallelTokenBudget ? 2 : 1
      reasons.push(
        `in-flight token budget ${activeTokenBudgetCommitted.toLocaleString('en-US')} / ${cfg.maxParallelTokenBudget.toLocaleString('en-US')} tok (${tokenBudgetUtilizationPct}%)`,
      )
    }
    if (historicalP95LatencyMs > cfg.targetP95LatencyMs) {
      penaltySteps += historicalP95LatencyMs > cfg.targetP95LatencyMs * 1.8 ? 2 : 1
      reasons.push(`p95 latency ${historicalP95LatencyMs} ms (target <= ${cfg.targetP95LatencyMs} ms)`)
    }
    if (
      historicalErrorRatePct > cfg.maxAcceptableErrorRatePct ||
      historicalSuccessRatePct < cfg.minTargetSuccessRatePct
    ) {
      const severeDrop =
        historicalErrorRatePct > cfg.maxAcceptableErrorRatePct * 1.75 ||
        historicalSuccessRatePct < cfg.minTargetSuccessRatePct - 15
      penaltySteps += severeDrop ? 2 : 1
      reasons.push(
        `historical success ${historicalSuccessRatePct}% / errors ${historicalErrorRatePct}% (target >= ${cfg.minTargetSuccessRatePct}%)`,
      )
    }
    if (activeRunsCount >= cfg.maxConcurrencyCeiling + 2) {
      penaltySteps += 1
      reasons.push(`${activeRunsCount} active Dojo runs`)
    }

    const pressureLevel: ResourcePressureLevel =
      penaltySteps >= 4 || (oomPreventionActive && memoryAvailableMb <= Math.round(cfg.minAvailableMemoryMb * 0.65))
        ? 'critical'
        : penaltySteps >= 2 || oomPreventionActive
          ? 'high'
          : penaltySteps === 1
            ? 'elevated'
            : 'nominal'

    const memorySlotCap = oomPreventionActive
      ? cfg.minConcurrencyFloor
      : memoryUtilizationPct >= cfg.memoryThresholdPct
        ? Math.max(cfg.minConcurrencyFloor, cfg.maxConcurrencyCeiling - 1)
        : cfg.maxConcurrencyCeiling

    const tokenSlotCap =
      activeTokenBudgetCommitted >= cfg.maxParallelTokenBudget
        ? cfg.minConcurrencyFloor
        : tokenBudgetThrottled
          ? Math.max(cfg.minConcurrencyFloor, cfg.maxConcurrencyCeiling - 1)
          : cfg.maxConcurrencyCeiling

    const penaltyBasedConcurrency = Math.max(
      cfg.minConcurrencyFloor,
      Math.min(cfg.maxConcurrencyCeiling, cfg.maxConcurrencyCeiling - penaltySteps),
    )

    const recommendedConcurrency = Math.max(
      cfg.minConcurrencyFloor,
      Math.min(penaltyBasedConcurrency, memorySlotCap, tokenSlotCap),
    )

    const autoScaleActive = cfg.autoScaleConcurrencyEnabled && cfg.autoThrottleEnabled
    const effectiveConcurrencyLimit =
      cfg.manualOverrideLimit !== null
        ? cfg.manualOverrideLimit
        : autoScaleActive
          ? recommendedConcurrency
          : cfg.maxConcurrencyCeiling

    // 4. Compute System Load Balancer Priority-Tiered Concurrency Limits
    const criticalLimit = cfg.priorityBalancingEnabled
      ? Math.max(cfg.criticalReservedSlots, effectiveConcurrencyLimit)
      : effectiveConcurrencyLimit

    const highLimit = !cfg.priorityBalancingEnabled
      ? effectiveConcurrencyLimit
      : pressureLevel === 'critical'
        ? Math.max(1, effectiveConcurrencyLimit)
        : pressureLevel === 'high'
          ? Math.max(1, effectiveConcurrencyLimit)
          : effectiveConcurrencyLimit

    const normalLimit = !cfg.priorityBalancingEnabled
      ? effectiveConcurrencyLimit
      : pressureLevel === 'critical'
        ? Math.max(1, Math.floor(effectiveConcurrencyLimit / 2))
        : pressureLevel === 'high'
          ? Math.max(1, effectiveConcurrencyLimit - 1)
          : effectiveConcurrencyLimit

    const lowLimit = !cfg.priorityBalancingEnabled
      ? effectiveConcurrencyLimit
      : pressureLevel === 'critical'
        ? 0
        : pressureLevel === 'high' || pressureLevel === 'elevated'
          ? Math.max(1, effectiveConcurrencyLimit - 2)
          : Math.max(1, effectiveConcurrencyLimit - 1)

    const tierLimits: Record<TaskPriorityTier, number> = {
      critical: criticalLimit,
      high: highLimit,
      normal: normalLimit,
      low: lowLimit,
    }

    const tierPolicies: LoadBalancerTierPolicy[] = [
      {
        tier: 'critical',
        maxConcurrency: criticalLimit,
        guaranteedSlots: cfg.criticalReservedSlots,
        status: pressureLevel === 'nominal' ? 'unthrottled' : 'prioritized',
        rationale:
          pressureLevel === 'nominal'
            ? `Full resource allocation (x${criticalLimit}) with ${cfg.criticalReservedSlots} reserved slots guaranteed.`
            : `Protected critical priority (x${criticalLimit}): critical tasks skip the concurrency reduction at pressure ${pressureLevel}.`,
      },
      {
        tier: 'high',
        maxConcurrency: highLimit,
        guaranteedSlots: Math.min(1, highLimit),
        status: highLimit < cfg.maxConcurrencyCeiling ? 'throttled' : 'unthrottled',
        rationale:
          highLimit < cfg.maxConcurrencyCeiling
            ? `Scaling proportional to x${highLimit} to protect critical tasks and stabilize p95.`
            : `Full concurrency (x${highLimit}) for high-priority tasks.`,
      },
      {
        tier: 'normal',
        maxConcurrency: normalLimit,
        guaranteedSlots: 0,
        status: normalLimit < cfg.maxConcurrencyCeiling ? 'throttled' : 'unthrottled',
        rationale:
          normalLimit < cfg.maxConcurrencyCeiling
            ? `Reduced to x${normalLimit} because of system load or efficacy below ${cfg.minTargetSuccessRatePct}%.`
            : `Standard throughput (x${normalLimit}) under nominal conditions.`,
      },
      {
        tier: 'low',
        maxConcurrency: lowLimit,
        guaranteedSlots: 0,
        status: lowLimit === 0 ? 'deferred' : lowLimit < cfg.maxConcurrencyCeiling ? 'throttled' : 'unthrottled',
        rationale:
          lowLimit === 0
            ? 'Paused (x0) during critical overload: slots are reserved for critical/high tasks.'
            : `Limited background allocation (x${lowLimit}) so it does not compete with priority tasks.`,
      },
    ]

    const adaptationReason =
      cfg.manualOverrideLimit !== null
        ? `Manual operator override: concurrency set to x${cfg.manualOverrideLimit} (engine recommendation: x${recommendedConcurrency}).`
        : !autoScaleActive
          ? `Automatic throttling (auto-scale concurrency) is off: using the full ceiling of x${cfg.maxConcurrencyCeiling}.`
          : reasons.length > 0
            ? `System Load Balancer / Auto-Scale Concurrency: reduced to ×${effectiveConcurrencyLimit} (critical ×${criticalLimit}, normal ×${normalLimit}, low ×${lowLimit}) — detected ${reasons.join(', ')}.`
            : `Load is normal (CPU ${cpuLoadPct}%, free RAM ${memoryAvailableMb} MB, token budget ${tokenBudgetUtilizationPct}%, p95 ${historicalP95LatencyMs} ms, efficacy ${historicalSuccessRatePct}%): full throughput x${effectiveConcurrencyLimit}.`

    const now = new Date().toISOString()
    if (state.lastEffectiveLimit !== effectiveConcurrencyLimit) {
      state.history.push({
        ts: now,
        previousLimit: state.lastEffectiveLimit,
        newLimit: effectiveConcurrencyLimit,
        pressureLevel,
        reason: adaptationReason,
      })
      state.history = state.history.slice(-25)
      state.lastEffectiveLimit = effectiveConcurrencyLimit
      await this.saveState(state).catch(() => undefined)
    }

    return {
      evaluatedAt: now,
      config: cfg,
      pressureLevel,
      recommendedConcurrency,
      effectiveConcurrencyLimit,
      adaptationReason,
      loadBalancer: {
        priorityBalancingEnabled: cfg.priorityBalancingEnabled,
        criticalReservedSlots: cfg.criticalReservedSlots,
        minTargetSuccessRatePct: cfg.minTargetSuccessRatePct,
        tierLimits,
        tierPolicies,
      },
      metrics: {
        cpuLoadPct,
        cpuCores: coreCount,
        memoryUsedMb: procRssMb,
        memoryTotalMb: totalMemMb,
        memoryAvailableMb,
        memoryUtilizationPct,
        activeRunsCount,
        queuedRunsCount,
        activeBatchesCount,
        activeTokenBudgetCommitted,
        activeTokensConsumed,
        tokenBudgetUtilizationPct,
        oomPreventionActive,
        tokenBudgetThrottled,
        historicalRunsAnalyzed: finishedRuns.length,
        historicalP95LatencyMs,
        historicalAvgLatencyMs,
        historicalSuccessRatePct,
        historicalErrorRatePct,
        recentTimeoutsOrFailures: recentFailures,
      },
      history: [...state.history].reverse(),
    }
  }

  /**
   * Priority-aware task dispatch planner for System Load Balancer.
   * Ensures critical tasks are always dispatched first and never starved by lower-priority work.
   */
  planWaveDispatch<
    T extends {
      key: string
      priority?: TaskPriorityTier | null
      wave?: number
    },
  >(
    readyTasks: T[],
    inFlightTasks: Array<{ key: string; priority?: TaskPriorityTier | null }>,
    batchConcurrency: number,
    telemetry: ResourceGovernorTelemetry,
  ): {
    selectedTasks: T[]
    deferredByLoadBalancer: Array<{
      key: string
      priority: TaskPriorityTier
      reason: string
    }>
  } {
    const sorted = [...readyTasks].sort((a, b) => {
      const prioDiff = compareTaskPriority(a.priority, b.priority)
      if (prioDiff !== 0) return prioDiff
      return (a.wave ?? 0) - (b.wave ?? 0)
    })

    const inFlightByTier: Record<TaskPriorityTier, number> = {
      critical: 0,
      high: 0,
      normal: 0,
      low: 0,
    }
    for (const item of inFlightTasks) {
      inFlightByTier[normalizeTaskPriority(item.priority)] += 1
    }

    const baseEffectiveLimit = Math.max(1, Math.min(batchConcurrency, telemetry.effectiveConcurrencyLimit))
    const criticalCeiling = Math.max(
      baseEffectiveLimit,
      Math.min(batchConcurrency, telemetry.loadBalancer.tierLimits.critical),
    )

    let totalInFlight = inFlightTasks.length
    const selectedTasks: T[] = []
    const deferredByLoadBalancer: Array<{
      key: string
      priority: TaskPriorityTier
      reason: string
    }> = []

    const hasPendingCritical = sorted.some((t) => normalizeTaskPriority(t.priority) === 'critical')

    for (const task of sorted) {
      const tier = normalizeTaskPriority(task.priority)
      const tierCap = telemetry.loadBalancer.priorityBalancingEnabled
        ? Math.min(batchConcurrency, telemetry.loadBalancer.tierLimits[tier])
        : baseEffectiveLimit

      const overallCeilingForTier = tier === 'critical' ? criticalCeiling : baseEffectiveLimit

      // Reserve slot for critical tasks if non-critical tasks would fill the entire pool
      const effectiveTierPool =
        tier !== 'critical' && hasPendingCritical && telemetry.loadBalancer.priorityBalancingEnabled
          ? Math.max(1, overallCeilingForTier - telemetry.loadBalancer.criticalReservedSlots)
          : overallCeilingForTier

      if (totalInFlight >= overallCeilingForTier) {
        deferredByLoadBalancer.push({
          key: task.key,
          priority: tier,
          reason: `Reached the global concurrency ceiling (x${overallCeilingForTier}) at pressure ${telemetry.pressureLevel}.`,
        })
        continue
      }

      if (tierCap === 0 && totalInFlight > 0) {
        deferredByLoadBalancer.push({
          key: task.key,
          priority: tier,
          reason: `Task with priority "${tier}" paused by the system load balancer during overload (${telemetry.pressureLevel}).`,
        })
        continue
      }

      const effectiveCap = tierCap === 0 && totalInFlight === 0 ? 1 : tierCap
      if (
        inFlightByTier[tier] >= effectiveCap ||
        (tier !== 'critical' &&
          totalInFlight >= effectiveTierPool &&
          inFlightByTier.critical === 0 &&
          hasPendingCritical)
      ) {
        deferredByLoadBalancer.push({
          key: task.key,
          priority: tier,
          reason: `Priority tier "${tier}" limit (x${tierCap}): resources reserved for higher priority tasks.`,
        })
        continue
      }

      selectedTasks.push(task)
      inFlightByTier[tier] += 1
      totalInFlight += 1
    }

    return { selectedTasks, deferredByLoadBalancer }
  }
}
