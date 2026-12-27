/**
 * Policy simulation and shadow-mode impact replay engine.
 * Replays historical tool-call traces against a candidate access, read-only,
 * rate-limit, loop-guard, and output-size policy without blocking live traffic.
 * Pure ASCII English, zero external dependencies.
 */
import { createHash } from 'node:crypto'

import type { TraceEvent } from '../store/traces.js'

export type PolicySimulationReason =
  | 'denied_tool'
  | 'not_in_allowlist'
  | 'read_only_violation'
  | 'rate_limit_exceeded'
  | 'identical_call_loop'
  | 'consecutive_error_loop'
  | 'output_size_exceeded'

export interface CandidatePolicySpec {
  allowedTools?: string[] | null
  deniedTools?: string[]
  readOnlyOnly?: boolean
  maxCallsPerTokenWindow?: {
    maxCalls: number
    windowMs: number
  } | null
  loopGuard?: {
    windowMs: number
    maxIdenticalCallsInWindow: number
    maxConsecutiveErrors: number
  } | null
  maxOutputChars?: number | null
  tokenId?: string | null
}

export interface PolicySimulationOptions {
  readOnlyTools?: ReadonlySet<string> | ReadonlyMap<string, boolean> | null
  maxSamples?: number
  nowIso?: string
}

export interface PolicySimulationBlockedSample {
  ts: string
  subject: string
  tool: string
  reason: PolicySimulationReason
  detail: string
}

export interface PolicySimulationReport {
  format: 'mcp-aio-policy-simulation-v1'
  generatedAt: string
  readinessVerdict: 'safe_to_enforce' | 'review_impacts' | 'high_disruption'
  recommendation: string
  totals: {
    evaluatedCalls: number
    wouldAllow: number
    wouldBlock: number
    wouldWarn: number
    blockRate: number
    uniqueTokensAffected: number
    uniqueToolsAffected: number
  }
  byReason: Record<PolicySimulationReason, number>
  topBlockedTools: Array<{
    tool: string
    blockedCount: number
    totalCount: number
    blockRate: number
    primaryReason: PolicySimulationReason
  }>
  topAffectedTokens: Array<{
    subject: string
    blockedCount: number
    totalCount: number
    blockRate: number
  }>
  sampleBlockedCalls: PolicySimulationBlockedSample[]
}

const ALL_REASONS: readonly PolicySimulationReason[] = [
  'denied_tool',
  'not_in_allowlist',
  'read_only_violation',
  'rate_limit_exceeded',
  'identical_call_loop',
  'consecutive_error_loop',
  'output_size_exceeded',
]

const EXACT_READ_ONLY_TOOLS = new Set([
  'tool_search',
  'memory_get',
  'memory_list',
  'memory_search',
  'fs_read',
  'fs_list',
  'fs_grep',
  'skill_list',
  'skill_read',
  'env_overview',
  'env_check',
  'task_list',
  'goal_get',
  'goal_list',
  'handover_list',
  'handover_read',
  'artifact_list',
  'artifact_read',
  'artifact_grep',
  'graph_neighbors',
  'symbol_search',
  'symbol_trace',
  'code_health',
  'code_impact',
  'knowledge_context',
])

const READ_ONLY_SUFFIX_RE =
  /_(?:get|list|read|search|status|check|inspect|overview|trace|neighbors|verify|report|stats|audit|find|lookup|info|health)$/i

function round4(value: number): number {
  return Math.round(value * 10000) / 10000
}

function emptyReasonCounts(): Record<PolicySimulationReason, number> {
  return {
    denied_tool: 0,
    not_in_allowlist: 0,
    read_only_violation: 0,
    rate_limit_exceeded: 0,
    identical_call_loop: 0,
    consecutive_error_loop: 0,
    output_size_exceeded: 0,
  }
}

export function matchesToolGlob(tool: string, pattern: string): boolean {
  const name = tool.trim().toLowerCase()
  const raw = pattern.trim().toLowerCase()
  if (!raw) return false
  if (raw === '*') return true
  if (!raw.includes('*')) return name === raw
  const parts = raw.split('*')
  let pos = 0
  if (parts[0] && !name.startsWith(parts[0])) return false
  pos = parts[0]!.length
  for (let i = 1; i < parts.length - 1; i += 1) {
    const segment = parts[i]!
    if (!segment) continue
    const idx = name.indexOf(segment, pos)
    if (idx === -1) return false
    pos = idx + segment.length
  }
  const tail = parts[parts.length - 1]!
  if (tail) {
    if (!name.endsWith(tail)) return false
    if (name.length - tail.length < pos) return false
  }
  return true
}

export function isLikelyReadOnlyTool(
  tool: string,
  readOnlyTools?: ReadonlySet<string> | ReadonlyMap<string, boolean> | null,
): boolean {
  const clean = tool.trim()
  if (readOnlyTools) {
    if (readOnlyTools instanceof Map) {
      if (readOnlyTools.has(clean)) return readOnlyTools.get(clean) === true
    } else if (readOnlyTools instanceof Set) {
      return readOnlyTools.has(clean)
    }
  }
  const lower = clean.toLowerCase()
  if (EXACT_READ_ONLY_TOOLS.has(lower)) return true
  return READ_ONLY_SUFFIX_RE.test(lower)
}

