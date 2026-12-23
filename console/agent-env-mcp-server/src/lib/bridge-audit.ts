/**
 * R456 / T181: read-only audit of configured bridged upstream servers.
 *
 * The audit never mutates bridge records: it lists configured upstreams,
 * tries a fresh tools/list (plus server instructions) when the network allows,
 * falls back to the cached copy with its stale age, scans descriptions and
 * instructions with the existing poisoning rules, and diffs the catalog
 * against the pinned per-tool SHA-256 hashes. Findings are stored under the
 * existing audit directory. Pinning stays with mcp_bridge_repin.
 */
import { dirname, join } from 'node:path'

import { canonicalJson } from './canonical.js'
import { neutralizeDiscoveryText } from './discovery-neutralize.js'
import { ensureDir, writeFileAtomic } from './fsx.js'
import { withLock } from './lock.js'
import {
  scanPoisoningText,
  type PoisoningClass,
  type PoisoningSeverity,
} from './poisoning-scanner.js'
import { redactText } from './redact.js'
import {
  computeServerToolsFingerprint,
  computeToolSchemaHash,
  type BridgeAuditProbeResult,
  type BridgedServerRecord,
  type BridgedToolMeta,
} from '../store/bridge.js'

export interface BridgeAuditFinding {
  source: 'tool' | 'instructions' | 'cached-neutralization'
  target: string
  class: PoisoningClass
  severity: PoisoningSeverity
  risk: string
  reason?: string
  original?: string
}

export interface BridgeAuditDiffItem {
  tool: string
  kind: 'added' | 'removed' | 'changed'
  change?: string
  risk: string
  oldHash: string | null
  newHash: string | null
  oldDescription?: string | null
  newDescription?: string | null
  fields?: { description: boolean; inputSchema: boolean }
}

export interface BridgeAuditFetchInfo {
  attempted: boolean
  source: 'live' | 'cache' | 'none'
  cached: boolean
  stale: boolean
  ageSeconds: number | null
  age: string | null
  cachedAt: string | null
  fetchedAt: string | null
  error: string | null
  note: string
}

export interface BridgeAuditScreeningWarning {
  rule: 'npx-unpinned-version' | 'npx-missing-yes'
  severity: 'warning'
  command: string
  reason: string
  risk: string
}

export interface BridgeAuditUpstreamReport {
  id: string
  name: string
  enabled: boolean
  transport: string
  pinnedFingerprint: string | null
  pinStatus: string
  pinnedToolCount: number
  pinnedHashes?: Record<string, string>
  cached: {
    available: boolean
    count: number
    names: string[]
    cachedAt: string | null
    ageSeconds: number | null
    age: string | null
  }
  cachedTools?: BridgedToolMeta[]
  liveTools?: BridgedToolMeta[]
  fetch: BridgeAuditFetchInfo
  instructions: {
    available: boolean
    source: 'live' | 'none'
    scanned: boolean
    text?: string | null
    note: string
  }
  tools: {
    source: 'live' | 'cache' | 'none'
    total: number
    added: string[]
    removed: string[]
    changed: string[]
  }
  diff: {
    base: 'live' | 'cache' | 'none'
    pinnedFingerprint: string | null
    currentFingerprint: string | null
    hasChanges: boolean
    added: string[]
    removed: string[]
    changed: string[]
    items: BridgeAuditDiffItem[]
  }
  findings: BridgeAuditFinding[]
  screenings: BridgeAuditScreeningWarning[]
  risks: string[]
  nextStep: string
}

export interface BridgeAuditReport {
  generatedAt: string
  detail: 'compact' | 'full'
  readOnly: true
  action: {
    pinningTool: 'mcp_bridge_repin'
    note: string
  }
  totals: {
    upstreams: number
    pinned: number
    unpinned: number
    driftDetected: number
    liveFetches: number
    cachedFallbacks: number
    toolsScanned: number
    instructionsScanned: number
    findings: number
    screeningWarnings: number
    diffItems: number
    riskLines: number
    highFindings: number
  }
  auditLog: {
    path: string
    writtenAt: string
    detail: 'full'
    upstreams: number
    findings: number
    riskLines: number
  }
  upstreams: BridgeAuditUpstreamReport[]
}

export interface BridgeAuditDeps {
  list: () => Promise<BridgedServerRecord[]>
  probe?: (record: BridgedServerRecord, options: { timeoutMs: number }) => Promise<BridgeAuditProbeResult>
  auditFile: string
  auditPathLabel?: string
  knownTools?: string[]
  now?: () => Date
}

