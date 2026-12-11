/**
 * The router decides with numbers it already has: golden runs from C5 name a
 * model in their scope, receipts from this store name a model and a task class.
 * A cheaper model is used only while its measured pass rate stays within three
 * points of the best one; when it falls below that, the decision goes back to
 * the better model and the reason says so.
 */
import type { GoldenRun } from '../store/golden.js'
import { PriceStore, type ModelMeasurement, type PriceCatalog, type Receipt, type RouteDecision } from '../store/routing.js'

export const QUALITY_TOLERANCE = 0.03
export const SAVING_TARGET_PCT = 20
export const AB_TREATMENT_PCT = 10

export function goldenMeasurements(runs: GoldenRun[], taskClass?: string): ModelMeasurement[] {
  const byModel = new Map<string, { wins: number; total: number; samples: number }>()
  // The newest run per skill, version and model wins, so a rerun replaces an
  // old result instead of averaging with it.
  const latest = new Map<string, GoldenRun>()
  for (const run of runs) {
    if (!run.scope.model) continue
    if (taskClass && run.scope.skillSlug && run.scope.skillSlug !== taskClass) continue
    const key = `${run.scope.skillSlug ?? ''}|${run.scope.skillVersion ?? ''}|${run.scope.model}`
    const previous = latest.get(key)
    if (!previous || previous.at < run.at) latest.set(key, run)
  }
  for (const run of latest.values()) {
    const model = run.scope.model as string
    const entry = byModel.get(model) ?? { wins: 0, total: 0, samples: 0 }
    entry.wins += Math.round(run.passRate * run.total)
    entry.total += run.total
    entry.samples += 1
    byModel.set(model, entry)
  }
  return [...byModel.entries()].map(([model, value]) => ({
    model,
    passRate: value.total > 0 ? value.wins / value.total : null,
    samples: value.samples,
    source: 'golden' as const,
  }))
}

export function receiptMeasurements(receipts: Receipt[], taskClass?: string): ModelMeasurement[] {
  const byModel = new Map<string, { wins: number; total: number }>()
  for (const receipt of receipts) {
    if (taskClass && receipt.taskClass !== taskClass) continue
    if (receipt.outcome === 'unknown') continue
    const entry = byModel.get(receipt.model) ?? { wins: 0, total: 0 }
    entry.total += 1
    if (receipt.outcome === 'success') entry.wins += 1
    byModel.set(receipt.model, entry)
  }
  return [...byModel.entries()].map(([model, value]) => ({
    model,
    passRate: value.total > 0 ? value.wins / value.total : null,
    samples: value.total,
    source: 'receipts' as const,
  }))
}

/** Golden results are the benchmark; receipts fill models the evals do not cover. */
export function mergeMeasurements(golden: ModelMeasurement[], receipts: ModelMeasurement[]): ModelMeasurement[] {
  const merged = new Map<string, ModelMeasurement>()
  for (const measurement of receipts) merged.set(measurement.model, measurement)
  for (const measurement of golden) merged.set(measurement.model, measurement)
  return [...merged.values()].sort((a, b) => (b.passRate ?? -1) - (a.passRate ?? -1))
}

export interface RouteInput {
  taskClass: string
  tokensIn: number
  tokensOut: number
  qualityFloorPct?: number
  ab?: boolean
  sequence: number
  /** Set by the budget policy when the envelope is past its degrade share. */
  preferCheapest?: boolean
  budgetNote?: string
}

export interface RouteOutcome {
  model: string
  tier: string | null
  reason: string
  fallback: boolean
  alternatives: RouteDecision['alternatives']
  evidence: RouteDecision['evidence']
  estimatedCostUsd: number | null
  baselineCostUsd: number | null
  savingPct: number | null
  ab: RouteDecision['ab']
}

function hashBucket(seed: string): number {
  let hash = 2166136261
  for (let index = 0; index < seed.length; index += 1) {
    hash ^= seed.charCodeAt(index)
    hash = Math.imul(hash, 16777619)
  }
  return Math.abs(hash) % 100
}

function money(value: number | null): string {
  return value === null ? 'no price' : `$${value.toFixed(6)}`
}