function subjectForEvent(event: TraceEvent): string {
  return event.tokenId && event.tokenId.trim() ? event.tokenId.trim() : `agent:${event.agent || 'unknown'}`
}

function argDigest(args: string | undefined): string {
  return createHash('sha256').update(args ?? '', 'utf8').digest('hex').slice(0, 16)
}

function pruneTimestamps(list: number[], cutoffMs: number): number[] {
  let idx = 0
  while (idx < list.length && list[idx]! <= cutoffMs) idx += 1
  return idx > 0 ? list.slice(idx) : list
}

export function simulatePolicyImpact(
  events: readonly TraceEvent[],
  candidate: CandidatePolicySpec,
  options: PolicySimulationOptions = {},
): PolicySimulationReport {
  const generatedAt = options.nowIso ?? new Date().toISOString()
  const maxSamples = Math.max(0, Math.min(50, Math.round(options.maxSamples ?? 20)))
  const tokenFilter = candidate.tokenId?.trim() || null
  const deniedPatterns = (candidate.deniedTools ?? []).map((p) => p.trim()).filter(Boolean)
  const hasAllowlist = Array.isArray(candidate.allowedTools)
  const allowPatterns = hasAllowlist
    ? candidate.allowedTools!.map((p) => p.trim()).filter(Boolean)
    : []

  const filtered = events
    .filter((ev) => {
      if (ev.kind !== 'tool' || !ev.tool) return false
      if (tokenFilter && ev.tokenId !== tokenFilter) return false
      return true
    })
    .map((ev, index) => ({
      ev,
      tsMs: Date.parse(ev.ts),
      index,
    }))
    .sort((a, b) => {
      const aValid = Number.isFinite(a.tsMs)
      const bValid = Number.isFinite(b.tsMs)
      if (aValid && bValid && a.tsMs !== b.tsMs) return a.tsMs - b.tsMs
      return a.index - b.index
    })

  const byReason = emptyReasonCounts()
  const rateHistoryBySubject = new Map<string, number[]>()
  const loopHistoryByKey = new Map<string, number[]>()
  const consecutiveErrorsBySubject = new Map<string, number>()

  const toolStats = new Map<
    string,
    { total: number; blocked: number; reasons: Map<PolicySimulationReason, number> }
  >()
  const tokenStats = new Map<string, { total: number; blocked: number }>()
  const sampleBlockedCalls: PolicySimulationBlockedSample[] = []

  let wouldAllow = 0
  let wouldBlock = 0
  let wouldWarn = 0

  for (const { ev, tsMs } of filtered) {
    const tool = ev.tool!
    const subject = subjectForEvent(ev)
    const nowMs = Number.isFinite(tsMs) ? tsMs : 0

    let tStat = toolStats.get(tool)
    if (!tStat) {
      tStat = { total: 0, blocked: 0, reasons: new Map() }
      toolStats.set(tool, tStat)
    }
    tStat.total += 1

    const sStat = tokenStats.get(subject) ?? { total: 0, blocked: 0 }
    sStat.total += 1
    tokenStats.set(subject, sStat)

    let blockReason: PolicySimulationReason | null = null
    let detail = ''

    // 1. Explicit deny list always takes precedence.
    if (deniedPatterns.some((pat) => matchesToolGlob(tool, pat))) {
      blockReason = 'denied_tool'
      detail = `Tool "${tool}" matched a deniedTools rule.`
    }

    // 2. Allowlist check (empty array denies everything).
    if (!blockReason && hasAllowlist) {
      const allowed = allowPatterns.some((pat) => matchesToolGlob(tool, pat))
      if (!allowed) {
        blockReason = 'not_in_allowlist'
        detail = `Tool "${tool}" is outside allowedTools.`
      }
    }

    // 3. Read-only mode check.
    if (!blockReason && candidate.readOnlyOnly === true) {
      if (!isLikelyReadOnlyTool(tool, options.readOnlyTools)) {
        blockReason = 'read_only_violation'
        detail = `Tool "${tool}" is classified as non-read-only.`
      }
    }

    // 4. Sliding window rate limit per token/agent.
    if (candidate.maxCallsPerTokenWindow && candidate.maxCallsPerTokenWindow.maxCalls > 0) {
      const winMs = Math.max(1000, candidate.maxCallsPerTokenWindow.windowMs)
      const list = pruneTimestamps(rateHistoryBySubject.get(subject) ?? [], nowMs - winMs)
      list.push(nowMs)
      rateHistoryBySubject.set(subject, list)
      if (!blockReason && list.length > candidate.maxCallsPerTokenWindow.maxCalls) {
        blockReason = 'rate_limit_exceeded'
        detail = `Caller reached ${list.length}/${candidate.maxCallsPerTokenWindow.maxCalls} calls in ${Math.round(winMs / 1000)}s.`
      }
    }

    // 5. Loop-guard identical call & consecutive error checks.
    if (candidate.loopGuard) {
      const lg = candidate.loopGuard
      const winMs = Math.max(1000, lg.windowMs)
      const loopKey = `${subject}\u0000${tool}\u0000${argDigest(ev.args)}`
      const calls = pruneTimestamps(loopHistoryByKey.get(loopKey) ?? [], nowMs - winMs)
      calls.push(nowMs)
      loopHistoryByKey.set(loopKey, calls)

      if (!blockReason && lg.maxIdenticalCallsInWindow > 0 && calls.length > lg.maxIdenticalCallsInWindow) {
        blockReason = 'identical_call_loop'
        detail = `Repeated identical call ${calls.length}/${lg.maxIdenticalCallsInWindow} in ${Math.round(winMs / 1000)}s.`
      }

      const prevErrs = consecutiveErrorsBySubject.get(subject) ?? 0
      if (!blockReason && lg.maxConsecutiveErrors > 0 && prevErrs >= lg.maxConsecutiveErrors) {
        blockReason = 'consecutive_error_loop'
        detail = `Caller had ${prevErrs} consecutive errors before this call.`
      }

      if (ev.status === 'error') {
        consecutiveErrorsBySubject.set(subject, prevErrs + 1)
      } else {
        consecutiveErrorsBySubject.set(subject, 0)
      }
    }

    if (blockReason) {
      wouldBlock += 1
      byReason[blockReason] += 1
      tStat.blocked += 1
      tStat.reasons.set(blockReason, (tStat.reasons.get(blockReason) ?? 0) + 1)
      sStat.blocked += 1
      if (sampleBlockedCalls.length < maxSamples) {
        sampleBlockedCalls.push({
          ts: ev.ts,
          subject,
          tool,
          reason: blockReason,
          detail,
        })
      }
      continue
    }

    // 6. Output size cap is tracked as a warning without double-counting as blocked.
    if (
      typeof candidate.maxOutputChars === 'number' &&
      candidate.maxOutputChars > 0 &&
      typeof ev.outputChars === 'number' &&
      ev.outputChars > candidate.maxOutputChars
    ) {
      wouldWarn += 1
      byReason.output_size_exceeded += 1
    } else {
      wouldAllow += 1
    }
  }

  const evaluatedCalls = filtered.length
  const blockRate = evaluatedCalls > 0 ? round4(wouldBlock / evaluatedCalls) : 0

  const topBlockedTools = [...toolStats.entries()]
    .filter(([, s]) => s.blocked > 0)
    .map(([tool, s]) => {
      let primaryReason: PolicySimulationReason = 'denied_tool'
      let bestCount = -1
      for (const reason of ALL_REASONS) {
        const c = s.reasons.get(reason) ?? 0
        if (c > bestCount) {
          bestCount = c
          primaryReason = reason
        }
      }
      return {
        tool,
        blockedCount: s.blocked,
        totalCount: s.total,
        blockRate: round4(s.blocked / s.total),
        primaryReason,
      }
    })
    .sort((a, b) => b.blockedCount - a.blockedCount || a.tool.localeCompare(b.tool))
    .slice(0, 10)

  const topAffectedTokens = [...tokenStats.entries()]
    .filter(([, s]) => s.blocked > 0)
    .map(([subject, s]) => ({
      subject,
      blockedCount: s.blocked,
      totalCount: s.total,
      blockRate: round4(s.blocked / s.total),
    }))
    .sort((a, b) => b.blockedCount - a.blockedCount || a.subject.localeCompare(b.subject))
    .slice(0, 10)

  const uniqueToolsAffected = [...toolStats.values()].filter((s) => s.blocked > 0).length
  const uniqueTokensAffected = [...tokenStats.values()].filter((s) => s.blocked > 0).length

  let readinessVerdict: PolicySimulationReport['readinessVerdict'] = 'safe_to_enforce'
  let recommendation = 'Zero historical calls would be blocked by this policy.'
  if (wouldBlock > 0 && blockRate <= 0.15) {
    readinessVerdict = 'review_impacts'
    recommendation = `${wouldBlock} of ${evaluatedCalls} historical call(s) (${(blockRate * 100).toFixed(1)}%) would be blocked. Review topBlockedTools before enforcing.`
  } else if (blockRate > 0.15) {
    readinessVerdict = 'high_disruption'
    recommendation = `High disruption: ${(blockRate * 100).toFixed(1)}% of historical calls would be blocked. Keep in shadow mode or relax rules first.`
  }

  return {
    format: 'mcp-aio-policy-simulation-v1',
    generatedAt,
    readinessVerdict,
    recommendation,
    totals: {
      evaluatedCalls,
      wouldAllow,
      wouldBlock,
      wouldWarn,
      blockRate,
      uniqueTokensAffected,
      uniqueToolsAffected,
    },
    byReason,
    topBlockedTools,
    topAffectedTokens,
    sampleBlockedCalls,
  }
}