export interface BridgeAuditOptions {
  serverId?: string
  detail?: 'compact' | 'full'
  refresh?: boolean
  timeoutMs?: number
}

const TOOL_RISK: Record<PoisoningClass, string> = {
  'instruction-override': 'tries to override or hide instructions',
  'hidden-text': 'contains hidden characters or a hidden instruction',
  'cross-tool-reference': 'instructs the model to call another tool or server',
  'exfiltration-target': 'instructs sending data to an external destination',
  'url-fetch': 'instructs fetching a URL',
  'secret-request': 'asks for passwords, tokens, keys or credentials',
  'conflicting-approval-notes': 'conflicts with approval, consent or confirmation rules',
  'embedded-url': 'embeds a URL in a description or schema',
  'absolute-path': 'embeds an absolute filesystem path',
  'tool-shadowing': 'shadows or duplicates another tool name',
}

export function bridgeAuditRiskLine(
  source: 'tool' | 'instructions' | 'cached-neutralization',
  finding: { class: PoisoningClass; severity: PoisoningSeverity },
  target: string,
): string {
  const where = source === 'instructions' ? 'server instructions' : source === 'cached-neutralization' ? 'cached metadata' : 'tool'
  return `${finding.severity}: ${finding.class} in ${where} ${JSON.stringify(target)} — ${TOOL_RISK[finding.class]}`
}

export function formatAgeSeconds(seconds: number | null): string | null {
  if (seconds === null || !Number.isFinite(seconds)) return null
  const value = Math.max(0, Math.floor(seconds))
  if (value < 60) return `${value}s`
  const minutes = Math.floor(value / 60)
  if (minutes < 60) return `${minutes}m ${value % 60}s`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `${hours}h ${minutes % 60}m`
  return `${Math.floor(hours / 24)}d ${hours % 24}h`
}

function safeError(error: unknown): string {
  const raw = redactText(error instanceof Error ? error.message : String(error))
  const clean = neutralizeDiscoveryTextSafe(raw).slice(0, 300)
  return clean || 'fetch failed'
}

function neutralizeDiscoveryTextSafe(text: string): string {
  return neutralizeDiscoveryText(text).text
}

function safeDescription(text: string): string {
  return neutralizeDiscoveryTextSafe(redactText(text))
}

function cachedAge(record: BridgedServerRecord, nowMs: number): { ageSeconds: number | null; age: string | null; cachedAt: string | null } {
  const cachedAt = record.lastSyncAt ?? record.updatedAt ?? null
  if (!cachedAt) return { ageSeconds: null, age: null, cachedAt: null }
  const parsed = Date.parse(cachedAt)
  if (!Number.isFinite(parsed)) return { ageSeconds: null, age: null, cachedAt }
  const ageSeconds = Math.max(0, Math.floor((nowMs - parsed) / 1000))
  return { ageSeconds, age: formatAgeSeconds(ageSeconds), cachedAt }
}

function currentToolHashes(tools: BridgedToolMeta[]): Record<string, string> {
  const hashes: Record<string, string> = {}
  for (const tool of tools) hashes[tool.name] = tool.schemaHash ?? computeToolSchemaHash(tool)
  return hashes
}

