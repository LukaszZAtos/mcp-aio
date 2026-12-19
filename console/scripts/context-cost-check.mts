/**
 * R282 (T74): executable recomputation of every USD number in
 * `console/docs/context-cost-model.md`.
 *
 * Internal check only. It is not an MCP tool and must never be added to the
 * 382-tool catalogue. It recomputes the T55 schema re-pricing, the R14
 * multi-step task view and the carried-history examples from the stated token
 * counts, prices and 1.25x / 0.10x cache multipliers.
 *
 * Run from console/:
 *   npx tsx scripts/context-cost-check.mts            # print every figure
 *   npx tsx scripts/context-cost-check.mts --check    # exit 1 if any figure is off by more than a cent
 */
import { readFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

export const INPUT_PER_M = 2.0
export const OUTPUT_PER_M = 8.0
export const WRITE_MULT = 1.25
export const READ_MULT = 0.10
export const WRITE_PER_M = INPUT_PER_M * WRITE_MULT
export const READ_PER_M = INPUT_PER_M * READ_MULT

export const T55_FULL_SCHEMA = 190_610
export const T55_GATEWAY_SCHEMA = 2_533
export const R14_CODING_SCHEMA = 20_601

export const R14_TASKS = {
  gateway: {
    input: [56_145, 56_086, 46_001, 51_123, 43_490],
    output: [12_506, 19_688, 8_790, 9_929, 6_394],
    calls: [22, 22, 18, 20, 17],
    schema: T55_GATEWAY_SCHEMA,
  },
  coding: {
    input: [164_994, 164_940, 165_039, 165_069, 185_672],
    output: [2_356, 11_263, 2_524, 1_862, 1_470],
    calls: [8, 8, 8, 8, 9],
    schema: R14_CODING_SCHEMA,
  },
  full: {
    input: [1_525_058, 1_525_007, 1_525_105, 1_525_133, 1_715_744],
    output: [2_344, 11_305, 3_000, 1_851, 1_461],
    calls: [8, 8, 8, 8, 9],
    schema: T55_FULL_SCHEMA,
  },
} as const

export interface CostFigure {
  name: string
  value: number
}

const schemaPer1000 = (schema: number, factor: number): number =>
  (schema * factor * INPUT_PER_M * 1_000) / 1_000_000

const cachedFactor = (calls: number): number =>
  WRITE_MULT + READ_MULT * (calls - 1)

export function recomputeContextCost(): CostFigure[] {
  const figures: CostFigure[] = []
  const add = (name: string, value: number): void => {
    figures.push({ name, value })
  }

  // Assumed prices (USD per 1M tokens).
  add('input price', INPUT_PER_M)
  add('output price', OUTPUT_PER_M)
  add('cache write price', WRITE_PER_M)
  add('cache read price', READ_PER_M)

  // Section 2: T55 schema re-priced per 1,000 sessions.
  add('T55 linear full', schemaPer1000(T55_FULL_SCHEMA, 1))
  add('T55 linear gateway', schemaPer1000(T55_GATEWAY_SCHEMA, 1))
  add('write once full', schemaPer1000(T55_FULL_SCHEMA, WRITE_MULT))
  add('write once gateway', schemaPer1000(T55_GATEWAY_SCHEMA, WRITE_MULT))
  for (const calls of [10, 20, 50]) {
    const factor = cachedFactor(calls)
    add(`cached N=${calls} full`, schemaPer1000(T55_FULL_SCHEMA, factor))
    add(`cached N=${calls} gateway`, schemaPer1000(T55_GATEWAY_SCHEMA, factor))
    add(`linear N=${calls} full`, schemaPer1000(T55_FULL_SCHEMA, calls))
    add(`linear N=${calls} gateway`, schemaPer1000(T55_GATEWAY_SCHEMA, calls))
  }
  add('no cache hit N=10 full', schemaPer1000(T55_FULL_SCHEMA, 10 * WRITE_MULT))
  add('no cache hit N=10 gateway', schemaPer1000(T55_GATEWAY_SCHEMA, 10 * WRITE_MULT))

  // Section 3: R14 multi-step task view, mean of the five tasks.
  for (const profile of ['gateway', 'coding', 'full'] as const) {
    const rows = R14_TASKS[profile]
    const linearTasks = rows.input.map(
      (input, index) => (input * INPUT_PER_M + rows.output[index]! * OUTPUT_PER_M) / 1_000_000,
    )
    const meanInput = rows.input.reduce((sum, value) => sum + value, 0) / rows.input.length
    const meanOutput = rows.output.reduce((sum, value) => sum + value, 0) / rows.output.length
    const meanCalls = rows.calls.reduce((sum, value) => sum + value, 0) / rows.calls.length
    const meanLinear = linearTasks.reduce((sum, value) => sum + value, 0) / linearTasks.length

    for (const [label, h] of [['100% hits', 1], ['50% hits', 0.5], ['0% hits', 0]] as const) {
      const cachedTasks = rows.input.map((input, index) => {
        const calls = rows.calls[index]!
        const schemaTokens = calls * rows.schema
        const argsTokens = input - schemaTokens
        const factor = WRITE_MULT + (calls - 1) * (WRITE_MULT * (1 - h) + READ_MULT * h)
        return (
          (rows.schema * factor * INPUT_PER_M +
            argsTokens * INPUT_PER_M +
            rows.output[index]! * OUTPUT_PER_M) /
          1_000_000
        )
      })
      const meanCached = cachedTasks.reduce((sum, value) => sum + value, 0) / cachedTasks.length
      add(`${profile} cache ${label} per task`, meanCached)
      if (h === 1) {
        add(`${profile} linear per task`, meanLinear)
        add(`${profile} linear per 1000 tasks`, meanLinear * 1_000)
        add(`${profile} cache 100% per 1000 tasks`, meanCached * 1_000)
      }
    }

    // Worked example components for the full and gateway averages.
    if (profile === 'gateway' || profile === 'full') {
      const meanSchemaTokens = meanCalls * rows.schema
      const meanArgs = meanInput - meanSchemaTokens
      const factor = WRITE_MULT + READ_MULT * (meanCalls - 1)
      add(`${profile} avg schema tokens cost`, (rows.schema * factor * INPUT_PER_M) / 1_000_000)
      add(`${profile} avg arguments cost`, (meanArgs * INPUT_PER_M) / 1_000_000)
      add(`${profile} avg output cost`, (meanOutput * OUTPUT_PER_M) / 1_000_000)
      add(`${profile} avg linear input cost`, (meanInput * INPUT_PER_M) / 1_000_000)
    }
  }

  // Section 4: carried history sensitivity with the T65 full profile, N = 10 calls.
  const N = 10
  const fullSchemaCached = schemaPer1000(T55_FULL_SCHEMA, cachedFactor(N)) / 1_000
  const fullSchemaLinear = schemaPer1000(T55_FULL_SCHEMA, N) / 1_000

  // Growing history: each call adds g tokens; call i carries (i - 1) x g.
  // Each added block is written once (1.25x) and read on each later call (0.10x).
  const growCostPer1000 = (g: number): { history: number; total: number; linear: number } => {
    let factor = 0
    for (let call = 2; call <= N; call += 1) {
      factor += WRITE_MULT + READ_MULT * (N - call)
    }
    const history = (g * factor * INPUT_PER_M * 1_000) / 1_000_000
    const linearTokens = (g * ((N - 1) * N)) / 2
    const linearHistory = (linearTokens * INPUT_PER_M * 1_000) / 1_000_000
    return {
      history,
      total: fullSchemaCached * 1_000 + history,
      linear: fullSchemaLinear * 1_000 + linearHistory,
    }
  }
  const growing = growCostPer1000(42_800)
  add('history none', 0)
  add('history growing schema only per 1000', fullSchemaCached * 1_000)
  add('history growing g=42800 history per 1000', growing.history)
  add('history growing g=42800 total per 1000', growing.total)
  add('history growing g=42800 linear total per 1000', growing.linear)

  // Flat carried history H on every call: same factor as the schema (1.25 once, 0.10 after).
  for (const flat of [150_000, 193_300]) {
    const history = schemaPer1000(flat, cachedFactor(N))
    const linearHistory = schemaPer1000(flat, N)
    add(`history flat ${flat} history per 1000`, history)
    add(`history flat ${flat} total per 1000`, fullSchemaCached * 1_000 + history)
    add(`history flat ${flat} linear total per 1000`, fullSchemaLinear * 1_000 + linearHistory)
  }

  return figures
}

export interface CostCheckResult {
  ok: boolean
  mismatches: string[]
  docFigures: number[]
  computed: number
}

export function checkContextCostModel(docText: string): CostCheckResult {
  const figures = recomputeContextCost()
  const docFigures: number[] = []
  for (const match of docText.matchAll(/\$([0-9][0-9,]*(?:\.[0-9]+)?)/g)) {
    docFigures.push(Number(match[1]!.replace(/,/g, '')))
  }
  const tolerance = 0.01 + 1e-9
  const mismatches: string[] = []
  for (const value of docFigures) {
    if (!figures.some((figure) => Math.abs(figure.value - value) <= tolerance)) {
      mismatches.push(`doc figure $${value} does not match any recomputed value within a cent`)
    }
  }
  for (const figure of figures) {
    if (!docFigures.some((value) => Math.abs(figure.value - value) <= tolerance)) {
      mismatches.push(
        `recomputed ${figure.name} = $${figure.value.toFixed(6)} is missing from the doc (or off by more than a cent)`,
      )
    }
  }
  return { ok: mismatches.length === 0, mismatches, docFigures, computed: figures.length }
}

const isMain = process.argv[1] ? import.meta.url === pathToFileURL(process.argv[1]).href : false

if (isMain) {
  const consoleRoot = join(dirname(fileURLToPath(import.meta.url)), '..')
  const docPath = join(consoleRoot, 'docs', 'context-cost-model.md')
  if (process.argv.includes('--check')) {
    const doc = await readFile(docPath, 'utf8')
    const result = checkContextCostModel(doc)
    if (!result.ok) {
      console.error(`FAIL context cost check: ${result.mismatches.length} mismatch(es)`)
      for (const line of result.mismatches) console.error(`  - ${line}`)
      process.exit(1)
    }
    console.log(
      `PASS context cost check: ${result.docFigures.length} USD figures in ${docPath} match ${result.computed} recomputed values within $0.01`,
    )
  } else {
    for (const figure of recomputeContextCost()) {
      console.log(`${figure.name.padEnd(46)} $${figure.value.toFixed(6)}`)
    }
  }
}
