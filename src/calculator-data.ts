/*
  Data for the token cost calculator. Every number comes from an existing
  measurement in the repository:
  - per-profile tools/list schema tokens and tool counts:
    console/docs/proof-agent-ux/tasks.json (generated 2026-12-16, server trace,
    tokensMeasured: true, gpt-tokenizer r50k_base@4.1.2), mirrored in
    src/cost-data.ts;
  - catalogue totals: src/facts.ts (384 tools in 52 groups, 7 profiles);
  - hard-query reference: console/docs/tool-discovery.md and
    console/docs/proof-agent-ux/eval.json (generated 2026-12-17, 48 hard
    queries, tokens = ceil(chars / 4)).
  Do not invent a profile cost or edit a number here without updating the
  source measurement first. The site test checks this file against those
  evidence files.
*/
import { COST_PROFILES, type CostProfile, type CostProfileId } from './cost-data'
import { FACTS } from './facts'

export type CalculatorProfile = CostProfile
export type CalculatorProfileId = CostProfileId

export const CALCULATOR_PROFILES: readonly CalculatorProfile[] = COST_PROFILES
export const CALCULATOR_FULL: CalculatorProfile = COST_PROFILES.find((row) => row.id === 'full') ?? COST_PROFILES[COST_PROFILES.length - 1]!

export const CALCULATOR_LIMITS = { min: 1, max: 10000, default: 10 } as const

export const CALCULATOR_EVIDENCE = {
  facts: { tools: FACTS.tools, groups: FACTS.groups, profiles: FACTS.profiles },
  schemaRange: {
    gateway: COST_PROFILES[0]!.tokens,
    full: CALCULATOR_FULL.tokens,
  },
  hardQueries: {
    queries: 48,
    generatedAt: '2026-12-23',
    schemaOnly: { gateway: 1744, full: 135763 },
    averageTask: { gateway: 2533, full: 135775 },
  },
  measuredAt: '2026-12-23',
  tokenizer: 'gpt-tokenizer r50k_base@4.1.2',
  files: {
    tasks: 'console/docs/proof-agent-ux/tasks.json',
    discovery: 'console/docs/tool-discovery.md',
    eval: 'console/docs/proof-agent-ux/eval.json',
  },
} as const

export function findCalculatorProfile(id: string): CalculatorProfile {
  return CALCULATOR_PROFILES.find((row) => row.id === id) ?? CALCULATOR_PROFILES[0]!
}

/* Any value outside the allowed range is clamped, including NaN and fractions. */
export function clampCalls(value: number): number {
  const numeric = Number(value)
  if (Number.isNaN(numeric)) return CALCULATOR_LIMITS.min
  return Math.min(CALCULATOR_LIMITS.max, Math.max(CALCULATOR_LIMITS.min, Math.trunc(numeric)))
}

/* Parse what a reader typed: digits only, empty or invalid falls back to the minimum. */
export function parseCalls(text: string): number {
  const value = Number.parseInt(text.replace(/[^\d-]/g, ''), 10)
  return clampCalls(value)
}

export function sessionTokens(id: string, calls: number): number {
  return findCalculatorProfile(id).tokens * clampCalls(calls)
}

/* Percentage saved against the full profile. Full itself saves 0%. */
export function savingsPercent(id: string): number {
  const tokens = findCalculatorProfile(id).tokens
  return ((CALCULATOR_FULL.tokens - tokens) / CALCULATOR_FULL.tokens) * 100
}