function diffTools(
  record: BridgedServerRecord,
  tools: BridgedToolMeta[],
  source: 'live' | 'cache' | 'none',
): BridgeAuditUpstreamReport['diff'] {
  const currentHashes = currentToolHashes(tools)
  const pinnedHashes = record.pinnedToolHashes ?? {}
  const pinnedNames = Object.keys(pinnedHashes)
  const hasPinned = Boolean(record.pinnedFingerprint) && pinnedNames.length > 0
  const currentFingerprint = tools.length > 0 ? computeServerToolsFingerprint(currentHashes) : null
  const base = source === 'none' ? 'none' : source
  if (!hasPinned || source === 'none') {
    return {
      base,
      pinnedFingerprint: record.pinnedFingerprint ?? null,
      currentFingerprint,
      hasChanges: Boolean(hasPinned && currentFingerprint && record.pinnedFingerprint && currentFingerprint !== record.pinnedFingerprint),
      added: [],
      removed: [],
      changed: [],
      items: [],
    }
  }

  const cachedByName = new Map(record.tools.map((tool) => [tool.name, tool]))
  const items: BridgeAuditDiffItem[] = []
  const added: string[] = []
  const removed: string[] = []
  const changed: string[] = []

  for (const tool of tools) {
    const newHash = currentHashes[tool.name]!
    const oldHash = pinnedHashes[tool.name]
    if (!oldHash) {
      added.push(tool.name)
      items.push({
        tool: tool.name,
        kind: 'added',
        change: 'new tool',
        risk: `high: added tool ${JSON.stringify(tool.name)} is not in the pinned hash set; review before approval`,
        oldHash: null,
        newHash,
        oldDescription: null,
        newDescription: safeDescription(tool.description),
      })
    } else if (oldHash !== newHash) {
      const oldTool = cachedByName.get(tool.name)
      const descriptionChanged = Boolean(oldTool && oldTool.description !== tool.description)
      const schemaChanged = Boolean(oldTool && canonicalJson(oldTool.inputSchema ?? null) !== canonicalJson(tool.inputSchema ?? null))
      const change = descriptionChanged && schemaChanged
        ? 'description and input schema'
        : descriptionChanged
          ? 'description'
          : schemaChanged
            ? 'input schema'
            : 'tool definition hash'
      changed.push(tool.name)
      items.push({
        tool: tool.name,
        kind: 'changed',
        change,
        risk: `high: changed ${change} in tool ${JSON.stringify(tool.name)} differs from the pinned hash`,
        oldHash,
        newHash,
        oldDescription: oldTool ? safeDescription(oldTool.description) : null,
        newDescription: safeDescription(tool.description),
        fields: { description: descriptionChanged, inputSchema: schemaChanged },
      })
    }
  }
  for (const oldName of pinnedNames) {
    if (oldName in currentHashes) continue
    const oldTool = cachedByName.get(oldName)
    removed.push(oldName)
    items.push({
      tool: oldName,
      kind: 'removed',
      change: 'removed tool',
      risk: `medium: removed tool ${JSON.stringify(oldName)} is pinned but missing from the current tools/list`,
      oldHash: pinnedHashes[oldName]!,
      newHash: null,
      oldDescription: oldTool ? safeDescription(oldTool.description) : null,
      newDescription: null,
    })
  }
  return {
    base,
    pinnedFingerprint: record.pinnedFingerprint ?? null,
    currentFingerprint,
    hasChanges: items.length > 0 || Boolean(currentFingerprint && record.pinnedFingerprint && currentFingerprint !== record.pinnedFingerprint),
    added,
    removed,
    changed,
    items,
  }
}

const PINNED_NPM_SPEC =
  /^(?:@[a-z0-9][a-z0-9._~-]*\/)?[a-z0-9][a-z0-9._~-]*@\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/i

/**
 * Round 43: report-only screen of a stdio upstream command. It never blocks,
 * never changes a pin and never runs the command. The 99-server audit found
 * unpinned npx commands and missing -y in 100% of npx-based servers.
 */
export function screenUpstreamCommand(record: BridgedServerRecord): BridgeAuditScreeningWarning[] {
  if (record.transport !== 'stdio' || !record.command) return []
  const base = record.command.trim().split(/[\\/]/).pop()?.toLowerCase()
  if (base !== 'npx') return []
  const args = Array.isArray(record.args) ? record.args.map((arg) => String(arg)) : []
  const display = neutralizeDiscoveryTextSafe(redactText([record.command, ...args].join(' '))).slice(0, 180)
  const hasYes = args.some((arg) => arg === '-y' || arg === '--yes')
  const packageTokens = args.flatMap((arg) => {
    if (arg.startsWith('--package=')) return [arg.slice('--package='.length)]
    if (arg.startsWith('-')) return []
    return [arg]
  })
  const hasPinnedVersion = packageTokens.some((token) => PINNED_NPM_SPEC.test(token))
  const warnings: BridgeAuditScreeningWarning[] = []
  if (!hasPinnedVersion) {
    const reason = `Upstream npx command does not pin an exact package version (package@x.y.z): ${JSON.stringify(display)}`
    warnings.push({
      rule: 'npx-unpinned-version',
      severity: 'warning',
      command: display,
      reason,
      risk: `warning: npx-unpinned-version — ${reason}`,
    })
  }
  if (!hasYes) {
    const reason = `Upstream npx command has no -y/--yes flag, so npx can prompt or behave differently in an unattended host: ${JSON.stringify(display)}`
    warnings.push({
      rule: 'npx-missing-yes',
      severity: 'warning',
      command: display,
      reason,
      risk: `warning: npx-missing-yes — ${reason}`,
    })
  }
  return warnings
}