export function decideRoute(
  catalog: PriceCatalog,
  measurements: ModelMeasurement[],
  input: RouteInput,
  counts: { goldenRuns: number; receipts: number },
): RouteOutcome {
  const priced = Object.entries(catalog.models)
  const baselineModel = priced.some(([model]) => model === catalog.baselineModel)
    ? catalog.baselineModel
    : (priced[0]?.[0] ?? '')

  if (priced.length === 0) {
    return {
      model: '',
      tier: null,
      reason: 'no_price_list: routing/prices.json has no model with a unit price, so no model can be chosen',
      fallback: true,
      alternatives: [],
      evidence: { goldenRuns: 0, receipts: 0, perModel: [] },
      estimatedCostUsd: null,
      baselineCostUsd: null,
      savingPct: null,
      ab: { enabled: false, bucket: 0, arm: 'control', challenger: null },
    }
  }

  const costOf = (model: string): number | null => {
    const price = catalog.models[model]
    return price ? PriceStore.cost(price, input.tokensIn, input.tokensOut) : null
  }

  const known = measurements.filter((measurement) => measurement.passRate !== null)
  const best = known[0] ?? null
  const incumbent = best?.model ?? baselineModel
  const tolerance = QUALITY_TOLERANCE
  const floor = input.qualityFloorPct === undefined ? null : input.qualityFloorPct / 100

  const alternatives: RouteDecision['alternatives'] = priced
    .map(([model, price]) => {
      const measurement = measurements.find((entry) => entry.model === model)
      const passRate = measurement?.passRate ?? null
      const estimated = costOf(model)
      const loses = best !== null && passRate !== null && passRate < (best.passRate as number) - tolerance
      return {
        model,
        passRate,
        samples: measurement?.samples ?? 0,
        estimatedCostUsd: estimated,
        chosen: false,
        note:
          passRate === null
            ? `no measurement; ${price.tier ?? 'unranked'} tier at ${money(estimated)}`
            : loses
              ? `regression_excluded: ${(passRate * 100).toFixed(2)}% is more than ${tolerance * 100} points below ${best?.model} (${((best?.passRate ?? 0) * 100).toFixed(2)}%)`
              : `eligible at ${(passRate * 100).toFixed(2)}% and ${money(estimated)}`,
      }
    })
    .sort((a, b) => (b.passRate ?? -1) - (a.passRate ?? -1))

  const eligible = alternatives.filter((entry) => {
    if (entry.estimatedCostUsd === null) return false
    if (entry.passRate === null) return entry.model === baselineModel
    if (floor !== null && entry.passRate < floor) return false
    return best === null || entry.passRate >= (best.passRate as number) - tolerance
  })
  const cheapest = [...eligible].sort((a, b) => (a.estimatedCostUsd ?? 0) - (b.estimatedCostUsd ?? 0))[0]

  const bucket = hashBucket(`${input.taskClass}:${input.sequence}`)
  const abEnabled = input.ab === true
  const treatment = abEnabled && bucket < AB_TREATMENT_PCT
  const challengerModel = [...priced].sort((a, b) => (costOf(a[0]) ?? 0) - (costOf(b[0]) ?? 0))[0]?.[0] ?? null

  let model = cheapest?.model ?? baselineModel
  let reason: string
  let fallback = false

  if (input.preferCheapest && challengerModel) {
    // The budget policy, not the experiment: the cheapest priced model is used
    // so the run can finish inside the envelope.
    model = challengerModel
    fallback = false
    reason = `budget_degrade: ${input.budgetNote ?? 'the envelope is past its degrade share'}, so the cheapest priced model ${model} at ${money(costOf(model))} is used`
  } else if (treatment && challengerModel) {
    // The experiment decides this call, so it runs even before a measurement
    // exists: that is how the challenger collects its first data.
    model = challengerModel
    reason = `ab_treatment: ${model} at ${money(costOf(model))} is the challenger; bucket ${bucket} is below ${AB_TREATMENT_PCT}% so this call tests the cheaper arm`
  } else if (best === null) {
    model = baselineModel
    fallback = true
    reason = `no_data_fallback: no golden run and no receipt names a model for this task class, so ${baselineModel} is used until measurements exist`
  } else if (cheapest && cheapest.model !== incumbent) {
    reason = `cheapest_within_tolerance: ${cheapest.model} at ${money(cheapest.estimatedCostUsd)} keeps ${((cheapest.passRate ?? 0) * 100).toFixed(2)}% against ${incumbent} at ${((best.passRate ?? 0) * 100).toFixed(2)}% (limit ${tolerance * 100} points)`
  } else if (cheapest) {
    reason = `best_measured_quality: ${model} leads at ${((best.passRate ?? 0) * 100).toFixed(2)}% and no cheaper model stays within ${tolerance * 100} points`
  } else {
    model = baselineModel
    fallback = true
    reason = `no_eligible_model: every measured model is below the quality floor, so the baseline ${baselineModel} is used`
  }

  for (const alternative of alternatives) {
    if (alternative.model === model) {
      alternative.chosen = true
      alternative.note = `chosen: ${reason}`
    }
  }

  const estimatedCostUsd = costOf(model)
  const baselineCostUsd = costOf(baselineModel)
  const savingPct =
    estimatedCostUsd !== null && baselineCostUsd !== null && baselineCostUsd > 0
      ? ((baselineCostUsd - estimatedCostUsd) / baselineCostUsd) * 100
      : null

  return {
    model,
    tier: catalog.models[model]?.tier ?? null,
    reason,
    fallback,
    alternatives,
    evidence: { goldenRuns: counts.goldenRuns, receipts: counts.receipts, perModel: measurements },
    estimatedCostUsd,
    baselineCostUsd,
    savingPct,
    ab: { enabled: abEnabled, bucket, arm: treatment ? 'treatment' : 'control', challenger: challengerModel },
  }
}

