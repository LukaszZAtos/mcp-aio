/**
 * R379: bounded pull-request live upstream check helpers.
 *
 * The nightly workflow still runs the full public DeepWiki probe. Pull
 * requests only try one public upstream once, with a hard timeout and a cached
 * successful probe. A network miss or timeout skips with a clear reason; only
 * a contract break (wrong tool shape or wrong error shape) fails the step.
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'

import { withUpstream, type ProbeOptions } from './client.js'
import type { UpstreamRecord } from './store.js'

export const LIVE_UPSTREAM_PR_TIMEOUT_MS = 5_000
export const LIVE_UPSTREAM_PR_CACHE_TTL_MS = 12 * 60 * 60 * 1000

export interface CachedLiveProbe {
  version: 1
  url: string
  checkedAt: string
  toolCount: number
  toolNames: string[]
}

export interface LiveToolShape {
  resolvedName?: unknown
  name?: unknown
  description?: unknown
  inputSchema?: unknown
  payload?: unknown
}

export interface LiveToolsResult {
  status?: unknown
  reason?: unknown
  toolCount?: unknown
  tools?: unknown
}

export type LivePrAttemptResult =
  | { kind: 'ready'; tools: LiveToolShape[]; toolCount: number }
  | { kind: 'network_miss'; reason: string }
  | { kind: 'contract_break'; reason: string }

export interface LivePrCheckResult {
  exitCode: 0 | 1
  skipped: boolean
  outcome: 'cached' | 'network_miss' | 'contract_break' | 'pass'
  message: string
}

export function isNetworkMissReason(reason: string): boolean {
  return (
    reason === 'timeout' ||
    reason === 'probe_failed' ||
    reason === 'tls_failed' ||
    reason === 'call_failed' ||
    reason === 'call_timeout' ||
    reason.startsWith('blocked_target:dns')
  )
}

/** Returns a contract-break reason, or null when the tools/list shape is valid. */
export function validateLiveToolsContract(result: LiveToolsResult | null | undefined): string | null {
  if (!result || typeof result !== 'object') return 'wrong tool shape: missing probe result'
  if (result.status !== 'ready') return `probe did not become ready (${String(result.reason ?? result.status)})`
  if (!Array.isArray(result.tools)) return 'wrong tool shape: tools is not an array'
  if (result.tools.length === 0) return 'wrong tool shape: tools/list returned no tools'
  if (result.toolCount !== result.tools.length) {
    return `wrong tool shape: toolCount ${String(result.toolCount)} does not match ${result.tools.length} tools`
  }
  const names = new Set<string>()
  for (const raw of result.tools) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return 'wrong tool shape: tool is not an object'
    const outer = raw as LiveToolShape
    let tool: LiveToolShape = outer
    if (typeof outer.payload === 'string') {
      try {
        const parsed = JSON.parse(outer.payload) as unknown
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
          return 'wrong tool shape: tool payload is not an object'
        }
        tool = { ...(parsed as LiveToolShape), resolvedName: outer.resolvedName ?? (parsed as LiveToolShape).name }
      } catch {
        return 'wrong tool shape: tool payload is not valid JSON'
      }
    }
    const name = typeof tool.resolvedName === 'string' ? tool.resolvedName : tool.name
    if (typeof name !== 'string' || !name.trim()) return 'wrong tool shape: missing tool name'
    if (names.has(name)) return `wrong tool shape: duplicate tool name ${name}`
    names.add(name)
    if (tool.description !== undefined && typeof tool.description !== 'string') {
      return `wrong tool shape: ${name} has a non-string description`
    }
    if (!tool.inputSchema || typeof tool.inputSchema !== 'object' || Array.isArray(tool.inputSchema)) {
      return `wrong tool shape: ${name} has no object inputSchema`
    }
  }
  return null
}

/** Returns a contract-break reason when an MCP tool error result is malformed. */
export function validateToolErrorResult(result: unknown): string | null {
  if (!result || typeof result !== 'object' || Array.isArray(result)) return 'wrong error: missing tool result object'
  const record = result as { isError?: unknown; content?: unknown }
  if (record.isError !== true) return 'wrong error: unknown tool returned a non-error result'
  if (!Array.isArray(record.content) || record.content.length === 0) return 'wrong error: error result has no content'
  const hasText = record.content.some((item) => {
    if (!item || typeof item !== 'object') return false
    const entry = item as { type?: unknown; text?: unknown }
    return entry.type === 'text' && typeof entry.text === 'string' && entry.text.trim().length > 0
  })
  if (!hasText) return 'wrong error: error result has no text message'
  return null
}

/** Returns a contract-break reason when a JSON-RPC error does not have the expected shape. */
export function validateErrorShape(error: unknown, message?: unknown): string | null {
  if (!error || typeof error !== 'object' || Array.isArray(error)) return 'wrong error: missing error object'
  const record = error as { code?: unknown; message?: unknown }
  if (typeof record.code !== 'number' || !Number.isInteger(record.code)) {
    return 'wrong error: code must be an integer'
  }
  const text = typeof record.message === 'string' ? record.message : message
  if (typeof text !== 'string' || !text.trim()) return 'wrong error: message must be a non-empty string'
  return null
}

/**
 * Send an unknown tools/call in the established upstream session. A valid
 * contract is a JSON-RPC error with an integer code and a non-empty message.
 * A successful result is a contract break; a transport failure is a network miss.
 */