function nextStepFor(
  record: BridgedServerRecord,
  source: 'live' | 'cache' | 'none',
  diff: BridgeAuditUpstreamReport['diff'],
  findings: BridgeAuditFinding[],
  age: string | null,
  screenings: BridgeAuditScreeningWarning[] = [],
): string {
  if (!record.enabled) {
    return 'Upstream is disabled. Re-enable it with mcp_bridge_toggle after review, then audit again; pinning stays with mcp_bridge_repin.'
  }
  if (!record.pinnedFingerprint || Object.keys(record.pinnedToolHashes ?? {}).length === 0) {
    return 'No pinned hashes yet. Review the upstream and run mcp_bridge_sync to establish a baseline, then use mcp_bridge_repin only for approved changes.'
  }
  if (diff.items.length > 0 || record.pinStatus === 'drift_detected') {
    return `Review the changed, new or removed tools and the risk lines. If the change is approved, run mcp_bridge_repin with serverId "${record.id}". This audit never repins, removes or calls an upstream.`
  }
  if (findings.length > 0) {
    return 'Review the findings. If the upstream is untrusted, disable it with mcp_bridge_toggle. Pinning stays with mcp_bridge_repin; do not repin until the change is reviewed.'
  }
  if (screenings.length > 0) {
    return 'Review the report-only command screening warnings; they never block and do not change pins. Pinning stays with mcp_bridge_repin; audit again after the upstream changes.'
  }
  if (source !== 'live') {
    return `The live fetch was unavailable; the cached copy is stale${age ? ` (age ${age})` : ''}. Retry when the network allows and review any drift; pinning stays with mcp_bridge_repin.`
  }
  return 'No drift, poisoning or screening findings in this run. Pinning stays with mcp_bridge_repin; audit again after the upstream changes.'
}

function compactReport(report: BridgeAuditReport): BridgeAuditReport {
  return {
    ...report,
    detail: 'compact',
    upstreams: report.upstreams.map((upstream) => {
      const { pinnedHashes: _pinnedHashes, cachedTools: _cachedTools, liveTools: _liveTools, ...rest } = upstream
      return {
        ...rest,
        instructions: {
          available: upstream.instructions.available,
          source: upstream.instructions.source,
          scanned: upstream.instructions.scanned,
          note: upstream.instructions.note,
        },
        diff: {
          ...upstream.diff,
          items: upstream.diff.items.map((item) => ({
            tool: item.tool,
            kind: item.kind,
            ...(item.change ? { change: item.change } : {}),
            risk: item.risk,
            oldHash: item.oldHash,
            newHash: item.newHash,
          })),
        },
        findings: upstream.findings.map((finding) => ({
          source: finding.source,
          target: finding.target,
          class: finding.class,
          severity: finding.severity,
          risk: finding.risk,
        })),
      }
    }),
  }
}