export interface SavingReport {
  calls: number
  costUsd: number
  baselineCostUsd: number
  savingUsd: number
  savingPct: number | null
  targetPct: number
  meetsTarget: boolean | null
  note: string
  perModel: Array<{ model: string; calls: number; costUsd: number; passRate: number | null }>
  regressions: number
  ab: {
    control: { calls: number; wins: number; passRate: number | null }
    treatment: { calls: number; wins: number; passRate: number | null }
    z: number | null
    significant: boolean | null
    verdict: string
  }
}

/** Two-proportion z-test, so "no effect" is a decision and not a shrug. */
export function twoProportionZ(
  control: { wins: number; calls: number },
  treatment: { wins: number; calls: number },
): number | null {
  if (control.calls === 0 || treatment.calls === 0) return null
  const pooled = (control.wins + treatment.wins) / (control.calls + treatment.calls)
  const standardError = Math.sqrt(pooled * (1 - pooled) * (1 / control.calls + 1 / treatment.calls))
  if (standardError === 0) return null
  return (treatment.wins / treatment.calls - control.wins / control.calls) / standardError
}

export function summarizeSavings(
  receipts: Receipt[],
  routes: RouteDecision[],
  taskClass?: string,
): SavingReport {
  const relevant = taskClass ? receipts.filter((receipt) => receipt.taskClass === taskClass) : receipts
  const costUsd = relevant.reduce((sum, receipt) => sum + receipt.costUsd, 0)
  const baselineCostUsd = relevant.reduce((sum, receipt) => sum + receipt.baselineCostUsd, 0)
  const savingUsd = baselineCostUsd - costUsd
  const savingPct = baselineCostUsd > 0 ? (savingUsd / baselineCostUsd) * 100 : null

  const byModel = new Map<string, { calls: number; costUsd: number; wins: number; known: number }>()
  for (const receipt of relevant) {
    const entry = byModel.get(receipt.model) ?? { calls: 0, costUsd: 0, wins: 0, known: 0 }
    entry.calls += 1
    entry.costUsd += receipt.costUsd
    if (receipt.outcome !== 'unknown') {
      entry.known += 1
      if (receipt.outcome === 'success') entry.wins += 1
    }
    byModel.set(receipt.model, entry)
  }

  const arms = new Map<string, 'control' | 'treatment'>()
  for (const route of routes) arms.set(route.id, route.ab.arm)
  const armStats = { control: { calls: 0, wins: 0 }, treatment: { calls: 0, wins: 0 } }
  for (const receipt of relevant) {
    if (receipt.outcome === 'unknown') continue
    const arm = receipt.routeId ? arms.get(receipt.routeId) : undefined
    if (!arm) continue
    armStats[arm].calls += 1
    if (receipt.outcome === 'success') armStats[arm].wins += 1
  }
  const z = twoProportionZ(armStats.control, armStats.treatment)
  const significant = z === null ? null : Math.abs(z) >= 1.96
  const verdict =
    z === null
      ? 'no_effect_yet: one arm has no receipt with a verdict, so the experiment cannot be judged'
      : significant
        ? `significant: treatment differs by ${(((armStats.treatment.wins / armStats.treatment.calls) - (armStats.control.wins / armStats.control.calls)) * 100).toFixed(2)} points, |z| = ${Math.abs(z).toFixed(2)}`
        : `no_effect: |z| = ${Math.abs(z).toFixed(2)} is below 1.96, so the cheaper arm is not different from today's model`

  return {
    calls: relevant.length,
    costUsd,
    baselineCostUsd,
    savingUsd,
    savingPct,
    targetPct: SAVING_TARGET_PCT,
    meetsTarget: savingPct === null ? null : savingPct >= SAVING_TARGET_PCT,
    note:
      savingPct === null
        ? 'no receipt yet, so there is no cost to compare'
        : savingPct >= SAVING_TARGET_PCT
          ? `the measured saving is ${savingPct.toFixed(2)}%, at or above the ${SAVING_TARGET_PCT}% target`
          : `the measured saving is ${savingPct.toFixed(2)}%, below the ${SAVING_TARGET_PCT}% target; the router does not claim the target`,
    perModel: [...byModel.entries()]
      .map(([model, value]) => ({
        model,
        calls: value.calls,
        costUsd: value.costUsd,
        passRate: value.known > 0 ? value.wins / value.known : null,
      }))
      .sort((a, b) => b.calls - a.calls),
    regressions: relevant.filter((receipt) => receipt.regression?.blocked).length,
    ab: {
      control: {
        calls: armStats.control.calls,
        wins: armStats.control.wins,
        passRate: armStats.control.calls > 0 ? armStats.control.wins / armStats.control.calls : null,
      },
      treatment: {
        calls: armStats.treatment.calls,
        wins: armStats.treatment.wins,
        passRate: armStats.treatment.calls > 0 ? armStats.treatment.wins / armStats.treatment.calls : null,
      },
      z,
      significant,
      verdict,
    },
  }
}
