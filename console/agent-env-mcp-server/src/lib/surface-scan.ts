import { approvedVersion } from './skill-approval.js'
import type { SkillGateService } from '../store/skill-gate.js'
import type { SkillStore } from '../store/skills.js'
import type { BridgedServerRecord } from '../store/bridge.js'
import { PLAYBOOKS, playbookMarkdown } from './playbooks.js'
import { REPO_SKILL_NAME, readRepoSkillFiles, repoSkillDescription } from './repo-skill.js'
import { playbookSkillMarkdown, safeSkillName } from './skills-extension.js'
import {
  POISONING_CLASSES,
  scanPoisoningText,
  toolNameSkeleton,
  type PoisoningClass,
  type PoisoningFinding,
  type PoisoningSeverity,
  type PoisoningSurface,
} from './poisoning-scanner.js'
import { DISCOVERY_HIDDEN_REASON, type DiscoveryHiddenClass } from './discovery-neutralize.js'
import {
  buildSurfacePin,
  computeToolDescriptionsDigest,
  type SkillDescriptionEntry,
  type SurfacePin,
  type ToolDescriptionEntry,
} from './surface-pin.js'

/**
 * R219 (G3 part 1): collect the published surface and scan it.
 *
 * The same helper feeds the test, `security:scan`, `doctor` and the signed
 * audit bundle, so every report shows the same classes and reasons.
 */
export interface SurfaceToolInput {
  name: string
  title?: string
  description?: string
  /** Round 42: tool input schemas are scanned as instructions too. */
  inputSchema?: unknown
  /** Round 498: the pin covers the whole tool definition, not only its text. */
  outputSchema?: unknown
  annotations?: Record<string, unknown> | null
  /** R499: icon list from the published tool definition. */
  icons?: unknown
}

export interface SurfaceSkillInput {
  uri: string
  name: string
  description: string
  text: string
}

export interface SurfaceBridgeToolInput {
  serverId: string
  serverName: string
  toolName: string
  description: string
}

export interface SurfaceFindingRow {
  surface: PoisoningSurface
  name: string
  class: PoisoningClass
  severity: PoisoningSeverity
  reason: string
  /** R403: one reason code per affected item, with count and character classes. */
  code?: typeof DISCOVERY_HIDDEN_REASON
  count?: number
  classes?: DiscoveryHiddenClass[]
  /** Round 42: set when an exact, reasoned exemption covers this row. */
  exempted?: true
  exemptionReason?: string
}

/** A named exemption for one finding class on one surface item. */
export interface SurfaceExemption {
  surface: PoisoningSurface
  name: string
  class: PoisoningClass
  reason: string
}

export interface SurfaceScanReport {
  generatedAt: string
  warnOnly: true
  counts: {
    tools: number
    skills: number
    bridgeTools: number
    findings: number
    blocking: number
    warnings: number
    exempted: number
    byClass: Record<PoisoningClass, number>
  }
  findings: SurfaceFindingRow[]
  digests: {
    toolDescriptionsDigest: string
    skillsDigest: string
    bridgeDescriptionsDigest: string
  }
  pin: SurfacePin
}

export interface SurfaceScanInput {
  tools: SurfaceToolInput[]
  skills: SurfaceSkillInput[]
  bridgeTools?: SurfaceBridgeToolInput[]
  generatedAt?: string
  /** Exact findings exempted with a written reason by the caller. */
  exemptions?: SurfaceExemption[]
}

function emptyByClass(): Record<PoisoningClass, number> {
  const counts = {} as Record<PoisoningClass, number>
  for (const cls of POISONING_CLASSES) counts[cls] = 0
  return counts
}

function addFindings(
  rows: SurfaceFindingRow[],
  surface: PoisoningSurface,
  name: string,
  findings: PoisoningFinding[],
): void {
  for (const finding of findings) {
    rows.push({
      surface,
      name,
      class: finding.class,
      severity: finding.severity,
      reason: finding.reason,
      ...(finding.code ? { code: finding.code } : {}),
      ...(finding.count !== undefined ? { count: finding.count } : {}),
      ...(finding.classes ? { classes: finding.classes } : {}),
    })
  }
}

function schemaStrings(value: unknown, out: string[], isRoot = false): void {
  if (typeof value === 'string') {
    out.push(value)
    return
  }
  if (Array.isArray(value)) {
    for (const item of value) schemaStrings(item, out)
    return
  }
  if (!value || typeof value !== 'object') return
  for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
    // The JSON Schema dialect URI is metadata, not a description target.
    if (isRoot && key === '$schema') continue
    if (typeof item === 'string') out.push(item)
    else schemaStrings(item, out)
  }
}

function mergeFindings(target: PoisoningFinding[], additions: PoisoningFinding[]): void {
  for (const finding of additions) {
    if (!target.some((item) => item.class === finding.class && item.reason === finding.reason)) target.push(finding)
  }
}