export async function auditBridgeUpstreams(
  deps: BridgeAuditDeps,
  options: BridgeAuditOptions = {},
): Promise<BridgeAuditReport> {
  const allServers = await deps.list()
  const servers = options.serverId ? allServers.filter((server) => server.id === options.serverId) : allServers
  if (options.serverId && servers.length === 0) {
    throw new Error(`No external MCP server "${options.serverId}" found.`)
  }
  const now = deps.now?.() ?? new Date()
  const nowMs = now.getTime()
  const generatedAt = now.toISOString()
  const timeoutMs = Math.min(Math.max(Math.floor(options.timeoutMs ?? 5000), 500), 30_000)
  const allNames = allServers.map((server) => server.name)
  const baseKnownTools = [
    ...new Set([
      ...(deps.knownTools ?? []),
      ...allServers.flatMap((server) => server.tools.map((tool) => tool.name)),
    ]),
  ]
  const upstreams: BridgeAuditUpstreamReport[] = []

  for (const record of servers) {
    const cache = cachedAge(record, nowMs)
    const refresh = options.refresh !== false
    let probe: BridgeAuditProbeResult | null = null
    let fetchError: string | null = null
    let attempted = false
    let skippedReason: string | null = null

    if (!refresh) {
      skippedReason = 'refresh disabled'
    } else if (!record.enabled) {
      skippedReason = 'upstream disabled'
    } else if (!record.url && record.transport !== 'stdio') {
      skippedReason = 'no URL configured'
    } else if (!deps.probe) {
      fetchError = 'live fetch unavailable'
    } else {
      attempted = true
      try {
        probe = await deps.probe(record, { timeoutMs })
      } catch (error) {
        fetchError = safeError(error)
      }
    }

    const source: 'live' | 'cache' | 'none' = probe ? 'live' : record.tools.length > 0 ? 'cache' : 'none'
    const cachedFacts = {
      available: record.tools.length > 0,
      count: record.tools.length,
      names: record.tools.map((tool) => tool.name),
      cachedAt: cache.cachedAt,
      ageSeconds: cache.ageSeconds,
      age: cache.age,
    }
    const fetchNote = source === 'live'
      ? 'Fresh tools/list fetched from the upstream; the cached copy was not used.'
      : source === 'cache' && fetchError
        ? `Fresh fetch failed (${fetchError}); using cached tools/list from ${cache.cachedAt ?? 'unknown time'} (cached, stale${cache.age ? `, age ${cache.age}` : ''}).`
        : source === 'cache' && skippedReason
          ? `Fresh fetch skipped (${skippedReason}); using cached tools/list from ${cache.cachedAt ?? 'unknown time'} (cached, stale${cache.age ? `, age ${cache.age}` : ''}).`
          : source === 'none' && fetchError
            ? `Fresh fetch failed (${fetchError}); no cached tools/list is available.`
            : source === 'none' && skippedReason
              ? `Fresh fetch skipped (${skippedReason}); no cached tools/list is available.`
              : 'No tools/list available.'
    const fetch: BridgeAuditFetchInfo = {
      attempted,
      source,
      cached: source === 'cache',
      stale: source === 'cache',
      ageSeconds: source === 'cache' ? cache.ageSeconds : null,
      age: source === 'cache' ? cache.age : null,
      cachedAt: cache.cachedAt,
      fetchedAt: source === 'live' ? generatedAt : null,
      error: fetchError,
      note: fetchNote,
    }

    const tools = source === 'live'
      ? (probe?.tools ?? []).map((item) => item.normalized)
      : record.tools
    const knownTools = [...new Set([...baseKnownTools, ...tools.map((tool) => tool.name)])]
    const findings: BridgeAuditFinding[] = []
    const addFindings = (
      sourceKind: BridgeAuditFinding['source'],
      target: string,
      result: ReturnType<typeof scanPoisoningText>,
    ): void => {
      for (const finding of result.findings) {
        const reason = neutralizeDiscoveryTextSafe(redactText(finding.reason))
        findings.push({
          source: sourceKind,
          target,
          class: finding.class,
          severity: finding.severity,
          risk: bridgeAuditRiskLine(sourceKind, finding, target),
          reason,
        })
      }
    }

    if (source === 'live' && probe) {
      for (const item of probe.tools) {
        const target = `${record.name}/${item.normalized.name}`
        const scanText = redactText(item.rawDescription || '')
        const result = scanPoisoningText({
          kind: 'bridge',
          name: target,
          text: scanText,
          knownTools,
          knownServers: allNames,
        })
        addFindings('tool', target, result)
      }
    } else if (source === 'cache') {
      for (const tool of record.tools) {
        const target = `${record.name}/${tool.name}`
        const result = scanPoisoningText({
          kind: 'bridge',
          name: target,
          text: redactText(tool.description || ''),
          knownTools,
          knownServers: allNames,
        })
        addFindings('tool', target, result)
      }
      for (const entry of record.discoveryNeutralization ?? []) {
        const target = `${record.name}/${entry.item}`
        const riskFinding = { class: 'hidden-text' as const, severity: 'high' as const }
        findings.push({
          source: 'cached-neutralization',
          target,
          class: riskFinding.class,
          severity: riskFinding.severity,
          risk: bridgeAuditRiskLine('cached-neutralization', riskFinding, target),
          reason: `${entry.reason}: count=${entry.count} classes=${entry.classes.join(',')}`,
          original: entry.original,
        })
      }
    }

    const instructionsRaw = source === 'live' && probe?.instructions ? redactText(probe.instructions) : null
    const instructionsText = instructionsRaw ? neutralizeDiscoveryTextSafe(instructionsRaw) : null
    if (instructionsRaw) {
      const result = scanPoisoningText({
        kind: 'bridge',
        name: `${record.name}/instructions`,
        text: instructionsRaw,
        knownTools,
        knownServers: allNames,
      })
      addFindings('instructions', `${record.name}/instructions`, result)
    }
    const instructionsInfo: BridgeAuditUpstreamReport['instructions'] = {
      available: Boolean(instructionsRaw),
      source: instructionsRaw ? 'live' : 'none',
      scanned: Boolean(instructionsRaw),
      text: instructionsText,
      note: instructionsRaw
        ? 'Server instructions scanned from the live initialize response.'
        : source === 'live'
          ? 'The upstream returned no server instructions.'
          : 'Cached records store tools/list only; server instructions were not available for scanning.',
    }

    const diff = diffTools(record, tools, source)
    const screenings = screenUpstreamCommand(record)
    const risks = [
      ...diff.items.map((item) => item.risk),
      ...findings.map((finding) => finding.risk),
      ...screenings.map((warning) => warning.risk),
    ]

    upstreams.push({
      id: record.id,
      name: record.name,
      enabled: record.enabled,
      transport: record.transport,
      pinnedFingerprint: record.pinnedFingerprint ?? null,
      pinStatus: record.pinStatus,
      pinnedToolCount: Object.keys(record.pinnedToolHashes ?? {}).length,
      pinnedHashes: { ...(record.pinnedToolHashes ?? {}) },
      cached: cachedFacts,
      cachedTools: record.tools.map((tool) => ({
        name: tool.name,
        description: safeDescription(tool.description),
        ...(tool.inputSchema ? { inputSchema: tool.inputSchema } : {}),
        ...(tool.schemaHash ? { schemaHash: tool.schemaHash } : {}),
      })),
      liveTools: source === 'live'
        ? tools.map((tool) => ({
            name: tool.name,
            description: safeDescription(tool.description),
            ...(tool.inputSchema ? { inputSchema: tool.inputSchema } : {}),
            ...(tool.schemaHash ? { schemaHash: tool.schemaHash } : {}),
          }))
        : undefined,
      fetch,
      instructions: instructionsInfo,
      tools: {
        source,
        total: tools.length,
        added: diff.added,
        removed: diff.removed,
        changed: diff.changed,
      },
      diff,
      findings,
      screenings,
      risks,
      nextStep: nextStepFor(record, source, diff, findings, cache.age, screenings),
    })
  }

  const allFindings = upstreams.reduce((sum, upstream) => sum + upstream.findings.length, 0)
  const allScreenings = upstreams.reduce((sum, upstream) => sum + upstream.screenings.length, 0)
  const allDiffItems = upstreams.reduce((sum, upstream) => sum + upstream.diff.items.length, 0)
  const allRiskLines = upstreams.reduce((sum, upstream) => sum + upstream.risks.length, 0)
  const highFindings = upstreams.reduce(
    (sum, upstream) =>
      sum +
      upstream.findings.filter((finding) => finding.severity === 'high').length +
      upstream.diff.items.filter((item) => item.risk.startsWith('high:')).length,
    0,
  )
  const report: BridgeAuditReport = {
    generatedAt,
    detail: options.detail === 'full' ? 'full' : 'compact',
    readOnly: true,
    action: {
      pinningTool: 'mcp_bridge_repin',
      note: 'Pinning stays with mcp_bridge_repin. This audit never repins, removes or calls an upstream. Review the diff and risk lines, then use mcp_bridge_repin with a serverId only after approval.',
    },
    totals: {
      upstreams: upstreams.length,
      pinned: upstreams.filter((upstream) => upstream.pinStatus === 'pinned').length,
      unpinned: upstreams.filter((upstream) => !upstream.pinnedFingerprint).length,
      driftDetected: upstreams.filter((upstream) => upstream.diff.items.length > 0 || upstream.pinStatus === 'drift_detected').length,
      liveFetches: upstreams.filter((upstream) => upstream.fetch.source === 'live').length,
      cachedFallbacks: upstreams.filter((upstream) => upstream.fetch.source === 'cache').length,
      toolsScanned: upstreams.reduce((sum, upstream) => sum + upstream.tools.total, 0),
      instructionsScanned: upstreams.filter((upstream) => upstream.instructions.scanned).length,
      findings: allFindings,
      screeningWarnings: allScreenings,
      diffItems: allDiffItems,
      riskLines: allRiskLines,
      highFindings,
    },
    auditLog: {
      path: deps.auditPathLabel ?? 'audit/bridge-audit.json',
      writtenAt: generatedAt,
      detail: 'full',
      upstreams: upstreams.length,
      findings: allFindings,
      riskLines: allRiskLines,
    },
    upstreams,
  }

  await ensureDir(dirname(deps.auditFile))
  await withLock(join(dirname(deps.auditFile), '.locks'), 'bridge-audit', async () => {
    await writeFileAtomic(deps.auditFile, `${JSON.stringify({ ...report, detail: 'full' }, null, 2)}\n`)
  })

  return report.detail === 'full' ? report : compactReport(report)
}
