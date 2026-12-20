import { canonicalJson } from '../lib/canonical.js'
import { measureTokens } from '../lib/token-count.js'
import type { DescribedTool } from '../lib/tool-discovery.js'
import type { UpstreamStatus } from './lifecycle.js'

export const UPSTREAM_BUDGET = Object.freeze({
  toolTokens: 600, serverTools: 15, serverTokens: 4_000,
  globalTools: 30, globalTokens: 8_000, discoveryTokens: 10_000,
})

export const FEDERATION_CONTEXT_LIMITS = Object.freeze({
  gateway: 600, tool_search: 4_000, full: 8_000, worstCase: 10_000,
})

export interface CatalogUsage {
  id: string
  status: UpstreamStatus
  toolCount: number
  catalogTokens: number
  name?: string
}

export interface FederationContextProfileCost {
  tokens: number
  limit: number
  within: boolean
}

export interface FederationContextCost {
  gateway: FederationContextProfileCost & { records: number }
  tool_search: FederationContextProfileCost & { matches: number }
  full: FederationContextProfileCost & { readyTools: number; readyUpstreams: number }
  worstCase: FederationContextProfileCost & { components: { gateway: number; tool_search: number; full: number } }
  readyTools: number
  readyUpstreams: number
}

export interface FederationContextInput {
  records: readonly CatalogUsage[]
  /** Measured per-tool prompt tokens; when absent, ready catalogTokens are used. */
  toolTokens?: readonly number[]
  /** Actual `tool_search` result payload to measure; defaults to compact previews of ready servers. */
  searchResponse?: unknown
}

async function measuredTokens(value: unknown): Promise<number> {
  const result = await measureTokens(canonicalJson(value))
  if (!result.measured) throw new Error('Federation context token measurement unavailable')
  return result.tokens
}

export async function measureFederationContextCost(input: FederationContextInput): Promise<FederationContextCost> {
  const limits = FEDERATION_CONTEXT_LIMITS
  const ready = input.records.filter(record => record.status === 'ready')
  const usage = readyUsage(input.records)
  const gatewayPayload = ready.map(record => ({
    id: record.id, name: record.name ?? record.id, toolCount: record.toolCount, catalogTokens: record.catalogTokens,
  }))
  const gatewayTokens = await measuredTokens(gatewayPayload)
  const fullTokens = input.toolTokens && input.toolTokens.length > 0
    ? input.toolTokens.reduce((sum, tokens) => sum + tokens, 0)
    : usage.catalogTokens
  const searchPayload = input.searchResponse ?? ready.slice(0, 8).map(record => ({
    name: record.name ?? record.id, toolCount: record.toolCount,
  }))
  const searchTokens = await measuredTokens(searchPayload)
  const matches = Array.isArray(searchPayload) ? searchPayload.length : 0
  const worstTokens = gatewayTokens + fullTokens + searchTokens
  const profile = (tokens: number, limit: number) => ({ tokens, limit, within: tokens <= limit })
  return {
    gateway: { ...profile(gatewayTokens, limits.gateway), records: ready.length },
    tool_search: { ...profile(searchTokens, limits.tool_search), matches },
    full: { ...profile(fullTokens, limits.full), readyTools: usage.toolCount, readyUpstreams: ready.length },
    worstCase: {
      ...profile(worstTokens, limits.worstCase),
      components: { gateway: gatewayTokens, tool_search: searchTokens, full: fullTokens },
    },
    readyTools: usage.toolCount,
    readyUpstreams: ready.length,
  }
}

type Rejection = 'too_many_tools' | 'tool_too_large' | 'server_budget_exceeded'
  | 'global_tool_limit' | 'global_budget_exceeded' | 'measurement_unavailable'

export type CatalogDecision =
  | { status: 'ready'; toolCount: number; catalogTokens: number; tools: Array<{ payload: string; promptTokens: number }> }
  | { status: 'degraded'; toolCount: 0; catalogTokens: 0; tools: []; reason: Rejection }

function reject(reason: Rejection): CatalogDecision {
  return { status: 'degraded', toolCount: 0, catalogTokens: 0, tools: [], reason }
}

export function readyUsage(records: readonly CatalogUsage[]) {
  let toolCount = 0
  let catalogTokens = 0
  for (const record of records) {
    if (record.status !== 'ready') continue
    for (const value of [record.toolCount, record.catalogTokens]) {
      if (!Number.isSafeInteger(value) || value < 0) throw new RangeError('Invalid upstream catalog usage')
    }
    toolCount += record.toolCount
    catalogTokens += record.catalogTokens
  }
  return { toolCount, catalogTokens }
}

// The caller supplies normalized, sanitized descriptions after name resolution.
// Preserve the exact measured JSON instead of retaining mutable schema references.
export async function assessUpstreamCatalog(
  id: string, descriptions: readonly DescribedTool[], records: readonly CatalogUsage[],
): Promise<CatalogDecision> {
  const limits = UPSTREAM_BUDGET
  if (descriptions.length > limits.serverTools) return reject('too_many_tools')
  const existing = readyUsage(records.filter(record => record.id !== id))
  if (existing.toolCount + descriptions.length > limits.globalTools) return reject('global_tool_limit')
  const tools = []
  let catalogTokens = 0
  for (const description of descriptions) {
    const payload = canonicalJson(description)
    // r50k_base has no token longer than 128 bytes. Avoid tokenizing huge schemas.
    if (Buffer.byteLength(payload) > limits.toolTokens * 128) return reject('tool_too_large')
    const count = await measureTokens(payload)
    if (!count.measured) return reject('measurement_unavailable')
    if (count.tokens > limits.toolTokens) return reject('tool_too_large')
    catalogTokens += count.tokens
    if (catalogTokens > limits.serverTokens) return reject('server_budget_exceeded')
    tools.push({ payload, promptTokens: count.tokens })
  }
  if (existing.catalogTokens + catalogTokens > limits.globalTokens) return reject('global_budget_exceeded')
  return { status: 'ready', toolCount: tools.length, catalogTokens, tools }
}