export async function probeUnknownToolError(
  record: UpstreamRecord,
  options: ProbeOptions,
  timeoutMs: number,
): Promise<{ kind: 'ok' } | { kind: 'network_miss'; reason: string } | { kind: 'contract_break'; reason: string }> {
  const result = await withUpstream(record, options, 'call', timeoutMs, async (client) => {
    try {
      const response = await client.callTool({ name: 'mcp_aio_live_contract_probe_missing_tool', arguments: {} })
      // Some public servers return an MCP tool error result with isError: true
      // (DeepWiki does); that is valid only when it carries a text message.
      const resultBreak = validateToolErrorResult(response)
      if (resultBreak) return { kind: 'contract_break', reason: resultBreak } as const
      return { kind: 'ok' } as const
    } catch (error) {
      const recordError = error as { code?: unknown; message?: unknown; name?: unknown }
      const looksLikeMcpError = typeof recordError.code === 'number' || /McpError/i.test(String(recordError.name ?? ''))
      if (!looksLikeMcpError) {
        return { kind: 'network_miss', reason: 'unknown tool call failed without an upstream JSON-RPC response' } as const
      }
      const broken = validateErrorShape(recordError)
      if (broken) return { kind: 'contract_break', reason: broken } as const
      return { kind: 'ok' } as const
    }
  })
  if (result && typeof result === 'object' && 'status' in result) {
    const failure = result as { status: string; reason: string }
    return isNetworkMissReason(failure.reason)
      ? { kind: 'network_miss', reason: failure.reason }
      : { kind: 'contract_break', reason: `wrong error: call failed (${failure.reason})` }
  }
  return result as { kind: 'ok' } | { kind: 'network_miss'; reason: string } | { kind: 'contract_break'; reason: string }
}

export async function readLiveProbeCache(filePath: string): Promise<CachedLiveProbe | null> {
  try {
    const parsed = JSON.parse(await readFile(filePath, 'utf8')) as Partial<CachedLiveProbe>
    if (
      parsed.version !== 1 ||
      typeof parsed.url !== 'string' ||
      typeof parsed.checkedAt !== 'string' ||
      !Number.isFinite(Date.parse(parsed.checkedAt)) ||
      !Array.isArray(parsed.toolNames) ||
      typeof parsed.toolCount !== 'number'
    ) {
      return null
    }
    return parsed as CachedLiveProbe
  } catch {
    return null
  }
}

export async function writeLiveProbeCache(filePath: string, entry: CachedLiveProbe): Promise<void> {
  await mkdir(dirname(filePath), { recursive: true })
  await writeFile(filePath, `${JSON.stringify(entry, null, 2)}\n`, 'utf8')
}

/**
 * PR mode: use a fresh cached probe when present, otherwise run one attempt
 * with a hard timeout. Network misses and timeouts return exit 0 with SKIP;
 * only contract breaks return exit 1.
 */
export async function runLiveUpstreamPrCheck(input: {
  url: string
  cacheFile: string
  timeoutMs?: number
  cacheTtlMs?: number
  now?: () => number
  attempt: () => Promise<LivePrAttemptResult>
  log?: (line: string) => void
}): Promise<LivePrCheckResult> {
  const log = input.log ?? ((line: string) => console.log(line))
  const now = input.now ?? (() => Date.now())
  const timeoutMs = input.timeoutMs ?? LIVE_UPSTREAM_PR_TIMEOUT_MS
  const ttlMs = input.cacheTtlMs ?? LIVE_UPSTREAM_PR_CACHE_TTL_MS
  const cached = await readLiveProbeCache(input.cacheFile)
  if (cached && cached.url === input.url) {
    const age = now() - Date.parse(cached.checkedAt)
    if (age >= 0 && age < ttlMs) {
      const message = `SKIP R379 PR live upstream ${input.url}: cached probe is fresh (${cached.toolCount} tools, age ${Math.round(age / 1000)}s)`
      log(message)
      return { exitCode: 0, skipped: true, outcome: 'cached', message }
    }
  }

  let timer: ReturnType<typeof setTimeout> | undefined
  const hardTimeout = new Promise<LivePrAttemptResult>((resolve) => {
    timer = setTimeout(() => resolve({ kind: 'network_miss', reason: 'timeout' }), timeoutMs + 1_000)
  })
  let result: LivePrAttemptResult
  try {
    result = await Promise.race([input.attempt(), hardTimeout])
  } finally {
    if (timer) clearTimeout(timer)
  }

  if (result.kind === 'network_miss') {
    const suffix = cached ? `; last cached probe has ${cached.toolCount} tools from ${cached.checkedAt}` : '; no cached probe'
    const message = `SKIP R379 PR live upstream ${input.url}: network unavailable (${result.reason})${suffix}`
    log(message)
    return { exitCode: 0, skipped: true, outcome: 'network_miss', message }
  }
  if (result.kind === 'contract_break') {
    const message = `FAIL R379 PR live upstream ${input.url}: contract break (${result.reason})`
    log(message)
    return { exitCode: 1, skipped: false, outcome: 'contract_break', message }
  }

  const toolNames = result.tools
    .map((tool) => {
      if (typeof tool.payload === 'string') {
        try {
          const parsed = JSON.parse(tool.payload) as LiveToolShape
          return parsed.name ?? tool.resolvedName ?? tool.name
        } catch {
          return tool.resolvedName ?? tool.name
        }
      }
      return tool.resolvedName ?? tool.name
    })
    .filter((name): name is string => typeof name === 'string')
  await writeLiveProbeCache(input.cacheFile, {
    version: 1,
    url: input.url,
    checkedAt: new Date(now()).toISOString(),
    toolCount: result.toolCount,
    toolNames,
  })
  const message = `PASS R379 PR live upstream ${input.url}: contract ok (${result.toolCount} tools, cached)`
  log(message)
  return { exitCode: 0, skipped: false, outcome: 'pass', message }
}
