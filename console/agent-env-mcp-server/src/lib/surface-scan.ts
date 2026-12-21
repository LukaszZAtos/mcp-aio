import { approvedVersion } from './skill-vectors.js'
import type { SkillGateService } from '../store/skill-gate.js'
import type { SkillStore } from '../store/skills.js'
import type { BridgedServerRecord } from '../store/bridge.js'
import { PLAYBOOKS, playbookMarkdown } from './playbooks.js'
import { REPO_SKILL_NAME, readRepoSkillMarkdown, repoSkillDescription } from './repo-skill.js'
import { playbookSkillMarkdown, safeSkillName } from './skills-extension.js'
import {
  POISONING_CLASSES,
  scanPoisoningText,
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

export function scanSurface(input: SurfaceScanInput): SurfaceScanReport {
  const tools = input.tools ?? []
  const skills = input.skills ?? []
  const bridgeTools = input.bridgeTools ?? []
  const knownTools = tools.map((tool) => tool.name)
  const knownServers = [...new Set(bridgeTools.map((tool) => tool.serverName))]
  const rows: SurfaceFindingRow[] = []

  for (const tool of tools) {
    const text = `${tool.title ?? ''}\n${tool.description ?? ''}`
    const result = scanPoisoningText({
      kind: 'tool',
      name: tool.name,
      text,
      knownTools,
      knownServers,
    })
    addFindings(rows, 'tool', tool.name, result.findings)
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

  const byClass = emptyByClass()
  for (const row of rows) byClass[row.class] += 1
  const blocking = rows.filter((row) => row.severity === 'high').length
  const warnings = rows.filter((row) => row.severity === 'medium').length
  const toolEntries: ToolDescriptionEntry[] = tools.map((tool) => ({
    name: tool.name,
    title: tool.title,
    description: tool.description,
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
  const markdown = readRepoSkillMarkdown()
  if (markdown !== null) {
    out.push({
      uri: `skill://mcp-aio/${REPO_SKILL_NAME}/SKILL.md`,
      name: REPO_SKILL_NAME,
      description: repoSkillDescription(),
      text: markdown,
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