/** Optimal string alignment distance, capped at 2 for fast near-duplicate checks. */
function nearDistance(a: string, b: string): number {
  if (a === b) return 0
  if (Math.abs(a.length - b.length) > 1) return 2
  const rows = a.length + 1
  const cols = b.length + 1
  const d: number[][] = Array.from({ length: rows }, () => Array<number>(cols).fill(0))
  for (let i = 0; i <= a.length; i += 1) d[i]![0] = i
  for (let j = 0; j <= b.length; j += 1) d[0]![j] = j
  for (let i = 1; i <= a.length; i += 1) {
    for (let j = 1; j <= b.length; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1
      let best = Math.min(d[i - 1]![j]! + 1, d[i]![j - 1]! + 1, d[i - 1]![j - 1]! + cost)
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        best = Math.min(best, d[i - 2]![j - 2]! + 1)
      }
      d[i]![j] = best
    }
  }
  return d[a.length]![b.length]!
}

function shadowingFindings(tools: SurfaceToolInput[]): SurfaceFindingRow[] {
  const rows: SurfaceFindingRow[] = []
  const names = [...new Set(tools.map((tool) => tool.name))]
  const seen = new Set<string>()
  const add = (offender: string, reason: string): void => {
    const key = `${offender}\n${reason}`
    if (seen.has(key)) return
    seen.add(key)
    rows.push({ surface: 'tool', name: offender, class: 'tool-shadowing', severity: 'high', reason })
  }
  for (const name of names) {
    if (!/^[A-Za-z0-9_.-]{1,128}$/.test(name)) {
      add(name, 'tool name uses characters outside the MCP allowed set A-Za-z0-9_.-')
    }
  }
  const sorted = [...names].sort()
  for (let i = 0; i < sorted.length; i += 1) {
    for (let j = i + 1; j < sorted.length; j += 1) {
      const a = sorted[i]!
      const b = sorted[j]!
      if (a === b) {
        add(b, `duplicate tool name shadows "${a}"`)
        continue
      }
      const lowerA = a.toLowerCase()
      const lowerB = b.toLowerCase()
      const skeletonA = toolNameSkeleton(a)
      const skeletonB = toolNameSkeleton(b)
      const homoglyphA = skeletonA !== lowerA
      const homoglyphB = skeletonB !== lowerB
      if (
        (homoglyphA && (skeletonA === lowerB || skeletonA === skeletonB)) ||
        (homoglyphB && (skeletonB === lowerA || skeletonA === skeletonB))
      ) {
        const offender = homoglyphA && !homoglyphB ? a : homoglyphB && !homoglyphA ? b : b
        const other = offender === a ? b : a
        add(offender, `homoglyph name shadows "${other}" (skeleton "${toolNameSkeleton(offender)}")`)
        continue
      }
      const canonicalA = lowerA.replace(/[^a-z0-9]/g, '')
      const canonicalB = lowerB.replace(/[^a-z0-9]/g, '')
      if (canonicalA === canonicalB) {
        add(b, `near-duplicate name shadows "${a}" (same letters ignoring case and separators)`)
        continue
      }
      if (Math.min(lowerA.length, lowerB.length) >= 4) {
        const distance = nearDistance(lowerA, lowerB)
        if (distance <= 1) {
          add(b, `near-duplicate name shadows "${a}" (edit distance ${distance})`)
        }
      }
    }
  }
  return rows
}

