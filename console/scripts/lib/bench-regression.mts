/*
  Decides whether the call-p95 regression check may block a run.

  `docs/proof-agent-ux/startup-baseline.json` was measured on another machine
  (gVisor, Node 24, 8 GB) with an older methodology (100 calls per level, one
  excluded warm-up call, one trial) while CI runs it on an Azure runner
  (Node 22, 16 GB) with 300 calls, 600 warm-up calls and the median of 45
  trials, so the percentage difference between the two is not a measurement of
  this change. Across eight runs of unchanged code the same percentage landed
  between -35.65% and +7.65%: the 5% limit sits inside the noise band, and the
  check turned red for a run that had not touched the server.

  The comparison therefore only blocks when the baseline was measured the same
  way on the same kind of machine. Everything else is still computed, printed
  and written into the timing report, with the reason it cannot block, and the
  absolute thresholds (`callP95Ms` and the memory ones) keep blocking in every
  run. Regenerating the baseline with
  `npx tsx scripts/bench-server.mts --write-baseline` (workflow `Bench
  baseline`) on the CI image makes the comparison blocking again without
  touching this rule or the 5% limit.
*/

export interface BenchEnvironment {
  node?: string
  platform?: string
  release?: string
  arch?: string
  cpus?: number
  totalMemMb?: number
}

export interface BenchMethodology {
  callsPerLevel?: number
  trialsPerLevel?: number
  latencyProcesses?: number
  warmupCalls?: number
}

export interface RegressionInput {
  /** Median p95 in milliseconds for this run. */
  currentP95Ms: number
  /** Median p95 in milliseconds recorded in the baseline. */
  baselineP95Ms: number
  /** Regression limit in percent. */
  limitPct: number
  currentEnvironment: BenchEnvironment
  baselineEnvironment?: BenchEnvironment
  currentMethodology: BenchMethodology
  baselineMethodology?: BenchMethodology
}

export interface RegressionVerdict {
  /** Percent change from the baseline, rounded to two decimals. */
  actualPct: number
  /** The largest median p95 in milliseconds the limit allows. */
  allowedP95Ms: number
  /** False when the comparison cannot describe this change. */
  comparable: boolean
  /** Why the comparison cannot block, in reading order. */
  reasons: string[]
  /** The verdict a caller should record: a non-comparable run never fails here. */
  ok: boolean
  note: string
}

const round = (value: number): number => Math.round(value * 100) / 100

const major = (version: string | undefined): string =>
  typeof version === 'string' && version.length > 0 ? version.replace(/^v/, '').split('.')[0] ?? version : 'unknown'

const describeEnvironment = (environment: BenchEnvironment | undefined): string =>
  environment
    ? `${environment.platform ?? 'unknown'} ${environment.release ?? 'unknown'} ${environment.arch ?? 'unknown'}, ${environment.cpus ?? 'unknown'} cpus, ${environment.totalMemMb ?? 'unknown'} MB, Node ${environment.node ?? 'unknown'}`
    : 'an unrecorded machine'

const describeMethodology = (methodology: BenchMethodology | undefined): string =>
  methodology
    ? `${methodology.callsPerLevel ?? 'unknown'} calls per level, ${methodology.trialsPerLevel ?? 'unknown'} trials, ${methodology.latencyProcesses ?? 'unknown'} processes, ${methodology.warmupCalls ?? 'unknown'} warm-up calls per level`
    : 'an unrecorded methodology'

/**
 * Compares two runs only when the numbers are comparable: same platform, same
 * kernel, same CPU count, same memory, same Node major, and the same load
 * methodology. A field the baseline does not record counts as a mismatch, so an
 * old baseline can never silently vouch for a different method.
 */
export function compareRegression(input: RegressionInput): RegressionVerdict {
  const allowedP95Ms = round(input.baselineP95Ms * (1 + input.limitPct / 100))
  const actualPct = input.baselineP95Ms > 0 ? round(((input.currentP95Ms - input.baselineP95Ms) / input.baselineP95Ms) * 100) : 0
  const reasons: string[] = []

  const baseline = input.baselineEnvironment
  const current = input.currentEnvironment
  const environmentPairs: Array<[keyof BenchEnvironment, string]> = [
    ['platform', 'platform'],
    ['release', 'kernel'],
    ['arch', 'architecture'],
    ['cpus', 'CPU count'],
    ['totalMemMb', 'memory'],
  ]
  for (const [field, label] of environmentPairs) {
    if (baseline?.[field] === undefined) reasons.push(`the baseline records no ${label}`)
    else if (baseline[field] !== current[field]) reasons.push(`${label} differs (baseline ${String(baseline[field])}, this run ${String(current[field])})`)
  }
  if (baseline?.node === undefined) reasons.push('the baseline records no Node version')
  else if (major(baseline.node) !== major(current.node)) reasons.push(`Node major differs (baseline ${baseline.node}, this run ${current.node ?? 'unknown'})`)

  const baselineMethod = input.baselineMethodology
  const currentMethod = input.currentMethodology
  const methodologyPairs: Array<[keyof BenchMethodology, string]> = [
    ['callsPerLevel', 'calls per level'],
    ['trialsPerLevel', 'trial count'],
    ['latencyProcesses', 'process count'],
    ['warmupCalls', 'warm-up calls'],
  ]
  for (const [field, label] of methodologyPairs) {
    if (baselineMethod?.[field] === undefined) reasons.push(`the baseline records no ${label}`)
    else if (baselineMethod[field] !== currentMethod[field]) reasons.push(`${label} differs (baseline ${String(baselineMethod[field])}, this run ${String(currentMethod[field])})`)
  }

  const comparable = reasons.length === 0
  const overLimit = input.currentP95Ms > allowedP95Ms
  const note = comparable
    ? `limit ${input.limitPct}% above baseline p95 ${input.baselineP95Ms} ms (allowed median p95 <= ${allowedP95Ms} ms)`
    : `reported only, the limit is not enforced: ${reasons.join('; ')}. The baseline was measured on ${describeEnvironment(baseline)} with ${describeMethodology(baselineMethod)}; this run used ${describeEnvironment(current)} with ${describeMethodology(currentMethod)}. Regenerate the baseline on this image with \`npx tsx scripts/bench-server.mts --write-baseline\` (workflow Bench baseline) to enforce the ${input.limitPct}% limit again. Absolute thresholds still block.`

  return {
    actualPct,
    allowedP95Ms,
    comparable,
    reasons,
    ok: comparable ? !overLimit : true,
    note,
  }
}
