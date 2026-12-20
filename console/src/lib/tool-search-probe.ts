/**
 * Shared types for the R65 console search probe.
 *
 * The probe calls the real `searchToolCatalog` scorer on the server and returns
 * a compact copy of each hit with the read-only scoring trace. The view uses
 * these types only; it never re-ranks or re-scores a tool.
 */

export const PROBE_LANGS = ['en', 'pl', 'de', 'es', 'fr', 'uk'] as const
export type ProbeLang = (typeof PROBE_LANGS)[number]

export type ProbeReasonField = 'name' | 'title' | 'description' | 'group' | 'params'

export interface ProbeTermReason {
  term: string
  field: ProbeReasonField
  points: number
  action: boolean
}

export interface ProbeScoreEvent {
  kind: string
  op: 'add' | 'multiply'
  value: number
}

export interface ProbeExplanation {
  score: number
  actionIntent: string | null
  actionMatched: boolean
  terms: ProbeTermReason[]
  events: ProbeScoreEvent[]
}

export interface ProbeMatch {
  name: string
  group: string
  score: number
  explanation: ProbeExplanation | null
}

export interface ToolSearchProbeResponse {
  ok?: boolean
  query: string
  lang: ProbeLang
  count: number
  rejected: boolean
  matches: ProbeMatch[]
  nearestTools: string[]
  cutoff?: {
    threshold: number
    removed: Array<{ name: string; score: number }>
  }
}

export function isProbeLang(value: unknown): value is ProbeLang {
  return typeof value === 'string' && (PROBE_LANGS as readonly string[]).includes(value)
}