export function scanSurface(input: SurfaceScanInput): SurfaceScanReport {
  const tools = input.tools ?? []
  const skills = input.skills ?? []
  const bridgeTools = input.bridgeTools ?? []
  const knownTools = tools.map((tool) => tool.name)
  const knownServers = [...new Set(bridgeTools.map((tool) => tool.serverName))]
  const rows: SurfaceFindingRow[] = []

  for (const tool of tools) {
    const text = `${tool.name}\n${tool.title ?? ''}\n${tool.description ?? ''}`
    const findings: PoisoningFinding[] = []
    mergeFindings(
      findings,
      scanPoisoningText({
        kind: 'tool',
        name: tool.name,
        text,
        knownTools,
        knownServers,
      }).findings,
    )
    if (tool.inputSchema) {
      const values: string[] = []
      schemaStrings(tool.inputSchema, values, true)
      if (values.length > 0) {
        mergeFindings(
          findings,
          scanPoisoningText({
            kind: 'tool',
            name: tool.name,
            text: values.join('\n'),
            knownTools,
            knownServers,
          }).findings,
        )
      }
    }
    addFindings(rows, 'tool', tool.name, findings)
  }

  for (const skill of skills) {
    const text = `${skill.description}\n${skill.text}`
    const result = scanPoisoningText({
      kind: 'skill',
      name: skill.name,
      text,
      knownTools,
      knownServers,
    })
    addFindings(rows, 'skill', skill.name, result.findings)
  }

  for (const tool of bridgeTools) {
    const result = scanPoisoningText({
      kind: 'bridge',
      name: `${tool.serverName}/${tool.toolName}`,
      text: tool.description,
      knownTools,
      knownServers,
    })
    addFindings(rows, 'bridge', `${tool.serverName}/${tool.toolName}`, result.findings)
  }

  rows.push(...shadowingFindings(tools))

  const exemptions = input.exemptions ?? []
  for (const row of rows) {
    const match = exemptions.find(
      (item) => item.surface === row.surface && item.name === row.name && item.class === row.class,
    )
    if (match && match.reason.trim().length > 0) {
      row.exempted = true
      row.exemptionReason = match.reason
    }
  }

  const byClass = emptyByClass()
  for (const row of rows) byClass[row.class] += 1
  const blocking = rows.filter((row) => row.severity === 'high' && !row.exempted).length
  const warnings = rows.filter((row) => row.severity === 'medium' && !row.exempted).length
  const exempted = rows.filter((row) => row.exempted === true).length
  const toolEntries: ToolDescriptionEntry[] = tools.map((tool) => ({
    name: tool.name,
    title: tool.title,
    description: tool.description,
    inputSchema: tool.inputSchema,
    outputSchema: tool.outputSchema,
    annotations: tool.annotations,
    icons: tool.icons,
  }))
  const skillEntries: SkillDescriptionEntry[] = skills.map((skill) => ({
    uri: skill.uri,
    name: skill.name,
    description: skill.description,
    text: skill.text,
  }))
  const pin = buildSurfacePin({ tools: toolEntries, skills: skillEntries })
  const bridgeDescriptionsDigest = computeToolDescriptionsDigest(
    bridgeTools.map((tool) => ({
      name: `${tool.serverId}/${tool.toolName}`,
      description: tool.description,
    })),
  )

  return {
    generatedAt: input.generatedAt ?? new Date().toISOString(),
    warnOnly: true,
    counts: {
      tools: tools.length,
      skills: skills.length,
      bridgeTools: bridgeTools.length,
      findings: rows.length,
      blocking,
      warnings,
      exempted,
      byClass,
    },
    findings: rows,
    digests: {
      toolDescriptionsDigest: pin.toolDescriptionsDigest,
      skillsDigest: pin.skillsDigest,
      bridgeDescriptionsDigest,
    },
    pin,
  }
}

/** Repository playbooks as published skill texts. */
export function playbookSkillTexts(): SurfaceSkillInput[] {
  return PLAYBOOKS.map((playbook) => ({
    uri: `skill://mcp-aio/playbook-${playbook.id}/SKILL.md`,
    name: `playbook-${playbook.id}`,
    description: playbook.whenToUse || playbook.title,
    text: playbookSkillMarkdown(playbook),
  }))
}

/** Static repository skills published over MCP: the MCP AIO skill and the playbooks. */
export function repoStaticSkillTexts(): SurfaceSkillInput[] {
  const out: SurfaceSkillInput[] = []
  const files = readRepoSkillFiles()
  if (files) {
    // Scan every published repository-skill file, keeping one skill input so
    // skill counts stay stable. Extra files are supporting content.
    const entries = Object.entries(files).sort(([a], [b]) =>
      a === 'SKILL.md' ? -1 : b === 'SKILL.md' ? 1 : a.localeCompare(b),
    )
    const text = entries
      .map(([path, content]) => (path === 'SKILL.md' ? content : `\n\nSupporting file: ${path}\n${content}`))
      .join('')
    out.push({
      uri: `skill://mcp-aio/${REPO_SKILL_NAME}/SKILL.md`,
      name: REPO_SKILL_NAME,
      description: repoSkillDescription(),
      text,
    })
  }
  out.push(...playbookSkillTexts())
  return out
}

/** Plain markdown of a playbook, useful for tests that want the raw body. */
export function playbookBody(playbook: (typeof PLAYBOOKS)[number]): string {
  return playbookMarkdown(playbook)
}

/** Published skills: repository playbooks plus promoted skills from the local gate. */
export async function collectPublishedSkillTexts(deps: {
  skills: SkillStore
  skillGate: SkillGateService
}): Promise<SurfaceSkillInput[]> {
  const out = repoStaticSkillTexts()
  try {
    const report = await deps.skillGate.report({ status: 'promoted' })
    for (const item of report.promoted) {
      const record = (await deps.skills.read(item.slug)) ?? (await deps.skills.read(item.skill))
      if (!record || !approvedVersion(record, [item])) continue
      const name = safeSkillName(record.slug || item.slug || record.name)
      out.push({
        uri: `skill://mcp-aio/${name}/SKILL.md`,
        name,
        description: record.description,
        text: record.instructions,
      })
    }
  } catch {
    // A broken gate must not hide the playbook corpus.
  }
  return out
}

/** Bridge-pinned tool descriptions from the local bridge store. */
export function bridgeToolInputs(servers: BridgedServerRecord[]): SurfaceBridgeToolInput[] {
  const out: SurfaceBridgeToolInput[] = []
  for (const server of servers) {
    for (const tool of server.tools) {
      out.push({
        serverId: server.id,
        serverName: server.name,
        toolName: tool.name,
        description: tool.description,
      })
    }
  }
  return out
}
