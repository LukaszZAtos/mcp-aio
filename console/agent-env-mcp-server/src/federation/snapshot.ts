import { canonicalJson, sha256Hex } from '../lib/canonical.js'
import { redactText } from '../lib/redact.js'
import { buildDescribedTool, oneSentence } from '../lib/tool-discovery.js'
import { sanitizeUntrustedText } from '../lib/untrusted.js'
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

function cleanText(text: string, secrets: readonly string[]): string {
  for (const secret of secrets) {
    if (secret && text.includes(secret)) throw new Error('Credential in upstream metadata')
  }
  const redacted = redactText(text)
  if (redacted !== text) throw new Error('Secret in upstream metadata')
  return sanitizeUntrustedText(redacted)
}

// Reject unsafe keys instead of rewriting parameter names. Bound recursion
// before canonicalization, including for large, deeply nested JSON inputs.
function cleanSchema(value: unknown, secrets: readonly string[], depth = 0): unknown {
  if (depth > 32) throw new Error('Schema nesting limit')
  if (typeof value === 'string') return cleanText(value, secrets)
  if (Array.isArray(value)) return value.map(item => cleanSchema(item, secrets, depth + 1))
  if (!object(value)) {
    if (value === null || typeof value === 'boolean' || Number.isFinite(value)) return value
    throw new Error('Invalid schema value')
  }
  const clean: Record<string, unknown> = {}
  for (const [key, nested] of Object.entries(value)) {
    if (['__proto__', 'constructor', 'prototype'].includes(key) || key !== cleanText(key, secrets)) {
      throw new Error('Invalid schema key')
    }
    clean[key] = cleanSchema(nested, secrets, depth + 1)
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
    const [names] = resolveUpstreamNames([{ name, tools: tools.map(tool => ({
      name: object(tool) ? tool.name : undefined,
    })) }], reserved)
    const fingerprint = []
    const descriptions = []
    for (const entry of names.tools) {
      const tool = tools[entry.index]
      if (!object(tool) || !object(tool.inputSchema) || tool.inputSchema.type !== 'object') return invalid()
      if (tool.description !== undefined && typeof tool.description !== 'string') return invalid()
      const raw = tool.description ?? ''
      if (cleanText(entry.originalName, secrets) !== entry.originalName) return invalid()
      const description = cleanText(raw, secrets)
      if (raw.length > MAX_DESCRIPTION_CHARS || description.length > MAX_DESCRIPTION_CHARS) return invalid()
      const inputSchema = cleanSchema(tool.inputSchema, secrets) as Record<string, unknown>
      // Pin the complete source description, including text outside the search preview.
      fingerprint.push({ ...entry, description: raw, inputSchema: tool.inputSchema })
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
    return { ...decision, digest, driftDetected: false, skippedTools: names.skippedTools,
      tools: decision.tools.map((tool, i) => ({ ...tool, ...names.tools[i] })) } as const
  } catch {
    // Never return parser errors or remote metadata to admin responses or logs.
    return invalid()
  }
}
