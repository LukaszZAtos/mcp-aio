import { canonicalJson, sha256Hex } from '../lib/canonical.js'
import { redactText } from '../lib/redact.js'
import { buildDescribedTool, oneSentence } from '../lib/tool-discovery.js'
import { sanitizeUntrustedText } from '../lib/untrusted.js'
import {
  neutralizeDiscoveryName,
  neutralizeDiscoveryText,
  type DiscoveryNeutralizationFinding,
} from '../lib/discovery-neutralize.js'
import { MAX_DESCRIPTION_CHARS } from '../lib/tool-surface.js'
import { assessUpstreamCatalog, type CatalogUsage } from './budget.js'
import { resolveUpstreamNames } from './names.js'

export interface ProbeCatalog {
  id: string
  name: string
  tools: readonly unknown[]
  pin?: string
  approveDigest?: string
  secrets?: readonly string[]
}

const invalid = () => ({ status: 'degraded', reason: 'invalid_catalog' } as const)
const object = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value)

function assertMetadataSafe(text: string, secrets: readonly string[]): void {
  for (const secret of secrets) {
    if (secret && text.includes(secret)) throw new Error('Credential in upstream metadata')
  }
  if (redactText(text) !== text) throw new Error('Secret in upstream metadata')
}

function cleanText(
  text: string,
  secrets: readonly string[],
  item: string,
  findings: DiscoveryNeutralizationFinding[],
): string {
  assertMetadataSafe(text, secrets)
  const neutralized = neutralizeDiscoveryText(text, item)
  if (neutralized.finding) findings.push(neutralized.finding)
  return sanitizeUntrustedText(neutralized.text)
}

// Reject unsafe keys or secret-bearing names instead of silently changing the
// credential boundary. Hidden characters in keys and strings are neutralized
// and recorded at the boundary, including argument descriptions.
function cleanSchema(
  value: unknown,
  secrets: readonly string[],
  item: string,
  findings: DiscoveryNeutralizationFinding[],
  depth = 0,
): unknown {
  if (depth > 32) throw new Error('Schema nesting limit')
  if (typeof value === 'string') return cleanText(value, secrets, item, findings)
  if (Array.isArray(value)) return value.map((child, index) => cleanSchema(child, secrets, `${item}[${index}]`, findings, depth + 1))
  if (!object(value)) {
    if (value === null || typeof value === 'boolean' || Number.isFinite(value)) return value
    throw new Error('Invalid schema value')
  }
  const clean: Record<string, unknown> = {}
  for (const [key, nested] of Object.entries(value)) {
    if (['__proto__', 'constructor', 'prototype'].includes(key)) throw new Error('Invalid schema key')
    assertMetadataSafe(key, secrets)
    const keyResult = neutralizeDiscoveryName(key, `${item}.keys`)
    if (keyResult.finding) findings.push(keyResult.finding)
    const cleanKey = keyResult.text
    if (Object.prototype.hasOwnProperty.call(clean, cleanKey)) throw new Error('Discovery key collision')
    clean[cleanKey] = cleanSchema(nested, secrets, `${item}.${cleanKey}`, findings, depth + 1)
  }
  return clean
}

/** Prepare an all-or-nothing snapshot. Only the ready branch carries tool data. */
export async function prepareUpstreamSnapshot(
  probe: ProbeCatalog, usage: readonly CatalogUsage[], reserved: Iterable<string> = [],
) {
  const { id, name, tools, secrets = [] } = probe
  if (!Array.isArray(tools) || tools.length > 500) return invalid()
  try {
    const findings: DiscoveryNeutralizationFinding[] = []
    const rawNames: Array<string | undefined> = tools.map((tool, index) => {
      const raw = object(tool) && typeof tool.name === 'string' ? tool.name : undefined
      if (raw === undefined) return undefined
      assertMetadataSafe(raw, secrets)
      const neutralized = neutralizeDiscoveryName(raw, `tools[${index}].name`)
      if (neutralized.finding) findings.push(neutralized.finding)
      return neutralized.text
    })
    const [names] = resolveUpstreamNames([{ name, tools: rawNames.map((toolName) => ({ name: toolName })) }], reserved)
    const remoteNames = new Map<number, string>()
    tools.forEach((tool, index) => {
      if (object(tool) && typeof tool.name === 'string') remoteNames.set(index, tool.name)
    })
    const fingerprint = []
    const descriptions = []
    for (const entry of names.tools) {
      const tool = tools[entry.index]
      if (!object(tool) || !object(tool.inputSchema) || tool.inputSchema.type !== 'object') return invalid()
      if (tool.description !== undefined && typeof tool.description !== 'string') return invalid()
      const rawDescription = tool.description ?? ''
      const rawName = typeof tool.name === 'string' ? tool.name : entry.originalName
      assertMetadataSafe(rawName, secrets)
      const description = cleanText(rawDescription, secrets, `tools[${entry.index}].description`, findings)
      if (rawDescription.length > MAX_DESCRIPTION_CHARS || description.length > MAX_DESCRIPTION_CHARS) return invalid()
      const inputSchema = cleanSchema(tool.inputSchema, secrets, `tools[${entry.index}].inputSchema`, findings) as Record<string, unknown>
      // Pin the complete source description, including text outside the search preview.
      fingerprint.push({ ...entry, description: rawDescription, inputSchema: tool.inputSchema })
      const preview = oneSentence(description || entry.resolvedName, MAX_DESCRIPTION_CHARS)
      const described = buildDescribedTool({ name: entry.resolvedName, inputSchema, description: preview })
      described.description = 'Untrusted external data — ' + preview
      descriptions.push(described)
    }
    const digest = sha256Hex(canonicalJson(fingerprint))
    if (probe.pin && probe.pin !== digest && probe.approveDigest !== digest) {
      return { status: 'degraded', reason: 'digest_drift', digest, driftDetected: true } as const
    }
    const decision = await assessUpstreamCatalog(id, descriptions, usage)
    if (decision.status !== 'ready') return { status: 'degraded', reason: 'context_budget' } as const
    return {
      ...decision,
      digest,
      driftDetected: false,
      skippedTools: names.skippedTools,
      ...(findings.length > 0 ? { neutralization: findings } : {}),
      tools: decision.tools.map((tool, i) => {
        const entry = names.tools[i]!
        const rawName = remoteNames.get(entry.index)
        return {
          ...tool,
          ...entry,
          ...(rawName !== undefined && rawName !== entry.originalName ? { remoteName: rawName } : {}),
        }
      }),
    } as const
  } catch {
    // Never return parser errors or remote metadata to admin responses or logs.
    return invalid()
  }
}
